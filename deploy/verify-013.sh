#!/bin/sh
# Verifies the 0.1.3 deployment: schema, new tables and the new API routes.
set -e
echo "=== schema versions ==="
docker exec deploy-db-1 psql -U srunal -d srunal -tAc \
  'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 4'

echo
echo "=== new tables ==="
docker exec deploy-db-1 psql -U srunal -d srunal -tAc \
  "SELECT tablename FROM pg_tables WHERE tablename IN ('social_friends','social_friend_requests','work_tasks','work_offers','work_files','user_avatars','social_attachments') ORDER BY tablename"

echo
echo "=== new routes (401 means the route exists and wants a session) ==="
for path in /api/v1/friends /api/v1/friend-requests /api/v1/work/tasks /api/v1/work/mine; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://srunal-kz.duckdns.org$path")
  printf '%s -> %s\n' "$path" "$code"
done

echo
echo "=== bundle in the image ==="
docker exec deploy-api-1 sh -c 'ls /app/web/assets | grep "^index-.*\.js$"'

echo
echo "=== api log ==="
docker logs deploy-api-1 2>&1 | tail -4
