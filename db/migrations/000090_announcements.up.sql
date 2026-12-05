ALTER TABLE user_settings ADD COLUMN news_subscribed_at timestamptz;
CREATE INDEX user_settings_news_idx ON user_settings(user_id) WHERE news_subscribed_at IS NOT NULL;

CREATE TABLE announcements (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id bigint REFERENCES users(id) ON DELETE SET NULL,
    request_id uuid NOT NULL UNIQUE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    fanout_after bigint NOT NULL DEFAULT 0,
    fanout_done boolean NOT NULL DEFAULT false
);
CREATE INDEX announcements_fanout_idx ON announcements(id) WHERE NOT fanout_done;
