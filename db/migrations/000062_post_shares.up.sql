ALTER TABLE social_posts ADD COLUMN shares bigint NOT NULL DEFAULT 0 CHECK (shares >= 0);
ALTER TABLE art_posts ADD COLUMN shares bigint NOT NULL DEFAULT 0 CHECK (shares >= 0);
