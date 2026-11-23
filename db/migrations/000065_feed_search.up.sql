CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX social_posts_public_body_trgm_idx ON social_posts USING gin (body_public gin_trgm_ops)
    WHERE audience = 'public' AND deleted_at IS NULL AND hidden_at IS NULL;
CREATE INDEX users_public_name_trgm_idx ON users USING gin (public_name gin_trgm_ops);
