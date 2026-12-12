import os
import json
import signal
import time
import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from PIL import Image
from psycopg2 import pool
from thumbnails import save_thumbnail
import tempfile
from dotenv import load_dotenv

MAX_IMAGE_PIXELS = 25_000_000
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

DEEPFACE_TIMEOUT_SECS = 300

class DeepFaceTimeout(Exception):
    pass

def _timeout_handler(signum, frame):
    raise DeepFaceTimeout("DeepFace processing timed out")

def _validate_image_dimensions(path: str) -> bool:
    try:
        with Image.open(path) as img:
            w, h = img.size
            pixels = w * h
            if pixels > MAX_IMAGE_PIXELS:
                print(f"    -> REJECTED: {w}x{h} = {pixels:,} pixels (limit {MAX_IMAGE_PIXELS:,})")
                return False
            return True
    except Exception as e:
        print(f"    -> Image validation failed: {e}")
        return False

load_dotenv()

oss_endpoint = os.getenv("OSS_ENDPOINT") or None
s3 = boto3.client(
    's3',
    region_name=os.getenv("AWS_REGION"),
    endpoint_url=oss_endpoint or os.getenv("AWS_S3_ENDPOINT"),
    config=Config(signature_version="s3", s3={"addressing_style": "virtual"}) if oss_endpoint else None,
)

BUCKET_NAME = os.getenv("AWS_BUCKET_NAME")

db_pool = pool.SimpleConnectionPool(
    minconn=1,
    maxconn=2,
    host=os.getenv("DB_HOST"),
    database=os.getenv("DB_NAME"),
    user=os.getenv("DB_USER"),
    password=os.getenv("DB_PASSWORD"),
    port=os.getenv("DB_PORT")
)
print("[+] Database connection pool initialized (1-2 connections)")

def ensure_thumbnail(photo_id, key, path):
    # Serialize publication with deletion and other deliveries for this photo.
    conn = db_pool.getconn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT thumbnail_key FROM photos WHERE id=%s FOR UPDATE", (photo_id,))
            row = cur.fetchone()
            if row is None:
                return False
            if row[0] is None:
                thumbnail = save_thumbnail(s3, BUCKET_NAME, key, path)
                cur.execute("UPDATE photos SET thumbnail_key=%s WHERE id=%s", (thumbnail, photo_id))
            return True
    finally:
        db_pool.putconn(conn)


def process_message(message_body):
    body = json.loads(message_body)
    photo_id = body['photoId']
    storage_url = body['storageUrl']
    
    print(f"\n[+] Processing Photo ID: {photo_id}")

    conn = db_pool.getconn()
    try:
        cur = conn.cursor()
        cur.execute("SELECT thumbnail_key FROM photos WHERE id = %s AND NOT processed AND inference_timeouts < 3", (photo_id,))
        row = cur.fetchone()
        if row is None:
            print(f"    -> Skipping: Photo {photo_id} is missing or already processed.")
            cur.close()
            return
        cur.close()
    finally:
        db_pool.putconn(conn)
    
    local_path = f"temp_{photo_id}.jpg"
    try:
        s3.download_file(BUCKET_NAME, storage_url, local_path)
        print("    -> Downloaded from S3")

        if not _validate_image_dimensions(local_path):
            print(f"    -> Skipping photo {photo_id}: image exceeds pixel limit")
            conn = db_pool.getconn()
            try:
                cur = conn.cursor()
                cur.execute("UPDATE photos SET processed = True WHERE id = %s", (photo_id,))
                conn.commit()
                cur.close()
            finally:
                db_pool.putconn(conn)
            return

        if row[0] is None and not ensure_thumbnail(photo_id, storage_url, local_path):
            return
        try:
            signal.signal(signal.SIGALRM, _timeout_handler)
            signal.alarm(DEEPFACE_TIMEOUT_SECS)
            from deepface import DeepFace
            faces = DeepFace.represent(
                img_path=local_path, 
                model_name="GhostFaceNet",
                detector_backend="retinaface",
                enforce_detection=False 
            )
            signal.alarm(0)
        except DeepFaceTimeout:
            conn = db_pool.getconn()
            try:
                with conn, conn.cursor() as cur:
                    cur.execute("""UPDATE photos SET inference_timeouts=inference_timeouts+1
                        WHERE id=%s AND NOT processed AND inference_timeouts<3 RETURNING inference_timeouts""", (photo_id,))
                    attempt = cur.fetchone()
            finally:
                db_pool.putconn(conn)
            if attempt and attempt[0] < 3:
                raise
            print(f"Inference retries exhausted or job superseded for {photo_id}", flush=True)
            return
        finally:
            signal.alarm(0)
            
        valid_faces = [f for f in faces if f.get('face_confidence', 0) > 0]
        print(f"    -> Found {len(valid_faces)} faces")
        
        conn = db_pool.getconn()
        cur = conn.cursor()
        
        try:
            # SMQ can redeliver while another worker is processing the same photo.
            cur.execute("UPDATE photos SET processed = True, inference_timeouts = 0 WHERE id = %s AND NOT processed", (photo_id,))
            if cur.rowcount == 0:
                conn.commit()
                return
            for face in valid_faces:
                embedding_str = f"[{','.join(map(str, face['embedding']))}]"
                box_area_json = json.dumps(face['facial_area'])
                
                cur.execute(
                    "INSERT INTO photo_embeddings (photo_id, embedding, box_area) VALUES (%s, %s, %s)",
                    (photo_id, embedding_str, box_area_json)
                )
                
            conn.commit()
            print("    -> Saved to Database")
            
        except Exception as e:
            print(f"    -> Database Error: {e}")
            conn.rollback()
            raise e
        finally:
            cur.close()
            db_pool.putconn(conn)
    finally:
        if os.path.exists(local_path):
            os.remove(local_path)

