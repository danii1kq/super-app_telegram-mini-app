#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --set=password="$DOCGEN_DATABASE_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE docgen LOGIN PASSWORD %L', :'password')
WHERE NOT EXISTS(SELECT FROM pg_roles WHERE rolname='docgen') \gexec
SELECT 'CREATE DATABASE docgen OWNER docgen'
WHERE NOT EXISTS(SELECT FROM pg_database WHERE datname='docgen') \gexec
SQL
