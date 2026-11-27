CREATE TABLE pulse_meetings (
    status_id bigint PRIMARY KEY REFERENCES pulse_statuses(id) ON DELETE CASCADE,
    title_sealed bytea NOT NULL,
    key_id text NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    cancelled_at timestamptz,
    CHECK (ends_at - starts_at BETWEEN interval '1 minute' AND interval '24 hours')
);

CREATE INDEX pulse_meetings_start_idx ON pulse_meetings (starts_at, status_id)
    WHERE cancelled_at IS NULL;

CREATE TABLE pulse_meeting_members (
    meeting_id bigint NOT NULL REFERENCES pulse_meetings(status_id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attendance text NOT NULL DEFAULT 'invited' CHECK (attendance IN ('invited', 'going', 'declined')),
    in_calendar boolean NOT NULL DEFAULT false,
    PRIMARY KEY (meeting_id, user_id),
    CHECK (NOT in_calendar OR attendance = 'going')
);

CREATE INDEX pulse_meeting_members_user_idx ON pulse_meeting_members (user_id, meeting_id);
