DROP FUNCTION sruzen_has_access();

CREATE OR REPLACE FUNCTION sruzen_due_memory_users() RETURNS SETOF bigint
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT user_id FROM user_memory
    WHERE enabled AND pending_message_id > 0
      AND (claimed_until IS NULL OR claimed_until <= now())
      AND (retry_at IS NULL OR retry_at <= now())
    ORDER BY retry_at NULLS FIRST, updated_at, user_id
    LIMIT 8
$$;

DO $$
DECLARE
    schema_name name := current_schema();
BEGIN
    EXECUTE format('ALTER FUNCTION %I.sruzen_due_memory_users() SET search_path = pg_catalog, %I, pg_temp', schema_name, schema_name);
END $$;

-- Preserve the grant audit already recorded by the newer application.
ALTER TABLE social_moderation_actions
    DROP CONSTRAINT social_moderation_actions_action_check,
    ADD CONSTRAINT social_moderation_actions_action_check CHECK (
        action IN ('hide', 'restore', 'warn', 'ban')
    ) NOT VALID;

ALTER TABLE users DROP COLUMN sruzen_access;
