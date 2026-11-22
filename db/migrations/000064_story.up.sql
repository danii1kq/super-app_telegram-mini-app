CREATE TABLE story_runs (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    story_id text NOT NULL CHECK (story_id IN ('zero-rank', 'last-frequency')),
    content_sealed bytea NOT NULL,
    content_key_id text NOT NULL,
    PRIMARY KEY (user_id, story_id)
);

CREATE TABLE story_turn_limits (
    user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    usage_day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
    used integer NOT NULL DEFAULT 0,
    last_request_at timestamptz,
    lease_token text,
    lease_until timestamptz
);
