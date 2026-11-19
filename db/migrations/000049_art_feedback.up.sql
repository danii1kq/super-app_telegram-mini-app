ALTER TABLE art_posts ADD COLUMN feedback_question text NOT NULL DEFAULT '' CHECK (char_length(feedback_question) <= 240);
