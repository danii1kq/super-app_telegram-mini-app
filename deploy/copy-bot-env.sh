#!/bin/sh
# Copies the bot credentials from the previous SruNal deployment into the new one.
#
# The old stack used TELEGRAM_* names; the super app uses SRUNAL_*. Values are
# read from the old file and written into the new one, never printed.
set -e

OLD=/opt/srunal/backend/.env
NEW=/opt/srunal-superapp/deploy/.env

if [ ! -f "$OLD" ]; then
  echo "old env missing: $OLD"
  exit 1
fi
if [ ! -f "$NEW" ]; then
  echo "new env missing: $NEW"
  exit 1
fi

read_old() {
  sed -n "s/^$1=//p" "$OLD" | head -1
}

TOKEN=$(read_old TELEGRAM_BOT_TOKEN)
USERNAME=$(read_old TELEGRAM_BOT_USERNAME)
SHORT=$(read_old TELEGRAM_MINIAPP_SHORT_NAME)

if [ -z "$TOKEN" ]; then
  echo "old token is empty, nothing to copy"
  exit 1
fi

# The bot id is the numeric part before the colon in a bot token.
BOT_ID=$(printf '%s' "$TOKEN" | cut -d: -f1)

# A webhook secret is required by the API; reuse the old one when present,
# otherwise generate a fresh random value.
SECRET=$(read_old TELEGRAM_WEBHOOK_SECRET)
if [ -z "$SECRET" ]; then
  SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '/+=\n' | head -c 40)
fi

set_key() {
  key=$1
  value=$2
  if grep -q "^${key}=" "$NEW"; then
    # Use a delimiter that cannot appear in a token or a name.
    sed -i "s|^${key}=.*|${key}=${value}|" "$NEW"
  else
    printf '%s=%s\n' "$key" "$value" >> "$NEW"
  fi
}

set_key SRUNAL_BOT_TOKEN "$TOKEN"
set_key SRUNAL_BOT_ID "$BOT_ID"
set_key SRUNAL_BOT_USERNAME "$USERNAME"
set_key SRUNAL_MINIAPP_NAME "$SHORT"
set_key SRUNAL_WEBHOOK_SECRET "$SECRET"

echo "copied: token length=${#TOKEN}, bot_id=$BOT_ID, username=${USERNAME:-<empty>}, short_name=${SHORT:-<empty>}"
