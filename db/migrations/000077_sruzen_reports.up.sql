-- SruZen feedback reports. Metadata lasts 30 days; optional encrypted excerpts
-- share the seven-day request lifetime and disappear with history clear/revoke.

CREATE TABLE sruzen_reports (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id       bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id      text NOT NULL,
    request_hash   text NOT NULL,
    message_id     bigint REFERENCES sruzen_messages(id) ON DELETE SET NULL,
    category       text NOT NULL CHECK (category IN
                   ('dangerous_advice','incorrect_answer','rude','technical_error')),
    status         text NOT NULL DEFAULT 'new' CHECK (status IN ('new','review','closed')),
    technical      jsonb NOT NULL DEFAULT '{}'::jsonb
                   CHECK (jsonb_typeof(technical)='object'),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    expires_at     timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
    UNIQUE (owner_id, client_id)
);
CREATE INDEX sruzen_reports_status_created_idx ON sruzen_reports(status,created_at,id);
CREATE INDEX sruzen_reports_expires_idx ON sruzen_reports(expires_at);

CREATE TABLE sruzen_report_excerpts (
    report_id             bigint PRIMARY KEY REFERENCES sruzen_reports(id) ON DELETE CASCADE,
    request_id            bigint NOT NULL UNIQUE REFERENCES sruzen_requests(id) ON DELETE CASCADE,
    user_message_id       bigint NOT NULL,
    assistant_message_id  bigint NOT NULL,
    user_ciphertext       bytea NOT NULL,
    user_key_id           text NOT NULL,
    assistant_ciphertext  bytea NOT NULL,
    assistant_key_id      text NOT NULL,
    created_at            timestamptz NOT NULL DEFAULT now(),
    expires_at            timestamptz NOT NULL,
    CHECK (expires_at<=created_at + interval '7 days')
);
CREATE INDEX sruzen_report_excerpts_expires_idx ON sruzen_report_excerpts(expires_at);

CREATE TABLE sruzen_report_audit (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    admin_id   bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    report_id  bigint REFERENCES sruzen_reports(id) ON DELETE SET NULL,
    action     text NOT NULL CHECK (action IN ('view','status')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sruzen_report_audit_created_idx ON sruzen_report_audit(created_at,id);
