ARG PYTHON_IMAGE=python:3.12-slim
FROM scratch AS pretrained
ARG HF_ENDPOINT=https://hf-mirror.com
ADD --checksum=sha256:bf024fad1091ed3280e48f8ff2dcdf68785abaa56dad02588c0feed1a6529c42 ${HF_ENDPOINT}/Marqo/marqo-fashionSigLIP/resolve/c56244cc94f92419e8369fa71efdaf403b124ce8/open_clip_config.json?download=true /huggingface/hub/models--Marqo--marqo-fashionSigLIP/snapshots/c56244cc94f92419e8369fa71efdaf403b124ce8/open_clip_config.json
ADD --checksum=sha256:41be1d42956162309c6be661702d9d8e444412395fe32c760f3b19c0c159251d ${HF_ENDPOINT}/HopitAI/moda-fashion-vision-fp16/resolve/9f3358c2257e86c35d0525e331e0ff1cc8872911/vision_encoder.safetensors?download=true /huggingface/hub/models--HopitAI--moda-fashion-vision-fp16/snapshots/9f3358c2257e86c35d0525e331e0ff1cc8872911/vision_encoder.safetensors
ADD --checksum=sha256:2b18fbdd196a7ee12702c2fceaa6f812fe70d1154573a43bd62667b9157ee48d ${HF_ENDPOINT}/Xenova/segformer_b2_clothes/resolve/cb6ac44e641faa309f29561c1afe08d87ef52631/onnx/model_quantized.onnx?download=true /huggingface/hub/models--Xenova--segformer_b2_clothes/snapshots/cb6ac44e641faa309f29561c1afe08d87ef52631/onnx/model_quantized.onnx
ADD --checksum=sha256:a79551df90c79834bcd3bb3845ef9d966b5449a3a9b2833ae8404778ca5d65d2 https://download.pytorch.org/models/ssdlite320_mobilenet_v3_large_coco-a79551df.pth /torch/hub/checkpoints/ssdlite320_mobilenet_v3_large_coco-a79551df.pth

FROM ${PYTHON_IMAGE}
WORKDIR /app
ENV HF_HOME=/opt/models/huggingface TORCH_HOME=/opt/models/torch PYTHONUNBUFFERED=1
ARG DEBIAN_MIRROR=https://mirrors.aliyun.com
RUN sed -i "s|http://deb.debian.org/|${DEBIAN_MIRROR}/|g" /etc/apt/sources.list.d/debian.sources && apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple
ARG TORCH_CPU_INDEX=https://mirrors.nju.edu.cn/pytorch/whl/cpu
RUN --mount=type=cache,target=/root/.cache/pip pip install --extra-index-url "${TORCH_CPU_INDEX}" torch==2.7.1+cpu torchvision==0.22.1+cpu
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt
COPY model-checksums.sha256 ./
RUN --mount=from=pretrained,target=/model-input cd /model-input && sha256sum -c /app/model-checksums.sha256 && \
    while read -r hash file; do install -D -m 644 "$file" "/opt/models/$file" || exit 1; done < /app/model-checksums.sha256
ENV HF_HUB_OFFLINE=1
COPY encoder.py service.py ./
USER 65534:65534
CMD ["python", "-m", "uvicorn", "service:app", "--host", "0.0.0.0", "--port", "5012", "--workers", "1"]
