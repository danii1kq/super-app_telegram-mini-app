DROP TABLE announcements;
DROP INDEX user_settings_news_idx;
ALTER TABLE user_settings DROP COLUMN news_subscribed_at;
