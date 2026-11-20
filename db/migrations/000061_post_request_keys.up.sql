ALTER TABLE social_posts ADD COLUMN request_key text;
CREATE UNIQUE INDEX social_posts_request_key_unique ON social_posts(author_id, request_key)
    WHERE request_key IS NOT NULL;
