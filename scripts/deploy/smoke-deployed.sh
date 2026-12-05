#!/bin/sh
# Post-deploy smoke test against the real URLs (#45). Proves the NEW build is the one answering:
# /healthz must report the deployed commit, otherwise the old instance may still be serving while
# the new one crash-loops.
#
#   scripts/deploy/smoke-deployed.sh api <api-url> <git-sha>
#   scripts/deploy/smoke-deployed.sh web <web-url> <api-url>
#
# Environment (api): SMOKE_TEST_EMAIL, SMOKE_TEST_PASSWORD, a dedicated low-privilege account that
# exists in production. Never printed, and neither is the refresh token login sets.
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

  echo "==> req.ip is the caller, not a proxy (TRUST_PROXY, #47)"
  ip=$(get "$URL/api/v1/_probe/client-address" | jq -r '.ip // empty') || fail "the client-address probe did not answer"
  case "$ip" in
    '' | 10.* | 127.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | ::1 | ::ffff:* | f[cd]*)
      fail "the API sees '${ip:-nothing}' as the caller: a proxy hop, so every client shares one rate-limit bucket" ;;
  esac
  echo "caller seen as a public address"

  echo "==> POST /api/v1/auth/login with the smoke-test account"
  : "${SMOKE_TEST_EMAIL:?SMOKE_TEST_EMAIL is not set}"
  : "${SMOKE_TEST_PASSWORD:?SMOKE_TEST_PASSWORD is not set}"
  creds=$(jq -nc --arg e "$SMOKE_TEST_EMAIL" --arg p "$SMOKE_TEST_PASSWORD" '{email: $e, password: $p}')
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  code=$(printf '%s' "$creds" | curl -sS -m 30 -o "$tmp/body" -D "$tmp/headers" -w '%{http_code}' \
    -X POST "$URL/api/v1/auth/login" -H 'Content-Type: application/json' --data-binary @-)
  [ "$code" = 200 ] || fail "login returned HTTP $code"
  echo "login: 200"

  echo "==> the refresh token is an HttpOnly cookie only (#152)"
  jq -e 'has("refreshToken") | not' "$tmp/body" > /dev/null || fail "the login body carries refreshToken"
  cookie=$(tr -d '\r' < "$tmp/headers" | grep -i '^set-cookie: tm_refresh=' | head -n1 || true)
  [ -n "$cookie" ] || fail "login set no tm_refresh cookie"
  for attr in HttpOnly Secure SameSite=Strict Path=/api/v1/auth; do
    printf '%s' "$cookie" | grep -qi "; $attr" || fail "the refresh cookie lacks $attr"
  done
  echo "Set-Cookie: tm_refresh=...; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth"
elif [ "$MODE" = web ]; then
  api="${ARG%/}"

  echo "==> GET / and a deep link (the SPA rewrite)"
  get "$URL/" > /dev/null || fail "$URL/ did not answer"
  page=$(get "$URL/projects/smoke-test") || fail "deep link returned an error: the /* rewrite is missing"
  printf '%s' "$page" | grep -q '<div id="root">' || fail "deep link did not serve index.html"

  # Since #152 the UI calls the API on its own origin: the static site proxies /api/* to the API,
  # so the refresh cookie is first-party. VITE_API_URL is therefore the site's own URL.
  echo "==> the bundle calls the API through this site, and the CSP allows only 'self'"
  # The URL sits in whichever chunk imports the API client (a lazily loaded one, today), so search
  # the entry script and every chunk it names.
  entry=$(printf '%s' "$page" | grep -o '/assets/index-[A-Za-z0-9_-]*\.js' | head -n1)
  [ -n "$entry" ] || fail "no /assets/index-*.js in index.html"
  chunks=$(curl -fsS -m 30 "$URL$entry" | grep -o '[A-Za-z0-9_-]*-[A-Za-z0-9_-]\{8\}\.js' | sort -u)
  found=""
  for f in "${entry#/assets/}" $chunks; do
    if curl -fsS -m 30 "$URL/assets/$f" 2> /dev/null | grep -qF "$URL"; then
      found="$f"
      break
    fi
  done
  [ -n "$found" ] || fail "no bundle file contains $URL: VITE_API_URL is wrong, rebuild needed"
  echo "site URL found in /assets/$found"
  csp=$(curl -fsSI -m 30 "$URL/" | tr -d '\r' | sed -n 's/^[Cc]ontent-[Ss]ecurity-[Pp]olicy: //p')
  printf '%s' "$csp" | grep -q "connect-src 'self';" || fail "CSP connect-src is not 'self' alone: '$csp'"

  echo "==> /api/* on this site reaches the API, and the API sees the same caller"
  direct=$(get "$api/api/v1/_probe/client-address" | jq -r '.ip // empty') || fail "the API's probe did not answer"
  proxied=$(get "$URL/api/v1/_probe/client-address" | jq -r '.ip // empty') ||
    fail "$URL/api/* does not reach the API: the /api/* rewrite in render.yaml is missing or wrong"
  [ -n "$proxied" ] && [ "$proxied" = "$direct" ] ||
    fail "through the site the API sees '$proxied', directly '$direct': TRUST_PROXY misses a hop"
  echo "same caller on both paths"

  echo "==> CORS: the API allows this origin (the refresh routes refuse any other, #152)"
  allowed=$(curl -sS -m 60 -o /dev/null -D - -X OPTIONS "$api/api/v1/auth/login" \
    -H "Origin: $URL" -H 'Access-Control-Request-Method: POST' |
    tr -d '\r' | sed -n 's/^[Aa]ccess-[Cc]ontrol-[Aa]llow-[Oo]rigin: //p')
  [ "$allowed" = "$URL" ] || fail "API CORS_ORIGINS does not allow $URL (got '${allowed:-none}')"
  echo "ok"
else
  fail "mode must be api or web"
fi
