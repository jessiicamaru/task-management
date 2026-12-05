#!/bin/sh
# Post-deploy smoke test against the real URLs (#45). Proves the NEW build is the one answering:
# /healthz must report the deployed commit, otherwise the old instance may still be serving while
# the new one crash-loops.
#
#   scripts/deploy/smoke-deployed.sh api <api-url> <git-sha>
#   scripts/deploy/smoke-deployed.sh web <web-url> <api-url>
#
# Environment (api): SMOKE_TEST_EMAIL, SMOKE_TEST_PASSWORD, a dedicated low-privilege account that
# exists in production. Never printed.
set -eu

MODE="${1:?usage: smoke-deployed.sh api|web <url> <sha|api-url>}"
URL="${2:?missing url}"
ARG="${3:?missing third argument}"
URL="${URL%/}"

fail() {
  printf '::error::%s\n' "$*" >&2
  exit 1
}

# The free plan cold-starts in 30-60 s; retry for up to 3 minutes before calling it a failure.
get() {
  i=0
  while [ "$i" -lt 18 ]; do
    if body=$(curl -fsS -m 30 "$1" 2> /dev/null); then
      printf '%s' "$body"
      return 0
    fi
    i=$((i + 1))
    sleep 10
  done
  return 1
}

if [ "$MODE" = api ]; then
  short=$(printf '%s' "$ARG" | cut -c1-7)

  echo "==> GET /healthz reports $short"
  health=$(get "$URL/healthz") || fail "/healthz did not answer within 3 minutes"
  echo "$health"
  version=$(printf '%s' "$health" | jq -r '.version')
  case "$version" in
    *"$short"*) ;;
    *) fail "/healthz reports '$version', not commit $short: the new build is not the one serving" ;;
  esac

  echo "==> GET /readyz: database ok"
  ready=$(get "$URL/readyz") || fail "/readyz did not answer 200 (database or migrations)"
  echo "$ready"
  [ "$(printf '%s' "$ready" | jq -r '.checks.database')" = ok ] || fail "database check is not ok"

  echo "==> POST /api/v1/auth/login with the smoke-test account"
  : "${SMOKE_TEST_EMAIL:?SMOKE_TEST_EMAIL is not set}"
  : "${SMOKE_TEST_PASSWORD:?SMOKE_TEST_PASSWORD is not set}"
  creds=$(jq -nc --arg e "$SMOKE_TEST_EMAIL" --arg p "$SMOKE_TEST_PASSWORD" '{email: $e, password: $p}')
  code=$(printf '%s' "$creds" | curl -sS -m 30 -o /dev/null -w '%{http_code}' -X POST     "$URL/api/v1/auth/login" -H 'Content-Type: application/json' --data-binary @-)
  [ "$code" = 200 ] || fail "login returned HTTP $code"
  echo "login: 200"
elif [ "$MODE" = web ]; then
  api="${ARG%/}"

  echo "==> GET / and a deep link (the SPA rewrite)"
  get "$URL/" > /dev/null || fail "$URL/ did not answer"
  page=$(get "$URL/projects/smoke-test") || fail "deep link returned an error: the /* rewrite is missing"
  printf '%s' "$page" | grep -q '<div id="root">' || fail "deep link did not serve index.html"

  echo "==> the bundle points at $api and the CSP allows it"
  # The URL sits in whichever chunk imports the API client (a lazily loaded one, today), so search
  # the entry script and every chunk it names.
  entry=$(printf '%s' "$page" | grep -o '/assets/index-[A-Za-z0-9_-]*\.js' | head -n1)
  [ -n "$entry" ] || fail "no /assets/index-*.js in index.html"
  chunks=$(curl -fsS -m 30 "$URL$entry" | grep -o '[A-Za-z0-9_-]*-[A-Za-z0-9_-]\{8\}\.js' | sort -u)
  found=""
  for f in "${entry#/assets/}" $chunks; do
    if curl -fsS -m 30 "$URL/assets/$f" 2> /dev/null | grep -qF "$api"; then
      found="$f"
      break
    fi
  done
  [ -n "$found" ] || fail "no bundle file contains $api: VITE_API_URL is wrong, rebuild needed"
  echo "API URL found in /assets/$found"
  csp=$(curl -fsSI -m 30 "$URL/" | tr -d '\r' | sed -n 's/^[Cc]ontent-[Ss]ecurity-[Pp]olicy: //p')
  printf '%s' "$csp" | grep -qF "$api" || fail "CSP connect-src does not allow $api"

  echo "==> CORS: the API allows this origin"
  allowed=$(curl -sS -m 60 -o /dev/null -D - -X OPTIONS "$api/api/v1/auth/login" \
    -H "Origin: $URL" -H 'Access-Control-Request-Method: POST' |
    tr -d '\r' | sed -n 's/^[Aa]ccess-[Cc]ontrol-[Aa]llow-[Oo]rigin: //p')
  [ "$allowed" = "$URL" ] || fail "API CORS_ORIGINS does not allow $URL (got '${allowed:-none}')"
  echo "ok"
else
  fail "mode must be api or web"
fi
