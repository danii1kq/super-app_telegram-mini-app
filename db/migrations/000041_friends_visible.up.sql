-- Friends visibility: a person may show or hide who their friends are.
--
-- The count is always visible; this switch only controls whether the list of
-- friends can be opened. Default true keeps the current behaviour for everyone.

ALTER TABLE user_settings
    ADD COLUMN friends_visible boolean NOT NULL DEFAULT true;
