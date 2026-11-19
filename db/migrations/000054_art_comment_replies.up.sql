ALTER TABLE art_comments ADD COLUMN reply_to bigint REFERENCES art_comments(id) ON DELETE SET NULL;
CREATE INDEX art_comments_reply_to_idx ON art_comments (reply_to) WHERE reply_to IS NOT NULL;
