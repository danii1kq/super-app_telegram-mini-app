CREATE TABLE social_post_polls (
    post_id bigint PRIMARY KEY REFERENCES social_posts(id) ON DELETE CASCADE,
    question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 300),
    options text[] NOT NULL CHECK (cardinality(options) BETWEEN 2 AND 5),
    multiple boolean NOT NULL,
    voter_visibility text NOT NULL CHECK (voter_visibility IN ('anonymous', 'author', 'readers')),
    results_after_close boolean NOT NULL,
    closes_at timestamptz,
    CHECK (NOT results_after_close OR closes_at IS NOT NULL)
);

CREATE TABLE social_poll_ballots (
    post_id bigint NOT NULL REFERENCES social_post_polls(post_id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    choices smallint[] NOT NULL CHECK (cardinality(choices) BETWEEN 1 AND 5),
    version integer NOT NULL CHECK (version > 0),
    PRIMARY KEY (post_id, user_id)
);
CREATE INDEX social_poll_ballots_user_idx ON social_poll_ballots (user_id);
