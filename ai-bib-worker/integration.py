"""Run against deploy/local only, without a concurrent bib scheduler."""
from pathlib import Path
import json, os, sys, time, uuid
from urllib.request import Request, urlopen
from urllib.error import HTTPError
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'deploy/local'))
from run import local_env, API
os.environ.clear()
os.environ.update(local_env(), BIB_IDLE_SECONDS='1')
import main
import boto3

if __name__ == '__main__':
    token = Path(sys.argv[1]).read_text().strip()
    sample = Path(sys.argv[2])
    db = main.connect()
    storage = boto3.client("s3")
    album, other, photo, hidden, late = [str(uuid.uuid4()) for _ in range(5)]
    bucket = os.environ['AWS_BUCKET_NAME']
    engine = main.Engine()

    def query(sql, *args):
        with db, db.cursor() as cur:
            cur.execute(sql, args)
            if cur.description:
                return cur.fetchall()

    def api(path, method='GET', body=None, code=200, target=album):
        headers={'Content-Type':'application/json'}
        if not path.startswith('guest/'):
            headers['Authorization']='Bearer '+token
        req=Request(f'{API}/api/albums/{target}/{path}',headers=headers,method=method,
                    data=json.dumps(body).encode() if body is not None else None)
        try:
            with urlopen(req,timeout=10) as response:
                assert response.status==code,(path,response.status,code)
                return json.loads(response.read() or 'null')
        except HTTPError as e:
            if e.code!=code: raise

    def insert(p, access='PUBLIC'):
        query('INSERT INTO photos(id,album_id,storage_url,access_mode) VALUES (%s,%s,%s,%s)',p,album,photo,access)

    def toggle(on):
        api('bib/settings','PUT',{'enabled':on})

    def search(number,code=200,after=None):
        return api('guest/bib/search','POST',{'number':number,'after':after},code)

    try:
        storage.put_object(Bucket=bucket,Key=photo,Body=sample.read_bytes())
        query("INSERT INTO shared_albums(id,title,host_id) VALUES (%s,'bib','upper-local-owner'),(%s,'other','other')",album,other)
        insert(photo)
        query("UPDATE photos SET ingest_seq=-17 WHERE id=%s",photo)
        assert not api('guest/bib/enabled')
        assert not api('bib/status')['enabled']
        assert not query('SELECT * FROM photo_bib_jobs WHERE album_id=%s',album)
        api('bib/settings','PUT',{'enabled':True},404,other)
        toggle(True)
        assert api('guest/bib/enabled')
        job,_=main.take(db)
        assert job[0]==photo
        items=engine.run(job[2])
        assert items and items[0][0]=='C1776',items
        print('real OCR',items,flush=True)
        main.finish(db,job,items)
        insert(hidden,'PROTECTED')
        job,_=main.take(db)
        assert job[0]==hidden
        main.finish(db,job,items)
        assert [p['id'] for p in search(' c1776 ')['items']]==[photo]
        path='bib/photos/'+photo
        mark=api(path)['marks'][0]
        assert len(mark['box'])==4
        api(path+'/'+mark['id'],'PUT',{'number':'a001'})
        api(path,'POST',{'number':'0007'})
        api(path,'POST',{'number':'0007'},409)
        api(path,'POST',{'number':'xxx'},400)
        assert search('a001')['items'][0]['id']==photo
        api(path+'/'+mark['id'],'DELETE')
        toggle(False)
        search('0007',404)
        insert(late)
        assert main.take(db)[0] is None
        toggle(True)
        job,_=main.take(db)
        assert job[0]==late
        main.finish(db,job,None)
        query("UPDATE photo_bib_jobs SET available_at=now() WHERE photo_id=%s",late)
        again,_=main.take(db)
        main.finish(db,job,items)
        main.finish(db,again,[])
        assert api('bib/photos/'+late)['status']=='no_bib'
        assert api(path)['marks'][0]['number']=='0007'
        status=api('bib/status?includePhotos=true')
        assert status['completed']==3
        assert status['photoCounts']=={photo:1,hidden:1,late:0}
        assert api('bib/status')['photoCounts']=={}
        api(path+'/rescan','POST',code=409)
        api('bib/photos/'+late+'/rescan','POST')
        retried,_=main.take(db)
        assert retried[0]==late
        main.finish(db,retried,[])
        toggle(False)
        query("INSERT INTO photos(id,album_id,storage_url,access_mode) SELECT gen_random_uuid(),%s,%s,'PUBLIC' FROM generate_series(1,510)",album,photo)
        toggle(True)
        assert query('SELECT backfill_bibs()')[0][0]
        assert query('SELECT count(*) FROM photo_bib_jobs WHERE album_id=%s',album)[0][0]==500
        assert query('SELECT backfill_bibs()')[0][0]
        assert query('SELECT count(*) FROM photo_bib_jobs WHERE album_id=%s',album)[0][0]==513
        query("INSERT INTO photo_bib_detections(album_id,photo_id,bib_number) SELECT album_id,photo_id,'0017' FROM photo_bib_jobs WHERE album_id=%s AND status='queued' LIMIT 51",album)
        first=search('0017')
        second=search('0017',after=first['next'])
        assert len(first['items'])==50 and len(second['items'])==1
        assert not second.get('next') and len({r['id'] for r in first['items']+second['items']})==51
        toggle(False)
        assert main.take(db)[0] is None
        time.sleep(1.1)
        engine.expire()
        assert engine.process is None
        print('PASS settings / owner / OCR / guest / privacy / edits / leases / idle release')
    finally:
        engine.close()
        query('DELETE FROM photos WHERE album_id=%s',album)
        query('DELETE FROM shared_albums WHERE id IN (%s,%s)',album,other)
        storage.delete_object(Bucket=bucket,Key=photo)
        db.close()
