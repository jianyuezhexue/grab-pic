"""One lightweight scheduler, at most one disposable CPU inference process."""
import logging
import multiprocessing
import os
import signal
import threading
import time
from contextlib import closing

import psycopg2

for key in ("OMP_NUM_THREADS","OPENBLAS_NUM_THREADS","VECLIB_MAXIMUM_THREADS","MKL_NUM_THREADS"):
    os.environ[key] = "1"

IDLE = max(1, int(os.getenv("BIB_IDLE_SECONDS", "300")))
STOP = threading.Event()


def connect():
    return psycopg2.connect(host=os.environ["DB_HOST"], port=os.environ["DB_PORT"],
                            dbname=os.environ["DB_NAME"], user=os.environ["DB_USER"],
                            password=os.environ["DB_PASSWORD"], connect_timeout=5,
                            options="-c statement_timeout=15000")


def take(db):
    with db, db.cursor() as cur:
        cur.execute("SELECT backfill_bibs()")
        more = cur.fetchone()[0]
    with db, db.cursor() as cur:
        # Look up only the first available job per enabled album. Paused
        # albums can have millions of queued rows without slowing idle polls.
        cur.execute("""
            WITH candidate AS (
                SELECT job.photo_id FROM shared_albums a CROSS JOIN LATERAL (
                    SELECT photo_id,available_at FROM photo_bib_jobs
                    WHERE album_id=a.id AND status IN ('queued','running') AND available_at<=now()
                    ORDER BY available_at LIMIT 1
                ) job WHERE a.bib_search_enabled ORDER BY job.available_at LIMIT 1
            ), locked AS (
                SELECT j.photo_id FROM photo_bib_jobs j JOIN candidate USING(photo_id)
                WHERE j.status IN ('queued','running') AND j.available_at<=now()
                FOR UPDATE OF j SKIP LOCKED
            )
            UPDATE photo_bib_jobs j SET status='running',lease=gen_random_uuid(),
                attempts=attempts+1,available_at=now()+interval '5 minutes'
            FROM locked,photos p WHERE j.photo_id=locked.photo_id AND p.id=j.photo_id
            RETURNING j.photo_id,j.album_id,p.storage_url,j.lease,j.attempts""")
        return cur.fetchone(), more


def finish(db, job, items):
    photo, album, _, lease, attempts = job
    with db, db.cursor() as cur:
        cur.execute("""SELECT 1 FROM photo_bib_jobs WHERE photo_id=%s AND lease=%s
                       AND NOT edited FOR UPDATE""", (photo, lease))
        if not cur.fetchone():
            return
        if items is None:
            state = "failed" if attempts >= 3 else "queued"
        else:
            cur.execute("DELETE FROM photo_bib_detections WHERE photo_id=%s AND source='ai'", (photo,))
            cur.executemany("""INSERT INTO photo_bib_detections
                (photo_id,album_id,bib_number,bbox,detection_score,ocr_score)
                VALUES (%s,%s,%s,%s,%s,%s)""", [(photo, album, *item) for item in items])
            state = "done" if items else "no_bib"
        cur.execute("""UPDATE photo_bib_jobs SET status=%s,lease=NULL,
                       available_at=now()+interval '10 seconds' WHERE photo_id=%s""", (state, photo))


def infer(pipe):
    import boto3
    from botocore.config import Config
    from detector import Detector, decode

    endpoint = os.getenv("OSS_ENDPOINT")
    config = dict(connect_timeout=5, read_timeout=30, retries={"total_max_attempts": 2})
    if endpoint:
        config.update(signature_version="s3", s3={"addressing_style":"virtual"})
    storage = boto3.client("s3", region_name=os.getenv("AWS_REGION"),
                           endpoint_url=endpoint or os.getenv("AWS_ENDPOINT_URL_S3") or os.getenv("AWS_S3_ENDPOINT"),
                           config=Config(**config))
    model = Detector()
    while True:
        try:
            key = pipe.recv()
        except EOFError:
            return
        try:
            response = storage.get_object(Bucket=os.environ["AWS_BUCKET_NAME"], Key=key)
            with closing(response["Body"]) as body:
                if response["ContentLength"] > 10*1024*1024:
                    raise ValueError("Image too large")
                items = model.detect(decode(body.read()))
        except Exception:
            logging.exception("Bib inference failed")
            items = None
        pipe.send(items)


class Engine:
    def __init__(self, target=infer):
        self.process = None
        self.target = target
        self.last = 0

    def close(self):
        if self.process:
            self.pipe.close()
            self.process.join(2)
            if self.process.is_alive():
                self.process.kill()
                self.process.join()
            self.process.close()
            self.process = None
            logging.info("Bib model process released")

    def expire(self):
        if time.monotonic() - self.last >= IDLE:
            self.close()

    def run(self, key):
        if self.process is None:
            ctx = multiprocessing.get_context("spawn")
            self.pipe, child = ctx.Pipe()
            self.process = ctx.Process(target=self.target, args=(child,), daemon=True)
            self.process.start()
            child.close()
            logging.info("Started bib model process %s", self.process.pid)
        try:
            self.pipe.send(key)
            if not self.pipe.poll(180):
                raise TimeoutError("Bib inference deadline exceeded")
            return self.pipe.recv()
        except (OSError, EOFError):
            logging.exception("Bib process unavailable")
            self.close()
            return None
        finally:
            self.last = time.monotonic()


def main():
    logging.basicConfig(level=logging.INFO)
    signal.signal(signal.SIGTERM, lambda *_: STOP.set())
    engine = Engine()
    try:
        while not STOP.is_set():
            try:
                with closing(connect()) as db:
                    while not STOP.is_set():
                        job, more = take(db)
                        if job:
                            finish(db, job, engine.run(job[2]) if job[4] <= 3 else None)
                        elif not more:
                            engine.expire()
                            STOP.wait(min(IDLE, 5))
            except Exception:
                logging.exception("Bib queue unavailable")
                engine.close()
                STOP.wait(5)
    finally:
        engine.close()


if __name__ == "__main__":
    main()
