-- Keep message IDs, encryption bindings and report references intact.
CREATE TABLE chat_sessions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    legacy boolean NOT NULL DEFAULT false,
    UNIQUE (id, user_id)
);
CREATE INDEX chat_sessions_user_updated_idx ON chat_sessions (user_id, updated_at DESC, id DESC);
CREATE INDEX chat_sessions_expiry_idx ON chat_sessions (updated_at, id);
CREATE UNIQUE INDEX chat_sessions_legacy_idx ON chat_sessions (user_id) WHERE legacy;

-- The retired built-in messenger still has historical tables. A rename keeps
-- its data and attachment foreign keys intact while releasing the old name.
ALTER TABLE IF EXISTS chat_messages RENAME TO legacy_chat_messages;
ALTER TABLE sruzen_messages RENAME TO chat_messages;
ALTER TABLE sruzen_requests
    ADD COLUMN session_id bigint,
    ADD COLUMN memory_eligible boolean NOT NULL DEFAULT false;
ALTER TABLE chat_messages ADD COLUMN session_id bigint, ADD COLUMN is_crisis boolean NOT NULL DEFAULT false;

INSERT INTO chat_sessions (user_id, title, created_at, updated_at, legacy)
SELECT owner_id, 'Previous conversations', min(created_at), max(updated_at), true
FROM sruzen_requests
WHERE expires_at > now()
GROUP BY owner_id;

UPDATE sruzen_requests AS request SET session_id = session.id
FROM chat_sessions AS session
WHERE request.owner_id = session.user_id AND session.legacy;

UPDATE chat_messages AS message SET session_id = request.session_id, is_crisis = request.kind = 'crisis'
FROM sruzen_requests AS request
WHERE message.request_id = request.id AND message.owner_id = request.owner_id;

ALTER TABLE sruzen_requests
    ADD CONSTRAINT sruzen_requests_session_owner_fk FOREIGN KEY (session_id, owner_id)
        REFERENCES chat_sessions (id, user_id) ON DELETE CASCADE,
    ADD CONSTRAINT sruzen_requests_id_owner_session_key UNIQUE (id, owner_id, session_id);
ALTER TABLE chat_messages
    ADD CONSTRAINT chat_messages_session_owner_fk FOREIGN KEY (session_id, owner_id)
        REFERENCES chat_sessions (id, user_id) ON DELETE CASCADE,
    ADD CONSTRAINT chat_messages_request_owner_session_fk FOREIGN KEY (request_id, owner_id, session_id)
        REFERENCES sruzen_requests (id, owner_id, session_id) ON DELETE CASCADE;
CREATE INDEX sruzen_requests_session_idx ON sruzen_requests (session_id, owner_id);
CREATE INDEX chat_messages_session_id_idx ON chat_messages (session_id, owner_id, id DESC);
CREATE INDEX chat_messages_memory_idx ON chat_messages (owner_id, id) WHERE NOT is_crisis AND session_id IS NOT NULL;

-- The old image can still read/write the existing message shape during rollback.
CREATE VIEW sruzen_messages WITH (security_invoker = true) AS
SELECT id, request_id, owner_id, role, ciphertext, key_id, created_at, expires_at
FROM chat_messages AS message
WHERE session_id IS NULL OR EXISTS (
    SELECT FROM chat_sessions AS session WHERE session.id = message.session_id AND session.legacy
);

-- Legacy writes continue to join the import session after an image rollback.
CREATE FUNCTION sruzen_attach_legacy_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO chat_sessions (user_id, title, created_at, updated_at, legacy)
    VALUES (NEW.owner_id, 'Previous conversations', NEW.created_at, NEW.updated_at, true)
    ON CONFLICT (user_id) WHERE legacy DO UPDATE
        SET updated_at = greatest(chat_sessions.updated_at, excluded.updated_at)
    RETURNING id INTO NEW.session_id;
    RETURN NEW;
END $$;
CREATE TRIGGER sruzen_attach_legacy_request BEFORE INSERT ON sruzen_requests
    FOR EACH ROW WHEN (NEW.session_id IS NULL) EXECUTE FUNCTION sruzen_attach_legacy_request();

CREATE FUNCTION sruzen_attach_legacy_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT request.session_id, request.kind = 'crisis' INTO STRICT NEW.session_id, NEW.is_crisis
    FROM sruzen_requests AS request WHERE request.id = NEW.request_id AND request.owner_id = NEW.owner_id;
    RETURN NEW;
