ALTER TABLE art_comments ADD COLUMN request_key text;
CREATE UNIQUE INDEX art_comments_request_idx
    ON art_comments (author_id, post_id, request_key) WHERE request_key IS NOT NULL;

ALTER TABLE art_comments DROP CONSTRAINT art_comments_body_check;
ALTER TABLE art_comments ADD CONSTRAINT art_comments_body_check CHECK (char_length(body) <= 1000);

CREATE TABLE art_comment_media (
    comment_id bigint PRIMARY KEY REFERENCES art_comments(id) ON DELETE CASCADE,
    owner_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    width integer NOT NULL CHECK (width > 0),
    height integer NOT NULL CHECK (height > 0),
    size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 12582912),
    content_sealed bytea NOT NULL,
    key_id text NOT NULL,
    preview_sealed bytea,
    preview_key_id text,
    preview_bytes integer NOT NULL CHECK (preview_bytes BETWEEN 0 AND 262144)
);
CREATE INDEX art_comment_media_owner_idx ON art_comment_media (owner_id);
