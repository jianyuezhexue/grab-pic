ALTER TABLE shared_albums
    ADD COLUMN bib_search_enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN bib_backfill_after bigint;

CREATE INDEX bib_enabled_albums ON shared_albums(id) WHERE bib_search_enabled;

CREATE TABLE photo_bib_jobs (
    photo_id uuid PRIMARY KEY REFERENCES photos ON DELETE CASCADE,
    album_id uuid NOT NULL REFERENCES shared_albums ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','no_bib','failed')),
    attempts integer NOT NULL DEFAULT 0,
    available_at timestamptz NOT NULL DEFAULT now(),
    lease uuid,
    version integer NOT NULL DEFAULT 1,
    edited boolean NOT NULL DEFAULT false,
    UNIQUE(album_id,photo_id)
);
CREATE INDEX bib_queue ON photo_bib_jobs(album_id,available_at)
    WHERE status IN ('queued','running');

CREATE TABLE photo_bib_detections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    album_id uuid NOT NULL,
    photo_id uuid NOT NULL,
    bib_number varchar(24) NOT NULL CHECK (bib_number ~ '^[A-Z0-9]+$' AND bib_number ~ '[0-9]'),
    bbox real[] CHECK (cardinality(bbox)=4),
    detection_score real,
    ocr_score real,
    source text NOT NULL DEFAULT 'ai' CHECK (source IN ('ai','manual')),
    FOREIGN KEY (album_id,photo_id) REFERENCES photo_bib_jobs(album_id,photo_id) ON DELETE CASCADE,
    UNIQUE(photo_id,bib_number)
);
CREATE INDEX bib_search ON photo_bib_detections(album_id,bib_number,photo_id);

-- Serialize uploads against settings changes so no photo falls between scans.
CREATE FUNCTION enqueue_bib_photo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (SELECT bib_search_enabled FROM shared_albums WHERE id=NEW.album_id FOR SHARE) THEN
        INSERT INTO photo_bib_jobs(photo_id,album_id) VALUES (NEW.id,NEW.album_id);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER enqueue_bib AFTER INSERT ON photos FOR EACH ROW EXECUTE FUNCTION enqueue_bib_photo();

-- One bounded page per transaction. The existing (album_id, ingest_seq) index
-- allows us to resume even when earlier photographs have been removed.
CREATE FUNCTION backfill_bibs() RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    target uuid;
    cursor_seq bigint;
    last_seq bigint;
BEGIN
    SELECT id,bib_backfill_after INTO target,cursor_seq FROM shared_albums
    WHERE bib_search_enabled AND bib_backfill_after IS NOT NULL
    LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN false; END IF;
    WITH batch AS (
        SELECT id,ingest_seq FROM photos WHERE album_id=target AND ingest_seq>cursor_seq
        ORDER BY ingest_seq LIMIT 500
    ), enqueue AS (
        INSERT INTO photo_bib_jobs(photo_id,album_id) SELECT id,target FROM batch
        ON CONFLICT(photo_id) DO NOTHING
    )
    SELECT max(ingest_seq) INTO last_seq FROM batch;
    UPDATE shared_albums SET bib_backfill_after=last_seq WHERE id=target;
    RETURN true;
END $$;
