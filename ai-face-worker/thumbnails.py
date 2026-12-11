"""Create a deterministic, private JPEG thumbnail from an album original."""
import io

from PIL import Image, ImageOps


def save_thumbnail(s3, bucket, source_key, path):
    key = source_key.removesuffix(".jpg") + ".thumb.jpg"
    with Image.open(path) as original:
        if original.width * original.height > 25_000_000:
            raise ValueError("Image exceeds the thumbnail pixel limit")
        image = ImageOps.exif_transpose(original)
        image.thumbnail((640, 640), Image.Resampling.LANCZOS)
        image = image.convert("RGB")
        # Keep even busy foliage and noisy race photos cheap on a mobile grid.
        for quality in (78, 62, 46, 32):
            output = io.BytesIO()
            image.save(output, "JPEG", quality=quality, optimize=True)
            if output.tell() <= 40 * 1024:
                break
        while output.tell() > 40 * 1024:
            image.thumbnail((max(1, image.width * 3 // 4), max(1, image.height * 3 // 4)),
                            Image.Resampling.LANCZOS)
            output = io.BytesIO()
            image.save(output, "JPEG", quality=60, optimize=True)
        output.seek(0)
        s3.upload_fileobj(output, bucket, key, ExtraArgs={"ContentType": "image/jpeg"})
    return key
