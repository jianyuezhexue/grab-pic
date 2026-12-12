"""Run against a migrated, isolated database without a running worker."""

import os
import unittest
import uuid
from contextlib import closing

from psycopg2.extensions import parse_dsn

from service import connect, take, finish


@unittest.skipUnless(os.getenv("UPPER_JOB_TEST") == "1", "requires isolated database")
class JobLifecycle(unittest.TestCase):
    def setUp(self):
        host = parse_dsn(os.environ["UPPER_DATABASE_URL"]).get("host")
        if host not in {"127.0.0.1", "localhost", "::1"}:
            self.fail("Local job tests require a loopback database")
        self.db = self.enterContext(closing(connect()))
        self.album, self.photo = (str(uuid.uuid4()) for _ in range(2))
        self.db.autocommit = True
        self.cur = self.enterContext(self.db.cursor())
        self.cur.execute(
            "INSERT INTO shared_albums(id,title,host_id,upper_search_enabled) VALUES(%s,'test','owner',true)",
            (self.album,),
        )
        self.cur.execute(
            "INSERT INTO photos(id,album_id,storage_url,access_mode) VALUES(%s,%s,'test.jpg','PUBLIC')",
            (self.photo, self.album),
        )
        self.addCleanup(self.cleanup)

    def cleanup(self):
        self.cur.execute("DELETE FROM photos WHERE id=%s", (self.photo,))
        self.cur.execute("DELETE FROM shared_albums WHERE id=%s", (self.album,))

    def test_expired_lease_and_delete(self):
        photo, _, old = take()
        self.assertEqual(photo, self.photo)
        self.assertIsNone(take())
        self.cur.execute(
            "UPDATE photo_upper_jobs SET available_at=now() WHERE photo_id=%s", (photo,)
        )
        _, _, new = take()
        finish(photo, old, [])
        items = [([0, 0, 0.5, 0.5], [1.0] + [0.0] * 767)]
        finish(photo, new, items)
        finish(photo, new, items)
        self.cur.execute(
            "SELECT count(*) FROM photo_upper_embeddings WHERE photo_id=%s", (photo,)
        )
        self.assertEqual(self.cur.fetchone(), (1,))
        self.cur.execute("DELETE FROM photos WHERE id=%s", (photo,))
        self.cur.execute(
            "SELECT count(*) FROM photo_upper_embeddings WHERE photo_id=%s", (photo,)
        )
        self.assertEqual(self.cur.fetchone(), (0,))

    def test_retry_then_no_upper(self):
        photo, _, lease = take()
        finish(photo, lease, None)
        self.cur.execute(
            "UPDATE photo_upper_jobs SET available_at=now() WHERE photo_id=%s", (photo,)
        )
        _, _, lease = take()
        finish(photo, lease, [])
        self.cur.execute(
            "SELECT status,attempts FROM photo_upper_jobs WHERE photo_id=%s", (photo,)
        )
        self.assertEqual(self.cur.fetchone(), ("no_upper", 2))
