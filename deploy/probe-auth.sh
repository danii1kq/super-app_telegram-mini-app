#!/bin/sh
# Probes the Telegram login path and the bot webhook, without printing secrets.
BASE=https://srunal-kz.duckdns.org

echo "=== auth/telegram with a bad signature (must be rejected) ==="
curl -s -m 15 -X POST "$BASE/api/v1/auth/telegram" \
  -H 'Content-Type: application/json' \
  --data-binary '{"init_data":"user=%7B%22id%22%3A1%7D&auth_date=1700000000&hash=deadbeef"}' \
  -w '\nHTTP %{http_code}\n' | head -c 400
echo

echo "=== bot webhook route (no secret, must be 401) ==="
curl -s -m 15 -X POST "$BASE/bot/webhook" \
  -H 'Content-Type: application/json' \
  --data-binary '{"update_id":1}' \
  -w '\nHTTP %{http_code}\n' | head -c 300
echo

echo "=== api log, last lines ==="
docker logs deploy-api-1 2>&1 | tail -6
