-- A single counter keeps the external check budget shared across API replicas.
CREATE TABLE sruzen_deepseek_checks (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    day_utc date NOT NULL,
    calls integer NOT NULL CHECK (calls BETWEEN 1 AND 20)
);

GRANT SELECT, INSERT, UPDATE ON sruzen_deepseek_checks TO srunal_zen_app;
