SET LOCAL lock_timeout = '5s';

DO $$
DECLARE trgm_schema name;
BEGIN
    SELECT n.nspname INTO STRICT trgm_schema
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';

    EXECUTE format('CREATE INDEX social_comments_public_body_trgm_idx ON social_comments USING gin (body_public %I.gin_trgm_ops)
        WHERE body_public IS NOT NULL AND deleted_at IS NULL AND hidden_at IS NULL', trgm_schema);
END $$;
