ALTER TABLE shared_albums ADD COLUMN upper_search_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE photo_upper_jobs (
 photo_id uuid REFERENCES photos ON DELETE CASCADE, version integer NOT NULL DEFAULT 1,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','no_upper','failed')),
 attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(), lease uuid,
 PRIMARY KEY(photo_id,version)
);
CREATE INDEX upper_queue_idx ON photo_upper_jobs(available_at) WHERE status IN ('queued','running');
CREATE TABLE photo_upper_embeddings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), photo_id uuid NOT NULL, version integer NOT NULL,
 instance_no integer NOT NULL, bbox real[] NOT NULL CHECK(cardinality(bbox)=4), embedding vector(768) NOT NULL,
 UNIQUE(photo_id,version,instance_no), FOREIGN KEY(photo_id,version) REFERENCES photo_upper_jobs ON DELETE CASCADE
);
CREATE FUNCTION enqueue_upper_photo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (SELECT upper_search_enabled FROM shared_albums WHERE id=NEW.album_id FOR SHARE) THEN
   INSERT INTO photo_upper_jobs(photo_id) VALUES(NEW.id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER enqueue_upper AFTER INSERT ON photos FOR EACH ROW EXECUTE FUNCTION enqueue_upper_photo();
