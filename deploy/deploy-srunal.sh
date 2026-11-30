#!/bin/sh
# Deploys SruNal only.
#
# Docgen is a separate service with its own image, its own database and a slow
# build (pandoc, python, a global npm install). A SruNal change must not pay for
# that, so this script never touches the docgen service: no build, no recreate.
# Deploy Docgen separately, and only when its own code changed.
set -e
cd /opt/srunal-superapp/deploy

echo "=== pull ==="
cd /opt/srunal-superapp
git fetch origin main
git reset --hard origin/main
git log --oneline -1
cd deploy
sh ./prepare-zen-env.sh

echo "=== build api (SruNal only) ==="
docker compose build api

echo "=== migrations ==="
docker compose build migrate
docker compose run --rm migrate

echo "=== restart api and worker ==="
# --no-deps keeps docgen out of the loop entirely.
docker compose up -d --force-recreate --no-deps api
docker compose up -d --force-recreate --no-deps worker

echo "=== state ==="
docker ps --filter name=deploy- --format '{{.Names}} | {{.Status}}'

echo "=== health ==="
curl -s -m 10 http://127.0.0.1:8080/api/health
echo
