-- Friendship: requests between two accounts and the accepted pairs.
--
-- Owner: backend/internal/core/social.
--
-- One row per unordered pair. user_low < user_high is enforced, so two
-- simultaneous requests cannot create two independent friendships: the pair is
-- unique, and the second insert conflicts instead of adding a row.

CREATE TABLE social_friend_requests (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_low    bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_high   bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- Who sent the current request. A counter request does not mean consent.
    requester_id bigint     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    state       text        NOT NULL DEFAULT 'pending'
                CHECK (state IN ('pending', 'accepted', 'declined', 'cancelled')),
    -- Bumped on every state change, so a button from an older message cannot
    -- act on a newer request.
    version     integer     NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_low, user_high),
    CHECK (user_low < user_high),
    CHECK (requester_id = user_low OR requester_id = user_high)
);

CREATE INDEX social_friend_requests_low_idx ON social_friend_requests (user_low, state);
CREATE INDEX social_friend_requests_high_idx ON social_friend_requests (user_high, state);

-- Accepted friendships. Same unordered pair rule, so a pair exists once.
CREATE TABLE social_friends (
    user_low    bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_high   bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_low, user_high),
    CHECK (user_low < user_high)
);

CREATE INDEX social_friends_high_idx ON social_friends (user_high);

-- Mutual follows were already shown as friends in the old interface, so they
-- become accepted friendships. One-way follows stay follows: consent was never
-- given, and turning them into friendships would invent it.
INSERT INTO social_friends (user_low, user_high)
SELECT least(a.follower_id, a.author_id), greatest(a.follower_id, a.author_id)
  FROM social_follows a
  JOIN social_follows b ON b.follower_id = a.author_id AND b.author_id = a.follower_id
 WHERE a.follower_id < a.author_id
ON CONFLICT DO NOTHING;
