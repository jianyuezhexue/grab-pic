CREATE SEQUENCE photo_ingest_seq;
ALTER TABLE photos ADD COLUMN ingest_seq bigint, ADD COLUMN thumbnail_key text;
ALTER TABLE photos ALTER COLUMN ingest_seq SET DEFAULT nextval('photo_ingest_seq');
