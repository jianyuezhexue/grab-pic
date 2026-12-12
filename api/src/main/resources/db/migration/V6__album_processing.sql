CREATE TABLE album_upload_receipts (
    album_id uuid NOT NULL REFERENCES shared_albums ON DELETE CASCADE,
    batch_id uuid NOT NULL,
    selection text NOT NULL,
    PRIMARY KEY (album_id, batch_id)
);
CREATE TABLE photo_processing_outbox (
    photo_id uuid PRIMARY KEY REFERENCES photos ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX photo_processing_outbox_order ON photo_processing_outbox(created_at, photo_id);
ALTER TABLE photos ADD COLUMN inference_timeouts integer NOT NULL DEFAULT 0;

-- Recover jobs lost between a historical upload and its queue publication.
INSERT INTO photo_processing_outbox(photo_id)
SELECT id FROM photos WHERE NOT processed;
