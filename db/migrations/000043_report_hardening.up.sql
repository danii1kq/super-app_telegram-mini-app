ALTER TABLE social_reports
    ADD COLUMN category text NOT NULL DEFAULT 'other'
        CHECK (category IN ('spam','harassment','scam','violence','sexual','privacy','other')),
    ADD COLUMN reason_sealed bytea,
    ADD COLUMN reason_key_id text,
    ADD CONSTRAINT social_reports_cipher_pair CHECK ((reason_sealed IS NULL) = (reason_key_id IS NULL));

CREATE INDEX social_reports_reporter_time_idx ON social_reports (reporter_id, created_at DESC);
CREATE INDEX social_reports_state_id_idx ON social_reports (state, id DESC);