def run_local_sqs():
    client = boto3.client("sqs", endpoint_url=os.environ["SQS_ENDPOINT"], region_name=os.environ["AWS_REGION"])
    url = os.environ["SQS_QUEUE_URL"]
    print("Listening for local SQS messages.", flush=True)
    while True:
        try:
            response = client.receive_message(QueueUrl=url, WaitTimeSeconds=20, VisibilityTimeout=600)
        except (BotoCoreError, ClientError) as error:
            print(f"SQS receive failed: {error}", flush=True)
            time.sleep(5)
            continue
        for message in response.get("Messages", []):
            try:
                process_message(message["Body"])
                client.delete_message(QueueUrl=url, ReceiptHandle=message["ReceiptHandle"])
            except Exception as error:
                print(f"SQS job {message['MessageId']} failed: {error}", flush=True)


def backfill_thumbnails():
    # Only completed photos need backfill. New uploads are handled by the queue.
    after = "00000000-0000-0000-0000-000000000000"
    failures = 0
    while True:
        conn = db_pool.getconn()
        try:
            with conn, conn.cursor() as cur:
                cur.execute("""SELECT id, storage_url FROM photos WHERE processed
                    AND thumbnail_key IS NULL AND id > %s ORDER BY id LIMIT 30""", (after,))
                batch = cur.fetchall()
        finally:
            db_pool.putconn(conn)
        if not batch:
            if failures:
                raise RuntimeError(f"{failures} thumbnail(s) require another attempt")
            return
        for photo_id, key in batch:
            after = photo_id
            try:
                with tempfile.NamedTemporaryFile(suffix=".jpg") as local:
                    s3.download_file(BUCKET_NAME, key, local.name)
                    ensure_thumbnail(photo_id, key, local.name)
            except Exception as error:
                failures += 1
                print(f"Thumbnail failed for {photo_id}: {type(error).__name__}", flush=True)
            time.sleep(0.25)


def main():
    provider = os.getenv("PHOTO_QUEUE_PROVIDER", "smq").lower()
    if provider == "local-sqs":
        return run_local_sqs()
    if provider != "smq":
        raise ValueError(f"Unsupported PHOTO_QUEUE_PROVIDER: {provider}")

    from mns.account import Account
    from mns.mns_exception import MNSServerException, MNSClientException
    account = Account(os.environ["SMQ_ENDPOINT"], os.environ["SMQ_ACCESS_KEY_ID"],
                      os.environ["SMQ_ACCESS_KEY_SECRET"])
    queue = account.get_queue(os.environ["SMQ_QUEUE_NAME"])
    queue.set_encoding(True)
    print("Starting GrabPic AI Worker... Listening for SMQ messages.")
    while True:
        try:
            message = queue.receive_message(wait_seconds=20)
        except (MNSServerException, MNSClientException) as error:
            if error.type != "MessageNotExist":
                print(f"SMQ receive failed: {error.type}", flush=True)
                time.sleep(5)
            continue

        try:
            process_message(message.message_body)
            queue.delete_message(message.receipt_handle)
        except Exception as error:
            print(f"SMQ job {message.message_id} failed: {error}", flush=True)


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["backfill-thumbnails"]:
        backfill_thumbnails()
    else:
        main()
