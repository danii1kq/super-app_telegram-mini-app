-- Refuse to discard existing SruArt reports during a downgrade.
ALTER TABLE social_reports DROP CONSTRAINT social_reports_target_kind_check;
ALTER TABLE social_reports ADD CONSTRAINT social_reports_target_kind_check
    CHECK (target_kind IN ('post', 'comment', 'message', 'user'));
ALTER TABLE art_media DROP COLUMN preview_sealed, DROP COLUMN preview_key_id,
    DROP COLUMN preview_mime, DROP COLUMN preview_bytes;
ALTER TABLE art_posts DROP COLUMN hidden_at;
ALTER TABLE user_settings DROP COLUMN srunal_rules_version, DROP COLUMN art_rules_version;
