"""CPU upper-clothing parsing and MODA Vision encoding."""

import io
import json
import os
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
import torch
from torchvision.models.detection import (
    SSDLite320_MobileNet_V3_Large_Weights,
    ssdlite320_mobilenet_v3_large,
)
from huggingface_hub import hf_hub_download
from open_clip.model import _build_vision_tower
from open_clip.transform import PreprocessCfg, image_transform_v2
from PIL import Image, ImageOps
from safetensors.torch import load_file


def decode(data):
    with Image.open(io.BytesIO(data)) as image:
        if (
            image.format not in ("JPEG", "WEBP", "PNG")
            or image.width * image.height > 25_000_000
        ):
            raise ValueError("Unsupported image")
        return ImageOps.exif_transpose(image).convert("RGB")


class Encoder:
    def __init__(self):
        torch.set_num_threads(2)
        cv2.setNumThreads(1)
        config = hf_hub_download(
            "Marqo/marqo-fashionSigLIP",
            "open_clip_config.json",
            revision="c56244cc94f92419e8369fa71efdaf403b124ce8",
        )
        weights = hf_hub_download(
            "HopitAI/moda-fashion-vision-fp16",
            "vision_encoder.safetensors",
            revision="9f3358c2257e86c35d0525e331e0ff1cc8872911",
        )
        cfg = json.loads(Path(config).read_text())
        arch = cfg["model_cfg"]
        self.model = _build_vision_tower(arch["embed_dim"], arch["vision_cfg"]).eval()
        self.model.load_state_dict(
            {k.removeprefix("visual."): v for k, v in load_file(weights).items()}
        )
        self.transform = image_transform_v2(
            PreprocessCfg(size=224, **cfg["preprocess_cfg"]), is_train=False
        )
        path = os.getenv("UPPER_SEGMENT_MODEL") or hf_hub_download(
            "Xenova/segformer_b2_clothes",
            "onnx/model_quantized.onnx",
            revision="cb6ac44e641faa309f29561c1afe08d87ef52631",
        )
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.parser = ort.InferenceSession(
            path, options, providers=["CPUExecutionProvider"]
        )
        weights = SSDLite320_MobileNet_V3_Large_Weights.COCO_V1
        self.people = ssdlite320_mobilenet_v3_large(weights=weights).eval()
        self.person_input = weights.transforms()

    @torch.inference_mode()
    def person_tiles(self, image):
        detections = self.people([self.person_input(image)])[0]
        for box, score, label in zip(
            detections["boxes"], detections["scores"], detections["labels"]
        ):
            if label != 1 or score < 0.25:
                continue
            left, top, right, bottom = box.round().int().tolist()
            if min(right - left, bottom - top) >= 24:
                yield left, top, right - left, bottom - top

    def regions(self, image):
        pixels = (
            np.asarray(
                image.resize((512, 512), Image.Resampling.BILINEAR), dtype=np.float32
            )
            / 255
        )
        pixels = (pixels - np.float32([0.485, 0.456, 0.406])) / np.float32(
            [0.229, 0.224, 0.225]
        )
        logits = self.parser.run(
            None, {self.parser.get_inputs()[0].name: pixels.transpose(2, 0, 1)[None]}
        )[0]
        mask = cv2.resize(
            (logits[0].argmax(0) == 4).astype("uint8"),
            image.size,
            interpolation=cv2.INTER_NEAREST,
        )
        count, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        for i in range(1, count):
            x, y, w, h, area = map(int, stats[i])
            if min(w, h) < 12 or area < max(100, image.width * image.height * 0.0006):
                continue
            crop = image.crop((x, y, x + w, y + h))
            alpha = Image.fromarray(
                (labels[y : y + h, x : x + w] == i).astype("uint8") * 255
            )
            yield (
                (x, y, w, h),
                Image.composite(
                    crop, Image.new("RGB", crop.size, (128, 128, 128)), alpha
                ),
            )

    @torch.inference_mode()
    def encode(self, crop):
        vector = self.model(self.transform(crop).unsqueeze(0))
        return torch.nn.functional.normalize(vector, dim=-1)[0].tolist()

    def extract(self, image, reference=False):
        image.thumbnail((1400, 1400))
        width, height = image.size
        tiles = [(0, 0, width, height)]
        if not reference:
            tiles.extend(self.person_tiles(image))
        candidates = []
        for left, top, w, h in tiles:
            for (x, y, bw, bh), crop in self.regions(
                image.crop((left, top, left + w, top + h))
            ):
                candidates.append(((x + left, y + top, bw, bh), crop))
        kept = []
        for box, crop in sorted(
            candidates, key=lambda item: item[0][2] * item[0][3], reverse=True
        ):
            x, y, w, h = box
            if any(
                max(0, min(x + w, a + c) - max(x, a))
                * max(0, min(y + h, b + d) - max(y, b))
                > 0.55 * min(w * h, c * d)
                for (a, b, c, d), _ in kept
            ):
                continue
            kept.append((box, crop))
            if reference:
                break
        return [
            ([x / width, y / height, w / width, h / height], self.encode(crop))
            for (x, y, w, h), crop in kept
        ]
