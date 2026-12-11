import os
import re
import asyncio
import hmac
import time
import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager
from functools import lru_cache
import signal
import tempfile
import requests
from PIL import Image
from psycopg2 import pool
from fastapi import FastAPI, UploadFile, File, Form, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

from dotenv import load_dotenv

MAX_IMAGE_PIXELS = 25_000_000
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

DEEPFACE_TIMEOUT_SECS = 180

def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError:
        return default

def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default

def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}

FACE_SEARCH_HIGH_RECALL = _env_bool("FACE_SEARCH_HIGH_RECALL", False)
FACE_SEARCH_MATCH_THRESHOLD = max(
    0.0,
    min(
        1.0,
        _env_float(
            "FACE_SEARCH_MATCH_THRESHOLD",
            0.90 if FACE_SEARCH_HIGH_RECALL else 0.55,
        ),
    ),
)
FACE_SEARCH_MAX_RESULTS = max(
    1,
    min(500, _env_int("FACE_SEARCH_MAX_RESULTS", 500 if FACE_SEARCH_HIGH_RECALL else 200)),
)
FACE_SEARCH_QUERY_MAX_FACES = max(
    1,
    _env_int("FACE_SEARCH_QUERY_MAX_FACES", 3 if FACE_SEARCH_HIGH_RECALL else 1),
)
FACE_SEARCH_SELFIE_ENFORCE_DETECTION = _env_bool(
    "FACE_SEARCH_SELFIE_ENFORCE_DETECTION",
    not FACE_SEARCH_HIGH_RECALL,
)


def _face_area(face: dict) -> int:
    facial_area = face.get("facial_area") or {}
    width = int(facial_area.get("w", 0) or 0)
    height = int(facial_area.get("h", 0) or 0)
    return max(0, width) * max(0, height)

class DeepFaceTimeout(Exception):
    pass

def _timeout_handler(signum, frame):
    raise DeepFaceTimeout("DeepFace processing timed out")

load_dotenv()
TURNSTILE_SECRET = os.getenv("TURNSTILE_SECRET", "").strip()
TURNSTILE_ALLOWED_HOSTNAMES = {
    host.strip().lower()
    for host in os.getenv("TURNSTILE_ALLOWED_HOSTNAMES", "").split(",")
    if host.strip()
}

def _get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    return get_remote_address(request)

limiter = Limiter(key_func=_get_client_ip)
def warm_model():
    import numpy as np
    from deepface import DeepFace
    DeepFace.represent(np.zeros((160, 160, 3), dtype="uint8"), model_name="GhostFaceNet",
                       detector_backend="retinaface", enforce_detection=False)


@asynccontextmanager
async def lifespan(_app):
    # Pay first-inference cost before admitting real users into the bounded queue.
    await asyncio.get_running_loop().run_in_executor(executor, warm_model)
    try:
        yield
    finally:
        executor.shutdown(wait=True, cancel_futures=True)


app = FastAPI(lifespan=lifespan)
app.state.limiter = limiter

@app.exception_handler(RateLimitExceeded)
async def _rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        content={"error": "Too many search requests. Please wait a moment and try again."},
        status_code=429,
    )

ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["POST"],
    allow_headers=["Content-Type", "X-Turnstile-Token"],
)

MAX_FILE_SIZE = 5 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}

IMAGE_SIGNATURES = {
    b'\xff\xd8\xff': "image/jpeg",
    b'\x89PNG\r\n\x1a\n': "image/png",
    b'RIFF': "image/webp",
}

