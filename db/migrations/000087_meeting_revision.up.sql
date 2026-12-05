ALTER TABLE pulse_meetings ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
ALTER TABLE pulse_meeting_members ADD COLUMN restore_to_calendar boolean NOT NULL DEFAULT false;
