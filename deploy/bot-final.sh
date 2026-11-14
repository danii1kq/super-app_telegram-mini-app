#!/bin/sh
# Final report on the bot wiring.
cd /opt/srunal-superapp/deploy || exit 1
TOKEN=$(sed -n 's/^SRUNAL_BOT_TOKEN=//p' .env)

echo "=== webhook ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getWebhookInfo" | head -c 500
echo

echo "=== menu button ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getChatMenuButton" | head -c 300
echo

echo "=== updates waiting ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getUpdates?limit=1" | head -c 300
echo

echo "=== does the API handle a plain message update? ==="
SECRET=$(sed -n 's/^SRUNAL_WEBHOOK_SECRET=//p' .env)
curl -s -m 15 -o /dev/null -w 'status=%{http_code} type=%{content_type}\n' \
  -X POST https://srunal-kz.duckdns.org/bot/webhook \
  -H 'Content-Type: application/json' \
  -H "X-Telegram-Bot-Api-Secret-Token: $SECRET" \
  --data-binary '{"update_id":9,"message":{"message_id":9,"date":1700000000,"chat":{"id":9,"type":"private"},"from":{"id":9,"is_bot":false,"first_name":"T"},"text":"/start"}}'
