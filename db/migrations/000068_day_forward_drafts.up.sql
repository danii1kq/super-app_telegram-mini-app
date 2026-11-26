CREATE TABLE day_forward_drafts (
    owner_lookup text PRIMARY KEY,
    token_hash text NOT NULL,
    telegram_update_id bigint NOT NULL,
    draft_sealed bytea,
    key_id text,
    event_id bigint,
    expires_at timestamptz NOT NULL
);

CREATE INDEX day_forward_drafts_expiry_idx ON day_forward_drafts (expires_at, owner_lookup);
