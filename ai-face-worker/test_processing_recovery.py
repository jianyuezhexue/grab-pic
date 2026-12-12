"""Run against a migrated disposable PostgreSQL database with ALBUM_WORKER_DB_TEST=1."""
import json
import os
import sys
import unittest
import uuid
from unittest.mock import Mock, patch

from PIL import Image


@unittest.skipUnless(os.getenv("ALBUM_WORKER_DB_TEST") == "1", "requires a migrated test database")
class ProcessingRecoveryTests(unittest.TestCase):
    def setUp(self):
        import main
        self.worker = main
        self.album, self.photo = str(uuid.uuid4()), str(uuid.uuid4())
        self.db = main.db_pool.getconn()
        self.addCleanup(main.db_pool.putconn, self.db)
        self.addCleanup(self.clean_fixture)
        with self.db, self.db.cursor() as cur:
            cur.execute("INSERT INTO shared_albums(id, title, host_id) VALUES(%s,'test','host')", (self.album,))
            cur.execute("""INSERT INTO photos(id,album_id,storage_url,access_mode)
                        VALUES (%s,%s,'test.jpg','PROTECTED')""", (self.photo, self.album))
        self.body = json.dumps({"photoId":self.photo, "storageUrl":"test.jpg"})
        self.storage = self.enterContext(patch.object(main, "s3"))
        self.storage.download_file.side_effect = lambda _, __, path: Image.new("RGB", (80,80)).save(path)
        self.model = Mock()
        self.enterContext(patch.dict(sys.modules, {"deepface": self.model}))

    def clean_fixture(self):
        with self.db, self.db.cursor() as cur:
            cur.execute("DELETE FROM photo_embeddings WHERE photo_id=%s", (self.photo,))
            cur.execute("DELETE FROM photos WHERE id=%s", (self.photo,))
            cur.execute("DELETE FROM shared_albums WHERE id=%s", (self.album,))

    def state(self):
        with self.db, self.db.cursor() as cur:
            cur.execute("""SELECT processed, inference_timeouts, thumbnail_key,
                (SELECT count(*) FROM photo_embeddings WHERE photo_id=photos.id)
                FROM photos WHERE id=%s""", (self.photo,))
            return cur.fetchone()

    def test_timeout_then_success_then_redelivery(self):
        face = {"face_confidence":1,"embedding":[0.1]*512,"facial_area":{"x":1}}
        self.model.DeepFace.represent.side_effect = [self.worker.DeepFaceTimeout(), [face]]
        with self.assertRaises(self.worker.DeepFaceTimeout):
            self.worker.process_message(self.body)
        self.assertEqual(self.state(), (False,1,"test.thumb.jpg",0))
        self.worker.process_message(self.body)
        self.worker.process_message(self.body)
        self.assertEqual(self.state(), (True,0,"test.thumb.jpg",1))
        self.storage.upload_fileobj.assert_called_once()

    def test_exhausted_timeouts_are_distinct_from_no_detected_faces(self):
        self.model.DeepFace.represent.side_effect = self.worker.DeepFaceTimeout()
        for _ in range(2):
            with self.assertRaises(self.worker.DeepFaceTimeout):
                self.worker.process_message(self.body)
        self.worker.process_message(self.body)
        self.worker.process_message(self.body)
        self.assertEqual(self.state(), (False,3,"test.thumb.jpg",0))
        self.assertEqual(self.model.DeepFace.represent.call_count, 3)