END $$;
CREATE TRIGGER sruzen_attach_legacy_message BEFORE INSERT ON chat_messages
    FOR EACH ROW WHEN (NEW.session_id IS NULL) EXECUTE FUNCTION sruzen_attach_legacy_message();

CREATE FUNCTION sruzen_mark_legacy_crisis() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE chat_messages SET is_crisis = true
    WHERE request_id = NEW.id AND owner_id = NEW.owner_id AND NOT is_crisis;
    RETURN NULL;
END $$;
CREATE TRIGGER sruzen_mark_legacy_crisis AFTER UPDATE OF kind ON sruzen_requests
    FOR EACH ROW WHEN (NEW.kind = 'crisis' AND OLD.kind <> NEW.kind) EXECUTE FUNCTION sruzen_mark_legacy_crisis();

CREATE TABLE user_memory (
    user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled boolean NOT NULL DEFAULT false,
    confirmed bytea,
    confirmed_key_id text,
    proposed bytea,
    proposed_key_id text,
    confirmed_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    source_session_ids bigint[] NOT NULL DEFAULT '{}',
    proposed_source_session_ids bigint[] NOT NULL DEFAULT '{}',
    revision bigint NOT NULL DEFAULT 0,
    last_message_id bigint NOT NULL DEFAULT 0,
    pending_message_id bigint NOT NULL DEFAULT 0,
    job_language text NOT NULL DEFAULT 'ru' CHECK (job_language IN ('ru', 'kk', 'en')),
    claimed_until timestamptz,
    retry_at timestamptz,
    CHECK ((confirmed IS NULL) = (confirmed_key_id IS NULL)),
    CHECK ((proposed IS NULL) = (proposed_key_id IS NULL))
);
CREATE INDEX user_memory_due_idx ON user_memory (retry_at, updated_at, user_id)
    WHERE enabled AND pending_message_id > 0;
CREATE INDEX user_memory_expiry_idx ON user_memory (confirmed_at) WHERE confirmed_at IS NOT NULL;

DO $$
BEGIN
    -- The role is shared by production and isolated schema tests on one DB.
    PERFORM pg_advisory_xact_lock(1397904718, 78);
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'srunal_zen_app') THEN
        CREATE ROLE srunal_zen_app LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'srunal_zen_app'
               AND (NOT rolcanlogin OR rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) OR
       EXISTS (SELECT FROM pg_auth_members WHERE member = 'srunal_zen_app'::regrole) THEN
        RAISE EXCEPTION 'srunal_zen_app is not a restricted role';
    END IF;
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO srunal_zen_app', current_schema());
END $$;

ALTER TABLE chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY chat_sessions_owner ON chat_sessions TO srunal_zen_app
    USING (user_id = nullif(current_setting('sruzen.user_id', true), '')::bigint);

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY chat_messages_owner ON chat_messages TO srunal_zen_app
    USING (owner_id = nullif(current_setting('sruzen.user_id', true), '')::bigint);

ALTER TABLE user_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_memory FORCE ROW LEVEL SECURITY;
CREATE POLICY user_memory_owner ON user_memory TO srunal_zen_app
    USING (user_id = nullif(current_setting('sruzen.user_id', true), '')::bigint);

ALTER TABLE sruzen_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY sruzen_requests_owner ON sruzen_requests TO srunal_zen_app
    USING (owner_id = nullif(current_setting('sruzen.user_id', true), '')::bigint);
ALTER TABLE sruzen_consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY sruzen_consents_owner ON sruzen_consents TO srunal_zen_app
    USING (user_id = nullif(current_setting('sruzen.user_id', true), '')::bigint);
ALTER TABLE sruzen_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY sruzen_reports_owner ON sruzen_reports TO srunal_zen_app
    USING (owner_id = nullif(current_setting('sruzen.user_id', true), '')::bigint)
    WITH CHECK (owner_id = nullif(current_setting('sruzen.user_id', true), '')::bigint AND (
        message_id IS NULL OR EXISTS (SELECT FROM chat_messages AS message WHERE message.id = message_id)
    ));
