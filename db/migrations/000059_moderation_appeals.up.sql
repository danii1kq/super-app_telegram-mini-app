CREATE TABLE moderation_appeals (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appellant_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action_id bigint UNIQUE REFERENCES social_moderation_actions(id) ON DELETE CASCADE,
    restriction_id bigint UNIQUE REFERENCES user_restrictions(id) ON DELETE CASCADE,
    body_sealed bytea NOT NULL,
    body_key_id text NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','rejected','superseded')),
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    reviewer_id bigint REFERENCES users(id) ON DELETE SET NULL,
    reply_sealed bytea,
    reply_key_id text,
    CHECK (num_nonnulls(action_id,restriction_id)=1),
    CHECK ((reply_sealed IS NULL)=(reply_key_id IS NULL))
);
CREATE INDEX moderation_appeals_owner_idx ON moderation_appeals (appellant_id,id DESC);
CREATE INDEX moderation_appeals_queue_idx ON moderation_appeals (state,id DESC);
CREATE INDEX social_moderation_target_idx ON social_moderation_actions (target_kind,target_id,action,id DESC);
CREATE INDEX user_restrictions_history_idx ON user_restrictions (user_id,created_at DESC,id DESC);
