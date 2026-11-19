ALTER TABLE user_settings
    ADD COLUMN srunal_rules_version integer NOT NULL DEFAULT 0,
    ADD COLUMN art_rules_version integer NOT NULL DEFAULT 0;

ALTER TABLE art_posts ADD COLUMN hidden_at timestamptz;

ALTER TABLE art_media
    ADD COLUMN preview_sealed bytea,
    ADD COLUMN preview_key_id text,
    ADD COLUMN preview_mime text,
    ADD COLUMN preview_bytes integer NOT NULL DEFAULT 0
        CHECK (preview_bytes BETWEEN 0 AND 262144);

ALTER TABLE social_reports DROP CONSTRAINT social_reports_target_kind_check;
ALTER TABLE social_reports ADD CONSTRAINT social_reports_target_kind_check
    CHECK (target_kind IN ('post', 'comment', 'message', 'user', 'art_post', 'art_profile'));
