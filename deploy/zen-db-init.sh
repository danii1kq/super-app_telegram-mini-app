#!/bin/sh
set -eu

test "${#SRUNAL_ZEN_DB_PASSWORD}" -eq 64
case "$SRUNAL_ZEN_DB_PASSWORD" in
    *[!0-9a-f]*) exit 1 ;;
esac

psql -X -q --no-password --set=ON_ERROR_STOP=1 <<'SQL'
BEGIN;
DO $$
BEGIN
    PERFORM pg_advisory_xact_lock(1397904718, 78);
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'srunal_zen_app') THEN
        CREATE ROLE srunal_zen_app LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'srunal_zen_app'
               AND (NOT rolcanlogin OR rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) OR
       EXISTS (SELECT FROM pg_auth_members WHERE member = 'srunal_zen_app'::regrole) THEN
        RAISE EXCEPTION 'srunal_zen_app is not a restricted login';
    END IF;
END $$;
COMMIT;
SQL

# psql's password command hashes locally and reads from stdin without echo.
printf '%s\n%s\n' "$SRUNAL_ZEN_DB_PASSWORD" "$SRUNAL_ZEN_DB_PASSWORD" |
    PGOPTIONS='-c password_encryption=scram-sha-256' psql -X -q --no-password --set=ON_ERROR_STOP=1 -c '\password srunal_zen_app'
