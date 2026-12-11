-- Negative values keep historical rows before every newly ingested photo.
CREATE OR REPLACE PROCEDURE backfill_photo_sequence() LANGUAGE plpgsql AS $$
DECLARE last_id uuid; next_id uuid; base bigint := -9223372036854775807;
BEGIN
  SELECT COALESCE(max(ingest_seq), base) INTO base FROM photos WHERE ingest_seq < 0;
  LOOP
    WITH batch AS (
      SELECT id FROM photos WHERE ingest_seq IS NULL AND (last_id IS NULL OR id > last_id)
      ORDER BY id LIMIT 5000
    ), numbered AS (
      SELECT id, row_number() OVER (ORDER BY id) AS n FROM batch
    ), updated AS (
      UPDATE photos p SET ingest_seq = base + n FROM numbered b
      WHERE p.id = b.id RETURNING p.id
    ) SELECT id INTO next_id FROM updated ORDER BY id DESC LIMIT 1;
    EXIT WHEN next_id IS NULL;
    last_id := next_id;
    base := base + 5000;
    COMMIT;
  END LOOP;
END $$;
CALL backfill_photo_sequence();
DROP PROCEDURE backfill_photo_sequence();
