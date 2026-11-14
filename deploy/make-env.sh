#!/bin/sh
# Creates the deployment env for the SruNal super app.
# Keys are generated once here and never leave the server.
set -e

DIR=/opt/srunal-superapp/deploy
ENVFILE="$DIR/.env"

if [ -f "$ENVFILE" ]; then
  echo "env already exists, leaving it alone"
  exit 0
fi

genkey() {
  head -c 32 /dev/urandom | base64 | tr -d '\n'
}

cat > "$ENVFILE" <<EOF
# SruNal super app deployment.
# Generated $(date -u +%Y-%m-%dT%H:%M:%SZ). Keep this file private.
POSTGRES_PASSWORD=$(genkey | tr -d '/+=' | head -c 32)
SRUNAL_DOMAIN=srunal-kz.duckdns.org
SRUNAL_CONTENT_KEY=$(genkey)
SRUNAL_IDENTITY_KEY=$(genkey)
SRUNAL_DELIVERY_KEY=$(genkey)
SRUNAL_HMAC_INDEX_KEY=$(genkey)
SRUNAL_BOT_TOKEN=
SRUNAL_WEBHOOK_SECRET=
SRUNAL_BOT_ID=0
SRUNAL_MINIAPP_NAME=
SRUNAL_DEEPSEEK_API_KEY=
SRUNAL_WEATHER_API_KEY=
EOF

chmod 600 "$ENVFILE"
echo "written: $ENVFILE"
grep -c '=' "$ENVFILE"
