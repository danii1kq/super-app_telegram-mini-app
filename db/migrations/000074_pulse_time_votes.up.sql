-- Optional time voting for SruPulse. Statuses without slots remain unchanged.
CREATE TABLE pulse_time_slots (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    status_id bigint NOT NULL REFERENCES pulse_statuses(id) ON DELETE CASCADE,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    position smallint NOT NULL CHECK (position BETWEEN 0 AND 2),
    UNIQUE (status_id, position),
    UNIQUE (status_id, starts_at),
    CHECK (ends_at > starts_at),
    CHECK (ends_at - starts_at BETWEEN interval '1 minute' AND interval '24 hours')
);

CREATE INDEX pulse_time_slots_status_idx ON pulse_time_slots (status_id, position);

CREATE TABLE pulse_time_votes (
    slot_id bigint NOT NULL REFERENCES pulse_time_slots(id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (slot_id, user_id)
);

CREATE INDEX pulse_time_votes_user_idx ON pulse_time_votes (user_id, slot_id);

-- Exactly one final slot may be selected for a status. The meeting itself is
-- still owned by pulse_meetings, whose primary key makes creation idempotent.
ALTER TABLE pulse_statuses ADD COLUMN final_slot_id bigint;
ALTER TABLE pulse_statuses
    ADD CONSTRAINT pulse_statuses_final_slot_fk
    FOREIGN KEY (final_slot_id) REFERENCES pulse_time_slots(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX pulse_time_slots_final_idx ON pulse_time_slots (id, status_id);
ALTER TABLE pulse_statuses
    ADD CONSTRAINT pulse_statuses_final_slot_status_fk
    FOREIGN KEY (final_slot_id, id) REFERENCES pulse_time_slots(id, status_id);
