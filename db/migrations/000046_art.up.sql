CREATE TABLE art_profiles (
    user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    settings jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE art_posts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
    caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 2000),
    tags text[] NOT NULL DEFAULT '{}',
    section text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX art_posts_author_idx ON art_posts (author_id, id DESC);
CREATE INDEX art_posts_tags_idx ON art_posts USING gin (tags);
CREATE TABLE art_media (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id bigint REFERENCES art_posts(id) ON DELETE CASCADE,
    position smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 5),
    mime text NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    size_bytes integer NOT NULL,
    content_sealed bytea NOT NULL,
    key_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (post_id, position)
);
CREATE INDEX art_media_owner_idx ON art_media (owner_id);
CREATE TABLE art_follows (
    follower_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    author_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (follower_id, author_id),
    CHECK (follower_id <> author_id)
);
CREATE INDEX art_follows_author_idx ON art_follows (author_id);
CREATE TABLE art_likes (
    post_id bigint NOT NULL REFERENCES art_posts(id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (post_id, user_id)
);
CREATE TABLE art_saves (
    post_id bigint NOT NULL REFERENCES art_posts(id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, post_id)
);
CREATE TABLE art_comments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    post_id bigint NOT NULL REFERENCES art_posts(id) ON DELETE CASCADE,
    author_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX art_comments_post_idx ON art_comments (post_id, id DESC);
CREATE TABLE art_contests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
    task text NOT NULL CHECK (char_length(task) BETWEEN 1 AND 2000),
    ends_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE art_entries (
    contest_id bigint NOT NULL REFERENCES art_contests(id) ON DELETE CASCADE,
    post_id bigint NOT NULL REFERENCES art_posts(id) ON DELETE CASCADE,
    author_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (contest_id, post_id),
    UNIQUE (contest_id, author_id)
);
CREATE TABLE art_votes (
    contest_id bigint NOT NULL,
    post_id bigint NOT NULL,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (contest_id, user_id),
    FOREIGN KEY (contest_id, post_id) REFERENCES art_entries(contest_id, post_id) ON DELETE CASCADE
);
