-- SruWork: a board of tasks and offers.
--
-- Owner: backend/internal/apps/work.
--
-- Money is stored as integer minor units (tiyn), never as a float, and the
-- budget is optional: "по договорённости" is a real choice, not a zero.
--
-- The task body and the offer message are sealed: a task may name a person, a
-- university or a deadline, and the board is readable by every signed-in user
-- only through the server, which checks the audience on each read.

CREATE TABLE work_tasks (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id       bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           text        NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
    category        text        NOT NULL
                    CHECK (category IN ('drawing', 'scheme', 'modeling', 'calc', 'docs', 'slides', 'other')),
    body_sealed     bytea       NOT NULL,
    key_id          text        NOT NULL,
    deadline        date,
    -- Null means "по договорённости".
    budget_minor    bigint      CHECK (budget_minor IS NULL OR budget_minor >= 0),
    state           text        NOT NULL DEFAULT 'open'
                    CHECK (state IN ('open', 'assigned', 'submitted', 'completed', 'cancelled')),
    assignee_id     bigint      REFERENCES users(id) ON DELETE SET NULL,
    version         integer     NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    -- An assigned task always names its doer, and an open one never does.
    CHECK ((state = 'open' AND assignee_id IS NULL)
        OR (state IN ('assigned', 'submitted', 'completed') AND assignee_id IS NOT NULL)
        OR state = 'cancelled')
);

CREATE INDEX work_tasks_open_idx ON work_tasks (category, id DESC)
    WHERE state = 'open' AND deleted_at IS NULL;
CREATE INDEX work_tasks_author_idx ON work_tasks (author_id, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX work_tasks_assignee_idx ON work_tasks (assignee_id, id DESC)
    WHERE assignee_id IS NOT NULL AND deleted_at IS NULL;

-- One live offer per person per task. Withdrawing keeps the row for history but
-- frees the slot, so the same person can offer again.
CREATE TABLE work_offers (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES work_tasks(id) ON DELETE CASCADE,
    author_id   bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    price_minor bigint      CHECK (price_minor IS NULL OR price_minor >= 0),
    days        integer     CHECK (days IS NULL OR days BETWEEN 1 AND 365),
    message_sealed bytea    NOT NULL,
    key_id      text        NOT NULL,
    state       text        NOT NULL DEFAULT 'active'
                CHECK (state IN ('active', 'withdrawn', 'declined', 'chosen')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX work_offers_live_idx ON work_offers (task_id, author_id) WHERE state = 'active';
CREATE INDEX work_offers_task_idx ON work_offers (task_id, id);

-- Attachments: the task brief and the delivered result share one table, told
-- apart by kind. Bytes live in the row, sealed, because a file is small and a
-- separate object store would be a second thing to secure.
CREATE TABLE work_files (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES work_tasks(id) ON DELETE CASCADE,
    uploader_id bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text        NOT NULL CHECK (kind IN ('brief', 'result')),
    name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
    mime        text        NOT NULL,
    size_bytes  bigint      NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
    content_sealed bytea    NOT NULL,
    key_id      text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX work_files_task_idx ON work_files (task_id, kind, id);

-- Structured history: who moved the task and why. No chat, no free text.
CREATE TABLE work_events (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES work_tasks(id) ON DELETE CASCADE,
    actor_id    bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        text        NOT NULL
                CHECK (kind IN ('created', 'offered', 'assigned', 'submitted', 'rework', 'completed', 'cancelled', 'withdrawn')),
    note        text        CHECK (note IS NULL OR char_length(note) <= 500),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX work_events_task_idx ON work_events (task_id, id);

-- One review per finished task, written by each side.
CREATE TABLE work_reviews (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES work_tasks(id) ON DELETE CASCADE,
    author_id   bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id   bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating      integer     NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body        text        CHECK (body IS NULL OR char_length(body) <= 1000),
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (task_id, author_id),
    CHECK (author_id <> target_id)
);

CREATE INDEX work_reviews_target_idx ON work_reviews (target_id, id DESC);
