DELETE FROM notification_delivery WHERE kind='activity.event';
DROP TABLE user_activity;
ALTER TABLE user_settings DROP COLUMN activity_bot_notifications;
