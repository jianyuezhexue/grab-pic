"""Launch one host process against the loopback-only Compose project."""
import argparse
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOST = "127.0.0.1"
WEB = f"http://{HOST}:13003"
ISSUER = f"http://{HOST}:19556"
API = f"http://{HOST}:18083"
FACE = f"http://{HOST}:15000"
UPPER = f"http://{HOST}:15012"
STORAGE = f"http://{HOST}:19000"
QUEUE = f"http://{HOST}:19324"
DB = "grabpic_local"

def local_env():
    # Only toolchain locations cross the boundary. Never inherit cloud profiles,
    # production credentials, service endpoints or a developer's DATABASE_URL.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "JAVA_HOME", "TMPDIR", "LANG") if k in os.environ}
    env.update(
        DB_HOST=HOST, DB_PORT="15432", DB_NAME=DB, DB_USER=DB, DB_USERNAME=DB, DB_PASSWORD=DB,
        REDIS_URL=f"redis://{HOST}:16379", AWS_REGION="us-east-1", AWS_BUCKET_NAME="grabpic-local",
        AWS_ACCESS_KEY_ID=DB, AWS_SECRET_ACCESS_KEY="local-storage-password",
        AWS_DEFAULT_REGION="us-east-1", AWS_CONFIG_FILE=os.devnull, AWS_SHARED_CREDENTIALS_FILE=os.devnull, AWS_EC2_METADATA_DISABLED="true",
        AWS_S3_ENDPOINT=STORAGE, AWS_ENDPOINT_URL_S3=STORAGE, PHOTO_QUEUE_PROVIDER="local-sqs",
        SQS_ENDPOINT=QUEUE, SQS_QUEUE_URL=QUEUE + "/000000000000/grabpic-local",
        WEB=WEB, ISSUER_PORT="19556", CASDOOR_ISSUER=ISSUER, CASDOOR_JWKS_URI=ISSUER + "/keys",
        CASDOOR_CLIENT_ID="upper-local", NEXT_PUBLIC_CASDOOR_ISSUER=ISSUER,
        NEXT_PUBLIC_CASDOOR_CLIENT_ID="upper-local", CORS_ALLOWED_ORIGINS=WEB, ALLOWED_ORIGINS=WEB,
        API_INTERNAL_URL=API, AI_API_INTERNAL_URL=FACE, UPPER_ENCODER_URL=UPPER, PORT="18083",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY="", TURNSTILE_SECRET="", IMAGE_PROXY_ALLOWED_HOSTS=HOST,
        PYTHON_DOTENV_DISABLED="1", TF_NUM_INTRAOP_THREADS="2", TF_NUM_INTEROP_THREADS="1",
    )
    return env

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("service", choices=["init", "issuer", "api", "web", "face", "worker", "upper", "bib"])
    parser.add_argument("--python", help="Python executable for the selected worker")
    args = parser.parse_args()
    work = ROOT / ("ai-garment-worker" if args.service == "upper" else "ai-face-worker")
    if args.service == "bib":
        work = ROOT / "ai-bib-worker"
    python = str(Path(args.python).absolute() if args.python else work / ".venv/bin/python")
    commands = {
        "init": (ROOT, [python, str(ROOT / "deploy/local/init.py")]),
        "face": (work, [python, "-m", "uvicorn", "api:app", "--host", HOST, "--port", "15000"]),
        "upper": (work, [python, "-m", "uvicorn", "service:app", "--host", HOST, "--port", "15012"]),
        "bib": (work, [python, "main.py"]),
        "worker": (work, [python, "main.py"]),
        "web": (ROOT / "grab-pic-web", ["npm", "run", "dev", "--", "--hostname", HOST, "-p", "13003"]),
        "api": (ROOT / "api", ["./mvnw", "spring-boot:run", "-Dspring-boot.run.arguments=--server.address=127.0.0.1"]),
        "issuer": (ROOT, ["node", "ai-garment-worker/tests/local-issuer.cjs"]),
    }
    cwd, command = commands[args.service]
    os.chdir(cwd)
    os.execvpe(command[0], command, local_env())

if __name__ == "__main__":
    main()
