ALTER TABLE IF EXISTS sruzen_requests DROP CONSTRAINT IF EXISTS sruzen_requests_user_message_fk;
ALTER TABLE IF EXISTS sruzen_requests DROP CONSTRAINT IF EXISTS sruzen_requests_assistant_message_fk;
DROP TABLE IF EXISTS sruzen_messages;
DROP TABLE IF EXISTS sruzen_requests;
DROP TABLE IF EXISTS sruzen_consents;
