CREATE TABLE post_reminders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source text NOT NULL CHECK (source IN ('feed', 'art')),
    post_id bigint NOT NULL CHECK (post_id > 0),
    due_at timestamptz NOT NULL,
    bot boolean NOT NULL DEFAULT false,
    version bigint NOT NULL DEFAULT 1,
    UNIQUE (user_id, source, post_id)
);

CREATE INDEX post_reminders_user_due_idx ON post_reminders (user_id, due_at, id);
