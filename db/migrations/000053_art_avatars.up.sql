ALTER TABLE art_media
    ADD COLUMN avatar_sealed bytea,
    ADD COLUMN avatar_key_id text,
    ADD COLUMN avatar_bytes integer NOT NULL DEFAULT 0
        CHECK (avatar_bytes BETWEEN 0 AND 49152);
