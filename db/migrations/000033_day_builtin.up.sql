CREATE TABLE day_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    details_sealed bytea NOT NULL,
    key_id text NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    all_day boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    CHECK (ends_at - starts_at BETWEEN interval '1 minute' AND interval '30 days')
);
CREATE INDEX day_events_owner_start ON day_events(user_id, starts_at);
