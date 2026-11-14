#!/bin/sh
# Reports what the Telegram bot can do right now, without printing the token.
set -e
cd /opt/srunal-superapp/deploy

TOKEN=$(sed -n 's/^SRUNAL_BOT_TOKEN=//p' .env)

if [ -z "$TOKEN" ]; then
  echo "BOT_TOKEN: empty"
  exit 0
fi

echo "BOT_TOKEN: set (${#TOKEN} chars)"

echo "=== getMe ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getMe" | head -c 500
echo

echo "=== getWebhookInfo ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getWebhookInfo" | head -c 700
echo

echo "=== getUpdates (last) ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getUpdates?limit=1" | head -c 400
echo
