-- Roles and moderation.
--
-- A role is a server-side fact, never a client flag: the panel reads it from
-- this column on every request. Hiding content is a state, not an event, so a
-- hidden post carries hidden_at and hidden_by; social_moderation_actions stays
-- the audit log of who did what and when.

ALTER TABLE users
    ADD COLUMN role text NOT NULL DEFAULT 'user'
        CHECK (role IN ('user', 'moderator', 'admin'));

CREATE INDEX users_role_idx ON users (role) WHERE role <> 'user';

-- Hidden content: one column pair instead of replaying the audit log on read.
ALTER TABLE social_posts
    ADD COLUMN hidden_at timestamptz,
    ADD COLUMN hidden_by bigint REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE social_comments
    ADD COLUMN hidden_at timestamptz,
    ADD COLUMN hidden_by bigint REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX social_posts_hidden_idx ON social_posts (hidden_at) WHERE hidden_at IS NOT NULL;
CREATE INDEX social_comments_hidden_idx ON social_comments (hidden_at) WHERE hidden_at IS NOT NULL;

-- A mute or a ban has an expiry, an author and a reason. A boolean on users
-- cannot say who did it or when it ends.
CREATE TABLE user_restrictions (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       text        NOT NULL CHECK (kind IN ('mute', 'ban')),
    reason     text        NOT NULL,
    issued_by  bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX user_restrictions_active_idx
    ON user_restrictions (user_id, kind)
    WHERE revoked_at IS NULL;

-- Report resolution: who closed it, when, and why.
ALTER TABLE social_reports
    ADD COLUMN resolved_by     bigint REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN resolved_at     timestamptz,
    ADD COLUMN resolution_note text;

CREATE INDEX social_reports_queue_idx ON social_reports (state, created_at DESC);

-- One open report per person per object: a second tap must not flood the queue.
CREATE UNIQUE INDEX social_reports_open_once_idx
    ON social_reports (reporter_id, target_kind, target_id)
    WHERE state = 'open';
