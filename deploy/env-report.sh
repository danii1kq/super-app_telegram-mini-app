#!/bin/sh
# Shows which bot-related variables are filled, without printing values.
cd /opt/srunal-superapp/deploy || exit 1

for key in SRUNAL_BOT_TOKEN SRUNAL_WEBHOOK_SECRET SRUNAL_BOT_ID SRUNAL_MINIAPP_NAME SRUNAL_BOT_USERNAME; do
  value=$(sed -n "s/^${key}=//p" .env)
  echo "$key: length=${#value}"
done

echo "--- lines in .env: $(wc -l < .env)"
