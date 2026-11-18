CREATE INDEX art_saves_post_idx ON art_saves (post_id);
CREATE INDEX art_entries_post_idx ON art_entries (post_id);
CREATE INDEX art_votes_entry_idx ON art_votes (contest_id, post_id);
