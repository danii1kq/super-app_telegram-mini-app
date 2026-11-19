ALTER TABLE art_contests DROP COLUMN kind, DROP COLUMN palette, DROP COLUMN track_url;
UPDATE art_posts SET title = 'Без названия' WHERE title = '';
ALTER TABLE art_posts DROP CONSTRAINT art_posts_title_check;
ALTER TABLE art_posts ADD CONSTRAINT art_posts_title_check CHECK (char_length(title) BETWEEN 1 AND 160);
