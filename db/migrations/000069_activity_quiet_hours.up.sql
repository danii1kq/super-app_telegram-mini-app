ALTER TABLE user_settings
    ADD COLUMN activity_quiet_start smallint,
    ADD COLUMN activity_quiet_end smallint,
    ADD CONSTRAINT activity_quiet_hours CHECK (
        (activity_quiet_start IS NULL AND activity_quiet_end IS NULL)
        OR (activity_quiet_start IS NOT NULL AND activity_quiet_end IS NOT NULL
            AND activity_quiet_start BETWEEN 0 AND 1439 AND activity_quiet_end BETWEEN 0 AND 1439
            AND activity_quiet_start <> activity_quiet_end)
    );

ALTER TABLE user_activity ADD COLUMN quiet_delivery_id bigint;
CREATE INDEX user_activity_quiet_unread_idx ON user_activity (quiet_delivery_id)
    WHERE quiet_delivery_id IS NOT NULL AND read_at IS NULL;

CREATE UNIQUE INDEX notification_delivery_pending_reply_digest_idx ON notification_delivery (user_id)
    WHERE kind = 'activity.reply_digest' AND state = 'pending';
