#!/bin/sh
# Checks that the API answers on its own routes and that the SPA does not
# swallow them. Prints status codes only.
BASE=https://srunal-kz.duckdns.org

probe() {
  label=$1
  path=$2
  method=${3:-GET}
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 15 -X "$method" "$BASE$path")
  type=$(curl -s -o /dev/null -w '%{content_type}' -m 15 -X "$method" "$BASE$path")
  echo "$label: $method $path -> $code ($type)"
}

probe "health" "/api/health"
probe "auth telegram" "/api/v1/auth/telegram" POST
probe "feed (no token)" "/api/v1/feed"
probe "unknown api" "/api/v1/nope"
probe "spa root" "/"
probe "spa deep route" "/apps/split"
probe "bot webhook" "/bot/webhook" POST
