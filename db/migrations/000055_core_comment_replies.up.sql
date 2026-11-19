ALTER TABLE social_comments
    ADD COLUMN reply_to_id bigint REFERENCES social_comments(id) ON DELETE SET NULL;

CREATE INDEX social_comments_reply_to_idx ON social_comments (reply_to_id)
    WHERE reply_to_id IS NOT NULL;
