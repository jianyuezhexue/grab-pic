FROM python:3.11-slim

# TF_CPP_MIN_LOG_LEVEL silences TensorFlow's startup noise.
# CUDA_VISIBLE_DEVICES=-1 forces CPU: the host GPU has 4GB and Immich already holds it.
ENV PYTHONUNBUFFERED=1 \
    TF_CPP_MIN_LOG_LEVEL=3 \
    CUDA_VISIBLE_DEVICES=-1 \
    DEEPFACE_HOME=/app

# opencv-python needs libGL and glib at runtime. Use the Aliyun VPC mirror.
RUN sed -i 's|deb.debian.org|mirrors.cloud.aliyuncs.com|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
        libgl1 \
        libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ARG PIP_INDEX_URL=http://mirrors.cloud.aliyuncs.com/pypi/simple/
ARG PIP_TRUSTED_HOST=mirrors.cloud.aliyuncs.com
ARG PIP_DISABLE_PIP_VERSION_CHECK=1

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install -r requirements.txt

# Pre-download RetinaFace + GhostFaceNet weights before copying application code
# so code-only changes can reuse the model layer.
RUN python -c "import numpy as np; from deepface import DeepFace; \
DeepFace.represent(np.zeros((160,160,3), dtype='uint8'), model_name='GhostFaceNet', \
detector_backend='retinaface', enforce_detection=False)"

COPY . .

# Role is chosen by START_CMD: unset runs the queue worker; the search API sets it to
# "uvicorn api:app --host 0.0.0.0 --port 5000". exec keeps PID 1 so signals reach the app.
CMD ["sh", "-c", "exec ${START_CMD:-python main.py}"]
