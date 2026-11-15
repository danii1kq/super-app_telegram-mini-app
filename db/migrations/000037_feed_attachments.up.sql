-- Feed attachments: one file per post or comment.
--
-- Owner: backend/internal/core/social.
--
-- The bytes are sealed and served through the server, which re-checks that the
-- viewer may read the post or comment. A deleted post closes its attachment with
-- it, because the read goes through the same visibility rule.

CREATE TABLE social_attachments (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Exactly one of post_id and comment_id is set.
    post_id     bigint      REFERENCES social_posts(id) ON DELETE CASCADE,
    comment_id  bigint      REFERENCES social_comments(id) ON DELETE CASCADE,
    uploader_id bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text        NOT NULL CHECK (kind IN ('image', 'gif')),
    mime        text        NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
    width       integer     NOT NULL CHECK (width > 0 AND width <= 4096),
    height      integer     NOT NULL CHECK (height > 0 AND height <= 4096),
    size_bytes  bigint      NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
    content_sealed bytea    NOT NULL,
    key_id      text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK ((post_id IS NULL) <> (comment_id IS NULL))
);

CREATE UNIQUE INDEX social_attachments_post_idx ON social_attachments (post_id) WHERE post_id IS NOT NULL;
CREATE UNIQUE INDEX social_attachments_comment_idx ON social_attachments (comment_id) WHERE comment_id IS NOT NULL;

-- A per-person quota, so one account cannot fill the storage.
CREATE INDEX social_attachments_uploader_idx ON social_attachments (uploader_id, created_at DESC);
