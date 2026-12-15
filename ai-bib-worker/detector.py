"""CPU bib detection with a second pass only for images without valid readings."""
import io
import re
from pathlib import Path

import cv2 as cv
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from rapidocr_onnxruntime import RapidOCR

cv.setNumThreads(1)
cv.ocl.setUseOpenCL(False)


def decode(data):
    with Image.open(io.BytesIO(data)) as image:
        if image.format not in ("JPEG", "PNG", "WEBP") or image.width * image.height > 25_000_000:
            raise ValueError("Unsupported image")
        ImageOps.exif_transpose(image, in_place=True)
        return cv.cvtColor(np.asarray(image.convert("RGB")), cv.COLOR_RGB2BGR)


def regions(session, image, side):
    height, width = image.shape[:2]
    scale = side / max(height, width)
    small = cv.resize(image, (max(1, round(width * scale)), max(1, round(height * scale))))
    y, x = [(side - d) // 2 for d in small.shape[:2]]
    frame = np.full((side, side, 3), 114, np.uint8)
    frame[y:y + small.shape[0], x:x + small.shape[1]] = small
    tensor = np.ascontiguousarray(frame[:, :, ::-1].transpose(2, 0, 1)[None], dtype=np.float32) / 255
    pred = session.run(None, {session.get_inputs()[0].name: tensor})[0][0].T
    pred = pred[pred[:, 4] > .25]
    rect = pred[:, :4].copy()
    rect[:, :2] -= rect[:, 2:] / 2
    for i in cv.dnn.NMSBoxes(rect.tolist(), pred[:, 4].tolist(), .25, .45):
        left, top, w, h = map(float, rect[i])
        a, b = (left - x) / scale, (top - y) / scale
        w, h = w / scale, h / scale
        x0, y0 = max(0, a), max(0, b)
        x1, y1 = min(width, a + w), min(height, b + h)
        if min(x1 - x0, y1 - y0) < 5:
            continue
        tile = image[max(0, round(b - .08*h)):round(b + 1.08*h),
                     max(0, round(a - .08*w)):round(a + 1.08*w)]
        box = [x0/width, y0/height, (x1-x0)/width, (y1-y0)/height]
        yield tile, box, float(pred[i, 4])


class Detector:
    def __init__(self):
        self.sessions = {}
        self.ocr = RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1,
                            det_limit_type="max", det_limit_side_len=960)
        self.ocr.text_rec.rec_image_shape = [3, 48, 128]

    def session(self, side):
        if side not in self.sessions:
            options = ort.SessionOptions()
            options.intra_op_num_threads = options.inter_op_num_threads = 1
            options.enable_cpu_mem_arena = False
            path = Path(__file__).with_name(f"bib{side}.onnx")
            self.sessions[side] = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
        return self.sessions[side]

    def read(self, tile):
        height = min(512, max(32, round(256 * tile.shape[0] / tile.shape[1])))
        tile = cv.resize(tile, (256, height))
        scale = 192 / max(height, 256)
        boxes, _ = self.ocr.text_det(cv.resize(tile, None, fx=scale, fy=scale))
        if boxes is None or not len(boxes):
            return None
        dims = np.linalg.norm(boxes[:, 1:3] - boxes[:, :2], axis=2)
        valid = [r / scale for r, (w, h) in zip(boxes, dims) if h >= 9 and 1.1*h < w < 4.8*h]
        if not valid:
            return None
        crops = self.ocr.get_crop_img_list(tile, [max(valid, key=cv.contourArea)])
        text, score = self.ocr.text_rec(crops)[0][0]
        text = text.strip()
        if score >= .9 and re.fullmatch(r"(?=.*[0-9])[A-Za-z0-9]{1,24}", text):
            return text.upper(), float(score)

    def detect(self, image):
        found = {}
        for side in (320, 448):
            for tile, box, confidence in regions(self.session(side), image, side):
                reading = self.read(tile)
                if reading:
                    number, score = reading
                    if number not in found or score > found[number][2]:
                        found[number] = (box, confidence, score)
            if found:
                break
        return [(number, *values) for number, values in found.items()]
