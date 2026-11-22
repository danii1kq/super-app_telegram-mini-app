ALTER TABLE user_settings ADD COLUMN activity_bot_notifications boolean NOT NULL DEFAULT false;

CREATE TABLE user_activity (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('feed_reply', 'art_reply', 'friend_request', 'appeal_decision')),
    target_id   bigint NOT NULL CHECK (target_id > 0),
    related_id  bigint NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    read_at     timestamptz,
    UNIQUE (user_id, kind, target_id, related_id)
);
CREATE INDEX user_activity_history_idx ON user_activity(user_id, id DESC);
CREATE INDEX user_activity_unread_idx ON user_activity(user_id, id DESC) WHERE read_at IS NULL;

INSERT INTO user_activity(user_id, kind, target_id, related_id, created_at)
SELECT CASE WHEN requester_id=user_low THEN user_high ELSE user_low END,
       'friend_request', requester_id, version, updated_at
FROM social_friend_requests WHERE state='pending';
