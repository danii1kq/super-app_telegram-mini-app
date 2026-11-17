-- The API encrypts existing reasons. Decrypt them with the content key before
-- removing these columns; silently dropping the ciphertext would lose reports.
DO $$ BEGIN RAISE EXCEPTION 'Decrypt report reasons before rolling back 000043'; END $$;
