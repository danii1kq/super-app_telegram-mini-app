-- Telegram avatars: one cached thumbnail per account.
--
-- Owner: backend/internal/core/user.
--
-- The bytes are fetched by the server with the bot token and stored sealed. A
-- browser never sees a Bot API URL, because that URL carries the token. The row
-- is refreshed at most every six hours, so a profile read does not call Telegram.

CREATE TABLE user_avatars (
    user_id     bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    -- Telegram file_unique_id: when it changes, the photo changed.
    file_unique_id text NOT NULL,
    content_sealed  bytea NOT NULL,
    key_id          text NOT NULL,
    mime            text NOT NULL DEFAULT 'image/jpeg',
    fetched_at  timestamptz NOT NULL DEFAULT now(),
    -- A failed fetch is remembered so a broken photo is not retried on every read.
    failed_at   timestamptz
);

CREATE INDEX user_avatars_fetched_idx ON user_avatars (fetched_at);
