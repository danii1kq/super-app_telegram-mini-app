ALTER TABLE social_comments ADD COLUMN pinned boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX social_comments_one_pin_per_post ON social_comments(post_id) WHERE pinned;
