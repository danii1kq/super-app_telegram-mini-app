-- One database can run migrations for several isolated schemas in parallel.
SELECT pg_advisory_xact_lock(hashtextextended('srunal:pg_trgm', 0));
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

DO $$
DECLARE trgm_schema name;
BEGIN
    SELECT n.nspname INTO STRICT trgm_schema
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';

    EXECUTE format('CREATE INDEX social_posts_public_body_trgm_idx ON social_posts USING gin (body_public %I.gin_trgm_ops)
        WHERE audience = ''public'' AND deleted_at IS NULL AND hidden_at IS NULL', trgm_schema);
    EXECUTE format('CREATE INDEX users_public_name_trgm_idx ON users USING gin (public_name %I.gin_trgm_ops)', trgm_schema);
END $$;
