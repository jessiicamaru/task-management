#!/bin/sh
# Deploy one Render service and wait for the outcome (#45). Firing a deploy hook and exiting 0 would
# report success for a deploy that then failed; this polls Render until the deploy is live or has
# definitely failed, and exits non-zero on anything but `live`.
#
#   scripts/deploy/render-deploy.sh <service-id> image <image-url>    # the API: a GHCR :sha- tag
#   scripts/deploy/render-deploy.sh <service-id> commit <git-sha>     # the static site
#
# Environment:
#   RENDER_API_KEY   a Render API key (repository secret; never printed)
#   DEPLOY_TIMEOUT   seconds to wait for `live` (default: 900)
set -eu

SERVICE_ID="${1:?usage: render-deploy.sh <service-id> image|commit <ref>}"
KIND="${2:?usage: render-deploy.sh <service-id> image|commit <ref>}"
REF="${3:?usage: render-deploy.sh <service-id> image|commit <ref>}"
: "${RENDER_API_KEY:?RENDER_API_KEY is not set}"
DEPLOY_TIMEOUT="${DEPLOY_TIMEOUT:-900}"
API="https://api.render.com/v1/services/${SERVICE_ID}"

fail() {
  printf '::error::%s\n' "$*" >&2
  exit 1
}

# The key goes in a header and is never echoed; Actions also masks secrets in the log.
render() {
  method="$1"
  path="$2"
  shift 2
  curl -sS -X "$method" "${API}${path}" \
    -H "Authorization: Bearer ${RENDER_API_KEY}" -H 'Accept: application/json' "$@"
}

case "$KIND" in
  image) body=$(jq -nc --arg u "$REF" '{imageUrl: $u}') ;;
  commit) body=$(jq -nc --arg c "$REF" '{commitId: $c, clearCache: "do_not_clear"}') ;;
  *) fail "kind must be image or commit, got '$KIND'" ;;
esac

echo "==> deploy $SERVICE_ID ($KIND $REF)"
out=$(render POST /deploys -H 'Content-Type: application/json' -d "$body" -w '\n%{http_code}')
code=$(printf '%s' "$out" | tail -n1)
resp=$(printf '%s' "$out" | sed '$d')
case "$code" in
  201 | 202) ;;
  *) fail "Render refused the deploy: HTTP $code $(printf '%s' "$resp" | head -c 300)" ;;
esac

deploy_id=$(printf '%s' "$resp" | jq -r '.id // empty' 2> /dev/null || true)
if [ -z "$deploy_id" ]; then
  # 202 means Render queued it behind a deploy in progress and returned no deploy object; take the
  # newest deploy, which is the one just queued.
  deploy_id=$(render GET '/deploys?limit=1' | jq -r '.[0].deploy.id // empty')
fi
[ -n "$deploy_id" ] || fail "no deploy id in Render's response"
echo "deploy id: $deploy_id"

start=$(date +%s)
last=""
while :; do
  status=$(render GET "/deploys/${deploy_id}" | jq -r '.status // "unknown"')
  if [ "$status" != "$last" ]; then
    echo "$(($(date +%s) - start))s: $status"
    last="$status"
  fi
  case "$status" in
    live) break ;;
    build_failed | update_failed | pre_deploy_failed | canceled | deactivated)
      fail "deploy $deploy_id ended as $status; the previous version keeps serving. See the service's Events and Logs on Render."
      ;;
  esac
  [ $(($(date +%s) - start)) -lt "$DEPLOY_TIMEOUT" ] || fail "deploy $deploy_id still '$status' after ${DEPLOY_TIMEOUT}s"
  sleep 10
done
echo "==> live"
