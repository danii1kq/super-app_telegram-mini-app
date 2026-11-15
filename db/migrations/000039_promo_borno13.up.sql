-- BORNO13 opens the lunar theme for three people. The hash is sha256 of the
-- uppercased code, the same function the handler uses, so the plain code never
-- lives in the database.
INSERT INTO farm_theme_codes(code_hash,theme,max_uses) VALUES
  ('dcee407ceddde00579d3384be6506673a98dfb8ea508455914d1a4030661fdbe','lunar',3)
ON CONFLICT (code_hash) DO UPDATE SET theme=EXCLUDED.theme, max_uses=EXCLUDED.max_uses;
