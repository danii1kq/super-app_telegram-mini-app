ALTER TABLE art_posts DROP CONSTRAINT art_posts_title_check;
ALTER TABLE art_posts ADD CONSTRAINT art_posts_title_check CHECK (char_length(title) <= 160);
ALTER TABLE art_contests
    ADD COLUMN kind text NOT NULL DEFAULT 'classic' CHECK (kind IN ('classic', 'palette', 'music', 'dtiys')),
    ADD COLUMN palette text[] NOT NULL DEFAULT '{}',
    ADD COLUMN track_url text NOT NULL DEFAULT '';