@lru_cache(maxsize=1)
def connection_pool():
    return pool.ThreadedConnectionPool(1, 3, host=os.getenv("DB_HOST"),
        database=os.getenv("DB_NAME"), user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"), port=os.getenv("DB_PORT"))

# Spawn keeps the model and its signal timeout on the child's main thread.
executor = ProcessPoolExecutor(max_workers=1, mp_context=multiprocessing.get_context("spawn"))
outstanding = 0
model_slot = asyncio.Semaphore(1)

def _validate_image_bytes(content: bytes) -> bool:
    if len(content) < 12:
        return False
    if content[:3] == b'\xff\xd8\xff':
        return True
    if content[:8] == b'\x89PNG\r\n\x1a\n':
        return True
    if content[:4] == b'RIFF' and content[8:12] == b'WEBP':
        return True
    return False

def _is_human(turnstile_token: str | None, remote_ip: str | None = None) -> bool:
    if not TURNSTILE_SECRET:
        return True
    if not turnstile_token:
        return False
    payload = {"secret": TURNSTILE_SECRET, "response": turnstile_token}
    if remote_ip:
        payload["remoteip"] = remote_ip
    try:
        response = requests.post(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            data=payload,
            timeout=5,
        )
        data = response.json()
        if not bool(data.get("success")):
            return False
        if TURNSTILE_ALLOWED_HOSTNAMES:
            hostname = str(data.get("hostname", "")).strip().lower()
            return hostname in TURNSTILE_ALLOWED_HOSTNAMES
        return True
    except Exception:
        return False


@app.post("/search")
@limiter.limit("5/minute")
async def search_faces(
    request: Request,
    album_id: str = Form(...),
    file: UploadFile = File(...),
    match_threshold: float | None = Form(None, ge=0.35, le=0.65),
):
    return await submit_search(request, album_id, file, match_threshold)


@app.post("/service/search")
async def service_search(request: Request, album_id: str = Form(...), file: UploadFile = File(...),
                         match_threshold: float | None = Form(None, ge=0.35, le=0.65)):
    expected = os.getenv("GRABPIC_SERVICE_KEY", "")
    if not expected or not hmac.compare_digest(request.headers.get("X-GrabPic-Service-Key", "").encode(), expected.encode()):
        return JSONResponse(content={"error": "Unauthorized service"}, status_code=403)
    return await limited_service_search(request, album_id, file, match_threshold)


@limiter.limit(lambda: os.getenv("GRABPIC_SERVICE_SEARCH_RATE", "60/minute"))
async def limited_service_search(request: Request, album_id, file, match_threshold):
    return await submit_search(request, album_id, file, match_threshold)



async def submit_search(request, album_id, file, match_threshold):
    if not re.match(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', album_id, re.I):
        return JSONResponse(content={"error": "Invalid album."}, status_code=400)

    if file.content_type not in ALLOWED_CONTENT_TYPES:
        return JSONResponse(
            content={"error": "Invalid file type. Please upload a JPEG, PNG, or WebP image."},
            status_code=400
        )

    global outstanding
    if outstanding >= 3:
        return JSONResponse(content={"error": "Search capacity reached"}, status_code=503)
    outstanding += 1
    started = time.monotonic()
    submitted = False
    acquired = False
    def release(_):
        global outstanding
        outstanding -= 1
        if acquired:
            model_slot.release()
    try:
        token = request.headers.get("x-turnstile-token")
        if not await asyncio.to_thread(_is_human, token, _get_client_ip(request)):
            return JSONResponse(content={"error": "Bot check failed"}, status_code=403)
        content = await file.read(MAX_FILE_SIZE + 1)
        if len(content) > MAX_FILE_SIZE:
            return JSONResponse(content={"error": "File too large"}, status_code=413)
        queued_at = time.monotonic()
        try:
            await asyncio.wait_for(model_slot.acquire(), timeout=20)
        except asyncio.TimeoutError:
            return JSONResponse(content={"error": "Search queue timed out"}, status_code=503)
        acquired = True
        print(f"search_queue_ms={1000*(time.monotonic()-queued_at):.0f}", flush=True)
        future = asyncio.get_running_loop().run_in_executor(executor, analyze, album_id, content, match_threshold, started + DEEPFACE_TIMEOUT_SECS)
        future.add_done_callback(release)
        submitted = True
        return await asyncio.shield(future)
    finally:
        if not submitted:
            release(None)


def analyze(album_id, content, match_threshold, deadline):
    from deepface import DeepFace
    if len(content) > MAX_FILE_SIZE:
        return JSONResponse(
            content={"error": "File too large. Maximum selfie size is 5 MB."},
            status_code=400
        )

    if len(content) == 0:
        return JSONResponse(content={"error": "Empty file."}, status_code=400)

    if not _validate_image_bytes(content):
        return JSONResponse(
            content={"error": "File is not a valid image. Please upload a real JPEG, PNG, or WebP photo."},
            status_code=400
        )

    temp_file = tempfile.NamedTemporaryFile(delete=False, suffix=".jpg")
    temp_file.write(content)
    temp_file.close()

    try:
        try:
            with Image.open(temp_file.name) as img:
                w, h = img.size
                if w * h > MAX_IMAGE_PIXELS:
                    return JSONResponse(
                        content={"error": "Image dimensions are too large. Please upload a smaller photo."},
                        status_code=400
                    )
        except Exception:
            return JSONResponse(
                content={"error": "Could not read image. Please upload a valid JPEG, PNG, or WebP photo."},
                status_code=400
            )

        try:
            signal.signal(signal.SIGALRM, _timeout_handler)
            remaining = int(deadline - time.monotonic())
            if remaining < 1:
                raise DeepFaceTimeout("Search deadline elapsed")
            signal.alarm(remaining)
            infer_start = time.monotonic()
            faces = DeepFace.represent(
                img_path=temp_file.name,
                model_name="GhostFaceNet",
                detector_backend="retinaface",
                enforce_detection=FACE_SEARCH_SELFIE_ENFORCE_DETECTION
            )
            signal.alarm(0)
        except DeepFaceTimeout:
            signal.alarm(0)
            return JSONResponse(
                content={"error": "Face analysis timed out. Please try a clearer photo."},
                status_code=408
            )
        except ValueError:
            signal.alarm(0)
            return JSONResponse(content={"error": "No face detected in selfie. Please try again."}, status_code=400)
        finally:
            signal.alarm(0)

        print(f"search_inference_ms={1000*(time.monotonic()-infer_start):.0f}", flush=True)
        candidate_faces = [f for f in faces if f.get("embedding") and f.get("face_confidence", 0) > 0]
        if not candidate_faces:
            return JSONResponse(content={"error": "No face detected in selfie. Please try again."}, status_code=400)

        candidate_faces.sort(key=_face_area, reverse=True)
        query_embeddings = [
            f["embedding"] for f in candidate_faces[:FACE_SEARCH_QUERY_MAX_FACES]
        ]

        query_start = time.monotonic()
        db_pool = connection_pool()
        conn = db_pool.getconn()
        try:
            cur = conn.cursor()

            query = """
                SELECT p.id, MIN(pe.embedding <=> %s) AS best_distance
                FROM photo_embeddings pe
                JOIN photos p ON p.id = pe.photo_id
                WHERE p.album_id = %s
                  -- Older workers indexed the whole image when RetinaFace found no face.
                  AND NOT COALESCE(pe.box_area @> '{"x":0,"y":0,"left_eye":null,"right_eye":null}'::jsonb, false)
                GROUP BY p.id
                HAVING MIN(pe.embedding <=> %s) <= %s
                ORDER BY best_distance ASC, p.id ASC LIMIT %s
            """
            best_by_photo_id: dict[str, float] = {}
            for embedding in query_embeddings:
                embedding_str = f"[{','.join(map(str, embedding))}]"
                cur.execute(
                    query,
                    (
                        embedding_str,
                        album_id,
                        embedding_str,
                        FACE_SEARCH_MATCH_THRESHOLD if match_threshold is None else match_threshold,
                        FACE_SEARCH_MAX_RESULTS,
                    ),
                )
                for photo_id, best_distance in cur.fetchall():
                    key = str(photo_id)
                    if key not in best_by_photo_id or best_distance < best_by_photo_id[key]:
                        best_by_photo_id[key] = best_distance

            results = sorted(best_by_photo_id.items(), key=lambda item: (item[1], item[0]))[
                :FACE_SEARCH_MAX_RESULTS
            ]
            cur.close()
        finally:
            db_pool.putconn(conn)

        print(f"search_sql_ms={1000*(time.monotonic()-query_start):.0f}", flush=True)
        photo_ids = [photo_id for photo_id, _ in results]
        
        print(f"Guest search complete! Found {len(photo_ids)} matching photos.")
        return {"matched_photo_ids": photo_ids}

    except Exception as e:
        print(f"API Error: {e}")
        return JSONResponse(content={"error": "Something went wrong during the search."}, status_code=500)
    finally:
        if os.path.exists(temp_file.name):
            os.remove(temp_file.name)

if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "5000"))
    uvicorn.run(app, host="0.0.0.0", port=port)
