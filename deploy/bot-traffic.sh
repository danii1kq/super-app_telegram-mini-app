#!/bin/sh
# Reports whether real people have written to the bot, and whether the bot
# answered. Prints chat ids only, never message text.
cd /opt/srunal-superapp/deploy || exit 1
TOKEN=$(sed -n 's/^SRUNAL_BOT_TOKEN=//p' .env)

echo "=== recent updates (ids only) ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getUpdates?limit=5" \
  | tr ',' '\n' | grep -E 'update_id|"id"|"type"|first_name' | head -20
echo

echo "=== api log, bot lines ==="
docker logs deploy-api-1 2>&1 | grep -i 'bot:' | tail -5