ALTER TABLE sruzen_report_excerpts ENABLE ROW LEVEL SECURITY;
CREATE POLICY sruzen_report_excerpts_owner ON sruzen_report_excerpts TO srunal_zen_app
    USING (EXISTS (SELECT FROM sruzen_reports AS report WHERE report.id = report_id))
    WITH CHECK (
        EXISTS (SELECT FROM sruzen_reports AS report WHERE report.id = report_id)
        AND EXISTS (SELECT FROM sruzen_requests AS request WHERE request.id = request_id)
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON chat_sessions, chat_messages, user_memory,
    sruzen_requests, sruzen_consents, sruzen_messages TO srunal_zen_app;
GRANT SELECT, INSERT ON sruzen_reports, sruzen_report_excerpts TO srunal_zen_app;
-- The report retry path locks a report row. Status changes stay with the admin path.
GRANT UPDATE (updated_at) ON sruzen_reports TO srunal_zen_app;

-- A removed source invalidates suggestions that have not been persisted yet.
CREATE FUNCTION sruzen_forget_chat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE user_memory SET
        confirmed = CASE WHEN OLD.id = ANY(source_session_ids) THEN NULL ELSE confirmed END,
        confirmed_key_id = CASE WHEN OLD.id = ANY(source_session_ids) THEN NULL ELSE confirmed_key_id END,
        confirmed_at = CASE WHEN OLD.id = ANY(source_session_ids) THEN NULL ELSE confirmed_at END,
        source_session_ids = CASE WHEN OLD.id = ANY(source_session_ids) THEN '{}' ELSE source_session_ids END,
        proposed = CASE WHEN OLD.id = ANY(proposed_source_session_ids) THEN NULL ELSE proposed END,
        proposed_key_id = CASE WHEN OLD.id = ANY(proposed_source_session_ids) THEN NULL ELSE proposed_key_id END,
        proposed_source_session_ids = CASE WHEN OLD.id = ANY(proposed_source_session_ids) THEN '{}' ELSE proposed_source_session_ids END,
        pending_message_id = 0, claimed_until = NULL, retry_at = NULL,
        revision = revision + 1, updated_at = now()
    WHERE user_id = OLD.user_id;
    RETURN OLD;
END $$;
CREATE TRIGGER sruzen_forget_chat BEFORE DELETE ON chat_sessions
    FOR EACH ROW EXECUTE FUNCTION sruzen_forget_chat();

-- Maintenance can cross owner boundaries without granting a content read to the API login.
CREATE FUNCTION sruzen_due_memory_users() RETURNS SETOF bigint
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT user_id FROM user_memory
    WHERE enabled AND pending_message_id > 0
      AND (claimed_until IS NULL OR claimed_until <= now())
      AND (retry_at IS NULL OR retry_at <= now())
    ORDER BY retry_at NULLS FIRST, updated_at, user_id
    LIMIT 8
$$;
CREATE FUNCTION sruzen_cleanup_chat() RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    DELETE FROM sruzen_requests WHERE expires_at <= now();
    DELETE FROM chat_messages WHERE expires_at <= now();
    DELETE FROM chat_sessions AS session
    WHERE session.updated_at <= now() - interval '90 days'
       OR (session.legacy AND NOT EXISTS (SELECT FROM sruzen_requests WHERE session_id = session.id));
    UPDATE user_memory SET
        confirmed = NULL, confirmed_key_id = NULL, confirmed_at = NULL, source_session_ids = '{}',
        proposed = NULL, proposed_key_id = NULL, proposed_source_session_ids = '{}',
        pending_message_id = 0, claimed_until = NULL, retry_at = NULL,
        revision = revision + 1, updated_at = now()
    WHERE confirmed_at <= now() - interval '90 days';
    DELETE FROM sruzen_report_excerpts WHERE expires_at <= now();
    DELETE FROM sruzen_reports WHERE expires_at <= now();
END $$;
DO $$
DECLARE
    schema_name name := current_schema();
BEGIN
    EXECUTE format('ALTER FUNCTION %I.sruzen_attach_legacy_request() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
    EXECUTE format('ALTER FUNCTION %I.sruzen_attach_legacy_message() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
    EXECUTE format('ALTER FUNCTION %I.sruzen_mark_legacy_crisis() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
    EXECUTE format('ALTER FUNCTION %I.sruzen_forget_chat() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
    EXECUTE format('ALTER FUNCTION %I.sruzen_due_memory_users() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
    EXECUTE format('ALTER FUNCTION %I.sruzen_cleanup_chat() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
END $$;
REVOKE ALL ON FUNCTION sruzen_attach_legacy_request(), sruzen_attach_legacy_message(), sruzen_mark_legacy_crisis() FROM PUBLIC;
REVOKE ALL ON FUNCTION sruzen_forget_chat() FROM PUBLIC;
REVOKE ALL ON FUNCTION sruzen_due_memory_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION sruzen_cleanup_chat() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sruzen_due_memory_users(), sruzen_cleanup_chat() TO srunal_zen_app;
