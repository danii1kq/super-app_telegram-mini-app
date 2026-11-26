DROP INDEX notification_delivery_pending_reply_digest_idx;
DELETE FROM notification_delivery WHERE kind = 'activity.reply_digest';
DROP INDEX user_activity_quiet_unread_idx;
ALTER TABLE user_activity DROP COLUMN quiet_delivery_id;
ALTER TABLE user_settings DROP CONSTRAINT activity_quiet_hours,
    DROP COLUMN activity_quiet_start, DROP COLUMN activity_quiet_end;
