-- SruWork gets two kinds of listing.
--
-- Owner: backend/internal/apps/work.
--
-- help: the author needs something done and waits for offers.
-- offer: the author can do something and publishes their own service.
--
-- Existing rows are requests, so they default to help.

ALTER TABLE work_tasks
    ADD COLUMN kind text NOT NULL DEFAULT 'help'
    CHECK (kind IN ('help', 'offer'));

CREATE INDEX work_tasks_kind_idx ON work_tasks (kind, id DESC)
    WHERE state = 'open' AND deleted_at IS NULL;