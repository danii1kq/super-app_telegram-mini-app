#!/bin/sh
# Reports how the bot is wired to the Mini App.
cd /opt/srunal-superapp/deploy || exit 1

TOKEN=$(sed -n 's/^SRUNAL_BOT_TOKEN=//p' .env)

echo "=== getChatMenuButton ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getChatMenuButton" | head -c 500
echo

echo "=== getMyCommands ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getMyCommands" | head -c 400
echo

echo "=== getMyShortDescription ==="
curl -s -m 15 "https://api.telegram.org/bot$TOKEN/getMyShortDescription" | head -c 300
echo
