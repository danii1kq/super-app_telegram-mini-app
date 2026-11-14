#!/bin/sh
# Sets the bot webhook and reports what Telegram says about it.
set -e
cd /opt/srunal-superapp/deploy

TOKEN=$(sed -n 's/^SRUNAL_BOT_TOKEN=//p' .env)
SECRET=$(sed -n 's/^SRUNAL_WEBHOOK_SECRET=//p' .env)
URL=https://srunal-kz.duckdns.org/bot/webhook

echo "=== setWebhook ==="
curl -s -m 20 "https://api.telegram.org/bot$TOKEN/setWebhook" \
  --data-urlencode "url=$URL" \
  --data-urlencode "secret_token=$SECRET" \
  --data-urlencode 'allowed_updates=["message","callback_query"]' | head -c 300
echo

echo "=== getWebhookInfo ==="
curl -s -m 20 "https://api.telegram.org/bot$TOKEN/getWebhookInfo" | head -c 600
echo
