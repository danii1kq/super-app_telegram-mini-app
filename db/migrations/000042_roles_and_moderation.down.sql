DROP INDEX IF EXISTS social_reports_open_once_idx;
DROP INDEX IF EXISTS social_reports_queue_idx;
ALTER TABLE social_reports
    DROP COLUMN IF EXISTS resolved_by,
    DROP COLUMN IF EXISTS resolved_at,
    DROP COLUMN IF EXISTS resolution_note;

DROP TABLE IF EXISTS user_restrictions;

DROP INDEX IF EXISTS social_comments_hidden_idx;
DROP INDEX IF EXISTS social_posts_hidden_idx;
ALTER TABLE social_comments DROP COLUMN IF EXISTS hidden_at, DROP COLUMN IF EXISTS hidden_by;
ALTER TABLE social_posts DROP COLUMN IF EXISTS hidden_at, DROP COLUMN IF EXISTS hidden_by;

DROP INDEX IF EXISTS users_role_idx;
ALTER TABLE users DROP COLUMN IF EXISTS role;
