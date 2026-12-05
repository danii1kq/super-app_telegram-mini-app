CREATE TABLE poll_notice_backfill (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    cutover timestamptz NOT NULL DEFAULT statement_timestamp(),
    last_post_id bigint NOT NULL DEFAULT 0,
    last_user_id bigint NOT NULL DEFAULT 0,
    finished boolean NOT NULL DEFAULT false
);
INSERT INTO poll_notice_backfill DEFAULT VALUES;
