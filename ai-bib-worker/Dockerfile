ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple
FROM python:3.12-slim AS models
WORKDIR /models
COPY prepare.py .
ARG PIP_INDEX_URL
RUN pip install --no-cache-dir onnx==1.23.2 && python prepare.py

FROM python:3.12-slim
WORKDIR /worker
ARG DEBIAN_MIRROR=https://mirrors.aliyun.com
RUN sed -i "s|http://deb.debian.org/|${DEBIAN_MIRROR}/|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
ARG PIP_INDEX_URL
RUN pip install --no-cache-dir -r requirements.txt && python -c "import cv2,rapidocr_onnxruntime"
COPY --from=models /models/bib320.onnx /models/bib448.onnx ./
COPY main.py detector.py ./
USER 65534
CMD ["python","-u","main.py"]
