CREATE TABLE social_post_saves (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id bigint NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, post_id)
);
CREATE INDEX social_post_saves_post_idx ON social_post_saves(post_id);
