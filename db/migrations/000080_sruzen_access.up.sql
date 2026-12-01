ALTER TABLE users ADD COLUMN sruzen_access boolean NOT NULL DEFAULT false;

ALTER TABLE social_moderation_actions
    DROP CONSTRAINT social_moderation_actions_action_check,
    ADD CONSTRAINT social_moderation_actions_action_check CHECK (
        action IN ('hide', 'restore', 'warn', 'ban', 'sruzen_access_granted', 'sruzen_access_revoked')
    );

-- The chat connection may read only the current actor's effective access.
CREATE FUNCTION sruzen_has_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (
        SELECT FROM users
        WHERE id = nullif(current_setting('sruzen.user_id', true), '')::bigint
          AND status = 'active'
          AND (role = 'admin' OR sruzen_access)
    )
$$;

CREATE OR REPLACE FUNCTION sruzen_due_memory_users() RETURNS SETOF bigint
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT memory.user_id
    FROM user_memory AS memory
    JOIN users AS account ON account.id = memory.user_id
    WHERE memory.enabled AND memory.pending_message_id > 0
      AND (memory.claimed_until IS NULL OR memory.claimed_until <= now())
      AND (memory.retry_at IS NULL OR memory.retry_at <= now())
      AND account.status = 'active' AND (account.role = 'admin' OR account.sruzen_access)
    ORDER BY memory.retry_at NULLS FIRST, memory.updated_at, memory.user_id
    LIMIT 8
$$;

DO $$
DECLARE
    schema_name name := current_schema();
BEGIN
    EXECUTE format('ALTER FUNCTION %I.sruzen_has_access() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
    EXECUTE format('ALTER FUNCTION %I.sruzen_due_memory_users() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
END $$;
REVOKE ALL ON FUNCTION sruzen_has_access() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sruzen_has_access() TO srunal_zen_app;
