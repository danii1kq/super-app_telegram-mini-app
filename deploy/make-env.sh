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
SRUNAL_ZEN_DB_PASSWORD=$(od -An -N32 -tx1 /dev/urandom | tr -d '[:space:]')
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
SRUNAL_DAY_DEEPSEEK_API_KEY=
SRUNAL_DEEPSEEK_MODEL=deepseek-flash
SRUNAL_DOCGEN_API_KEY=
SRUNAL_DOCGEN_DATABASE_PASSWORD=$(genkey | tr -d '/+=' | head -c 32)
SRUNAL_DOCGEN_TOKEN_PEPPER=$(genkey | tr -d '/+=' | head -c 32)
SRUNAL_DOCGEN_ADMIN_CHAT_IDS=
SRUNAL_WEATHER_API_KEY=
SRUNAL_ZEN_GENERATION_ENABLED=false
SRUNAL_ZEN_PROVIDER_APPROVED=false
SRUNAL_ZEN_BEAM_APPROVED=false
SRUNAL_ZEN_ADMIN_PREVIEW=false
SRUNAL_ZEN_DEEPSEEK_CHECK_APPROVED=false
SRUNAL_ZEN_TEST_ADAPTER=false
OPENCODE_API_KEY=
OPENCODE_BASE_URL=https://opencode.ai/inference/go/openai/v1
OPENCODE_MODEL=deepseek-v4.1-flash
EOF

chmod 600 "$ENVFILE"
echo "written: $ENVFILE"
grep -c '=' "$ENVFILE"
