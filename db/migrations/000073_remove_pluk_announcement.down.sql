ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS pluk_announcement_seen boolean NOT NULL DEFAULT false;
