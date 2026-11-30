#!/bin/sh
set -eu

deploy_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
envfile="$deploy_dir/.env"
if [ ! -f "$envfile" ]; then
    echo 'Create deploy/.env before provisioning the SruZen database role.' >&2
    exit 1
fi

chmod 600 "$envfile"
if grep -q '^SRUNAL_ZEN_DB_PASSWORD=' "$envfile"; then
    if ! grep -Eq '^SRUNAL_ZEN_DB_PASSWORD=[0-9a-f]{64}$' "$envfile"; then
        echo 'SRUNAL_ZEN_DB_PASSWORD must be a 64-character lowercase hexadecimal secret.' >&2
        exit 1
    fi
    exit 0
fi

secret=$(od -An -N32 -tx1 /dev/urandom | tr -d '[:space:]')
test "${#secret}" -eq 64
printf '\nSRUNAL_ZEN_DB_PASSWORD=%s\n' "$secret" >> "$envfile"
echo 'SruZen database password added to deploy/.env.'
