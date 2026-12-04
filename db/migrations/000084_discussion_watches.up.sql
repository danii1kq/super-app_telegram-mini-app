CREATE TABLE social_post_watches (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id bigint NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    last_read_id bigint NOT NULL CHECK (last_read_id >= 0),
    PRIMARY KEY (user_id, post_id)
);
CREATE INDEX social_post_watches_post_idx ON social_post_watches (post_id);
CREATE INDEX social_comments_discussion_idx ON social_comments (post_id, id)
    WHERE deleted_at IS NULL AND hidden_at IS NULL;
