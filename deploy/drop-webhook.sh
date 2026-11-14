#!/bin/sh
# Removes the webhook: the API has no message handler, so a webhook only makes
# Telegram drop updates silently. Long polling can be added later.
cd /opt/srunal-superapp/deploy || exit 1
TOKEN=$(sed -n 's/^SRUNAL_BOT_TOKEN=//p' .env)

echo "=== deleteWebhook ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/deleteWebhook" | head -c 200
echo

echo "=== getWebhookInfo after ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getWebhookInfo" | head -c 300
echo
