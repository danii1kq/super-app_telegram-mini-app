CREATE TABLE day_event_series (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    details_sealed bytea NOT NULL,
    key_id text NOT NULL,
    timezone text NOT NULL,
    weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    start_minutes smallint NOT NULL CHECK (start_minutes BETWEEN 0 AND 1439),
    end_minutes smallint NOT NULL CHECK (end_minutes BETWEEN 0 AND 1440),
    end_day_offset smallint NOT NULL DEFAULT 0 CHECK (end_day_offset BETWEEN 0 AND 30),
    first_date date NOT NULL,
    last_date date NOT NULL CHECK (last_date >= first_date),
    all_day boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
CREATE INDEX day_event_series_owner_dates ON day_event_series(user_id, first_date, last_date);

CREATE TABLE day_event_exceptions (
    series_id bigint NOT NULL REFERENCES day_event_series(id) ON DELETE CASCADE,
    occurrence_date date NOT NULL,
    event_id bigint REFERENCES day_events(id) ON DELETE CASCADE,
    cancelled boolean NOT NULL DEFAULT false,
    CHECK (cancelled OR event_id IS NOT NULL),
    PRIMARY KEY (series_id, occurrence_date)
);
CREATE INDEX day_event_exceptions_event ON day_event_exceptions(event_id) WHERE event_id IS NOT NULL;

CREATE TABLE day_timetable_imports (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id text NOT NULL,
    request_hash text NOT NULL,
    series_ids bigint[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, client_id)
);
