import io
import tempfile
import unittest

from PIL import Image
from thumbnails import save_thumbnail


class Storage:
    def upload_fileobj(self, source, bucket, key, ExtraArgs):
        self.data = source.read()
        self.key = key


class ThumbnailTests(unittest.TestCase):
    def test_detailed_photos_fit_mobile_budget(self):
        with tempfile.NamedTemporaryFile() as source:
            Image.effect_noise((1200, 900), 70).save(source.name, "JPEG", quality=95)
            storage = Storage()
            key = save_thumbnail(storage, "fixture", "albums/team/id.jpg", source.name)
            self.assertEqual(key, "albums/team/id.thumb.jpg")
            self.assertEqual(key, storage.key)
            self.assertLessEqual(len(storage.data), 40*1024)
            with Image.open(io.BytesIO(storage.data)) as thumb:
                self.assertLessEqual(max(thumb.size), 640)
                self.assertAlmostEqual(thumb.width/thumb.height, 4/3, places=2)

    def test_portrait_orientation_is_applied_once(self):
        with tempfile.NamedTemporaryFile() as source:
            image = Image.new("RGB", (1200, 800))
            exif = image.getexif()
            exif[274] = 6
            image.save(source.name, "JPEG", exif=exif)
            storage = Storage()
            save_thumbnail(storage, "fixture", "albums/team/id.jpg", source.name)
            with Image.open(io.BytesIO(storage.data)) as thumb:
                self.assertEqual(thumb.size, (427, 640))
                self.assertIsNone(thumb.getexif().get(274))
