-- The feed counts views and reactions per post on every page, and the "liked by
-- me" check reads reactions by user. Without these the counters scan the whole
-- table for each card.
CREATE INDEX IF NOT EXISTS social_post_views_post_idx ON social_post_views (post_id);
CREATE INDEX IF NOT EXISTS social_reactions_user_post_idx ON social_reactions (user_id, post_id);
