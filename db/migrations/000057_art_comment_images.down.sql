DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM art_comment_media) THEN
        RAISE EXCEPTION 'Keep the comment image schema while rolling back the API';
    END IF;
END
$$;
ALTER TABLE art_comments DROP CONSTRAINT art_comments_body_check;
ALTER TABLE art_comments ADD CONSTRAINT art_comments_body_check CHECK (char_length(body) BETWEEN 1 AND 1000);
ALTER TABLE art_comments DROP COLUMN request_key;
DROP TABLE art_comment_media;
