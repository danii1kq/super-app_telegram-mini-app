ALTER TABLE pulse_statuses DROP CONSTRAINT IF EXISTS pulse_statuses_final_slot_status_fk;
DROP INDEX IF EXISTS pulse_time_slots_final_idx;
ALTER TABLE pulse_statuses DROP CONSTRAINT IF EXISTS pulse_statuses_final_slot_fk;
ALTER TABLE pulse_statuses DROP COLUMN IF EXISTS final_slot_id;
DROP TABLE IF EXISTS pulse_time_votes;
DROP TABLE IF EXISTS pulse_time_slots;
