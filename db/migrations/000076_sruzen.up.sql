-- SruZen private wellbeing conversations. Owner: backend/internal/apps/sruzen.
-- Message text exists only in ciphertext. Request metadata is deliberately
-- separate so a later reports migration can reference non-clinical metadata.

CREATE TABLE sruzen_consents (
    user_id     bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version     integer NOT NULL CHECK (version > 0),
    accepted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at  timestamptz,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sruzen_requests (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id       bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id      text NOT NULL,
    request_hash   text NOT NULL,
    state          text NOT NULL DEFAULT 'active'
                   CHECK (state IN ('active', 'complete', 'failed', 'cancelled', 'deleted')),
    kind           text NOT NULL DEFAULT 'generated' CHECK (kind IN ('generated', 'crisis')),
    consent_version integer NOT NULL CHECK (consent_version > 0),
    user_message_id bigint,
    assistant_message_id bigint,
    error_code     text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    expires_at     timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
    UNIQUE (owner_id, client_id)
);

CREATE TABLE sruzen_messages (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id  bigint NOT NULL REFERENCES sruzen_requests(id) ON DELETE CASCADE,
    owner_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role        text NOT NULL CHECK (role IN ('user', 'assistant')),
    ciphertext  bytea NOT NULL,
    key_id      text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
    UNIQUE (request_id, role)
);

ALTER TABLE sruzen_requests
    ADD CONSTRAINT sruzen_requests_user_message_fk
    FOREIGN KEY (user_message_id) REFERENCES sruzen_messages(id) ON DELETE SET NULL;
ALTER TABLE sruzen_requests
    ADD CONSTRAINT sruzen_requests_assistant_message_fk
    FOREIGN KEY (assistant_message_id) REFERENCES sruzen_messages(id) ON DELETE SET NULL;

CREATE INDEX sruzen_messages_owner_created_idx
    ON sruzen_messages (owner_id, created_at, id);
CREATE INDEX sruzen_messages_expires_idx ON sruzen_messages (expires_at);
CREATE INDEX sruzen_requests_expires_idx ON sruzen_requests (expires_at);
CREATE INDEX sruzen_requests_active_idx ON sruzen_requests (owner_id, id)
    WHERE state = 'active';
