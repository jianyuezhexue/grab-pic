-- A cancelled concurrent build leaves an invalid index under the requested name.
DO $$
DECLARE broken regclass;
BEGIN
  FOR broken IN SELECT indexrelid FROM pg_index
    WHERE NOT indisvalid AND indexrelid IN (
      to_regclass('photos_album_seq_idx'),to_regclass('photos_author_seq_idx'),to_regclass('faces_photo_idx'))
  LOOP
    EXECUTE format('DROP INDEX %s', broken);
  END LOOP;
END $$;
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS photos_album_seq_idx ON photos(album_id, ingest_seq DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS photos_author_seq_idx ON photos(album_id, photographer_name, ingest_seq DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS faces_photo_idx ON photo_embeddings(photo_id);
