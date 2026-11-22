ALTER TABLE social_reports DROP CONSTRAINT social_reports_target_kind_check;
ALTER TABLE social_reports ADD CONSTRAINT social_reports_target_kind_check
    CHECK (target_kind IN ('post', 'comment', 'message', 'user', 'art_post', 'art_profile'));
ALTER TABLE art_comments DROP COLUMN hidden_at;
