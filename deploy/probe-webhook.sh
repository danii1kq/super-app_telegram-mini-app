#!/bin/sh
# Sends a synthetic /start update to the webhook and reports the answer.
cd /opt/srunal-superapp/deploy || exit 1

SECRET=$(sed -n 's/^SRUNAL_WEBHOOK_SECRET=//p' .env)

echo "=== POST /bot/webhook with a /start message ==="
curl -s -m 20 -X POST https://srunal-kz.duckdns.org/bot/webhook \
  -H 'Content-Type: application/json' \
  -H "X-Telegram-Bot-Api-Secret-Token: $SECRET" \
  --data-binary '{"update_id":1,"message":{"message_id":1,"date":1700000000,"chat":{"id":1,"type":"private"},"from":{"id":1,"is_bot":false,"first_name":"T"},"text":"/start"}}' \
  -w '\nHTTP %{http_code}\n' | head -c 400
echo

echo "=== same without the secret (must be 401) ==="
curl -s -m 20 -X POST https://srunal-kz.duckdns.org/bot/webhook \
  -H 'Content-Type: application/json' \
  --data-binary '{"update_id":2}' \
  -w '\nHTTP %{http_code}\n' | head -c 200
echo

echo "=== api log ==="
docker logs deploy-api-1 2>&1 | tail -8
