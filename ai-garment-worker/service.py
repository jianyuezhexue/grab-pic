"""Run one process with uvicorn service:app --host 127.0.0.1 --port 5012."""

import logging
import os
import threading
from contextlib import asynccontextmanager, closing

import boto3
from botocore.config import Config
import psycopg2
from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from encoder import Encoder, decode


def connect():
    if os.getenv("UPPER_DATABASE_URL"):
        return psycopg2.connect(os.environ["UPPER_DATABASE_URL"], connect_timeout=5)
    return psycopg2.connect(host=os.environ["DB_HOST"], port=os.environ["DB_PORT"],
                            dbname=os.environ["DB_NAME"], user=os.environ["DB_USER"],
                            password=os.environ["DB_PASSWORD"], connect_timeout=5)


def take():
    with closing(connect()) as db, db, db.cursor() as cur:
        cur.execute("""WITH next AS (
            SELECT j.photo_id,p.storage_url FROM photo_upper_jobs j JOIN photos p ON p.id=j.photo_id
            JOIN shared_albums a ON a.id=p.album_id WHERE a.upper_search_enabled AND j.version=1
            AND j.status IN ('queued','running') AND j.available_at<=now()
            ORDER BY j.available_at LIMIT 1 FOR UPDATE OF j SKIP LOCKED)
            UPDATE photo_upper_jobs j SET status='running',lease=gen_random_uuid(),attempts=attempts+1,
            available_at=now()+interval '5 minutes' FROM next WHERE j.photo_id=next.photo_id AND j.version=1
            RETURNING j.photo_id,next.storage_url,j.lease""")
        return cur.fetchone()


def finish(photo, lease, items):
    with closing(connect()) as db, db, db.cursor() as cur:
        cur.execute(
            "SELECT 1 FROM photo_upper_jobs WHERE photo_id=%s AND version=1 AND lease=%s FOR UPDATE",
            (photo, lease),
        )
        if not cur.fetchone():
            return
        if items is None:
            cur.execute(
                """UPDATE photo_upper_jobs SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'queued' END,
                lease=NULL,available_at=now()+interval '10 seconds' WHERE photo_id=%s AND version=1""",
                (photo,),
            )
            return
        cur.execute(
            "DELETE FROM photo_upper_embeddings WHERE photo_id=%s AND version=1",
            (photo,),
        )
        for i, (box, vec) in enumerate(items):
            cur.execute(
                """INSERT INTO photo_upper_embeddings(photo_id,version,instance_no,bbox,embedding)
                VALUES(%s,1,%s,%s,%s::vector)""",
                (photo, i, box, str(vec)),
            )
        cur.execute(
            "UPDATE photo_upper_jobs SET status=%s,lease=NULL WHERE photo_id=%s AND version=1",
            ("done" if items else "no_upper", photo),
        )


def consume():
    while not stop.wait(0.3):
        try:
            if online.locked():
                continue
            job = take()
            if not job:
                stop.wait(2)
                continue
            photo, key, lease = job
            try:
                response = storage.get_object(
                    Bucket=os.environ["AWS_BUCKET_NAME"], Key=key
                )
                with closing(response["Body"]) as body:
                    image = decode(body.read(10 * 1024 * 1024 + 1))
                with slot:
                    items = model.extract(image)
                finish(photo, lease, items)
            except Exception:
                logging.exception("Upper indexing failed for %s", photo)
                finish(photo, lease, None)
        except Exception:
            logging.exception("Upper queue unavailable")
            stop.wait(3)


slot = threading.Lock()
online = threading.Lock()
stop = threading.Event()


@asynccontextmanager
async def lifespan(app):
    global model, storage
    model = Encoder()
    storage = boto3.client(
        "s3",
        region_name=os.getenv("AWS_REGION"),
        endpoint_url=os.getenv("OSS_ENDPOINT")
        or os.getenv("AWS_ENDPOINT_URL_S3")
        or os.getenv("AWS_S3_ENDPOINT"),
        config=Config(signature_version="s3", s3={"addressing_style": "virtual"})
        if os.getenv("OSS_ENDPOINT")
        else None,
    )
    thread = threading.Thread(target=consume, daemon=True)
    thread.start()
    yield
    stop.set()
    thread.join(10)


app = FastAPI(lifespan=lifespan)


@app.get("/ready")
def ready():
    try:
        with closing(connect()) as db, db.cursor() as cur:
            cur.execute("SELECT 1 FROM photo_upper_jobs LIMIT 0")
    except psycopg2.Error as exc:
        raise HTTPException(503, "Index database unavailable") from exc
    return {"ready": True}


@app.post("/encode")
async def encode(request: Request):
    if not online.acquire(False):
        raise HTTPException(503)
    try:
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > 5 * 1024 * 1024:
                raise HTTPException(413)

        def infer():
            with slot:
                items = model.extract(decode(bytes(data)), reference=True)
                return items[0][1] if items else []

        return await run_in_threadpool(infer)
    except (OSError, ValueError):
        raise HTTPException(422)
    finally:
        online.release()
