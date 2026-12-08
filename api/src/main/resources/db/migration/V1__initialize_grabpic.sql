CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS shared_albums (
    id uuid PRIMARY KEY,
    title varchar(255) NOT NULL,
    organization varchar(255),
    event varchar(255),
    host_id varchar(255) NOT NULL,
    created_at timestamp(6)
);

CREATE TABLE IF NOT EXISTS photos (
    id uuid PRIMARY KEY,
    album_id uuid NOT NULL REFERENCES shared_albums(id),
    storage_url varchar(255) NOT NULL,
    access_mode varchar(255) NOT NULL CHECK (access_mode IN ('PUBLIC', 'PROTECTED')),
    processed boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS photo_embeddings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    photo_id uuid NOT NULL REFERENCES photos(id),
    embedding vector(512),
    box_area jsonb
);

ALTER TABLE photos REPLICA IDENTITY FULL;

-- Adopt databases that already had the album table before versioned migrations.
ALTER TABLE shared_albums
    ADD COLUMN IF NOT EXISTS organization varchar(255),
    ADD COLUMN IF NOT EXISTS event varchar(255);

CREATE INDEX IF NOT EXISTS shared_albums_host_org_event_idx
    ON shared_albums (host_id, organization, event);
CREATE INDEX IF NOT EXISTS shared_albums_host_event_idx
    ON shared_albums (host_id, event);
