ALTER TABLE photos ADD COLUMN IF NOT EXISTS photographer_name text NOT NULL DEFAULT '未署名';
