ALTER TABLE social_comments ADD COLUMN request_key text;
CREATE UNIQUE INDEX social_comments_request_idx
    ON social_comments (author_id, post_id, request_key) WHERE request_key IS NOT NULL;
