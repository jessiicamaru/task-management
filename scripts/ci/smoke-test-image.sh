#!/bin/sh
# Smoke test for the API image (#42): start it against a real PostgreSQL and prove it works the way
# Render will run it. Everything `npm test` cannot see: the entrypoint (LF, executable, exec), the
# migrations shipped in the image, native modules under musl, the files the allowlist lets in.
#
#   scripts/ci/smoke-test-image.sh <image> [expected-git-sha]
#
# Environment:
#   DATABASE_URL     as the container sees it   (default: the CI service container on localhost)
#   API_URL          as this script sees it     (default: http://localhost:3000)
#   DOCKER_RUN_ARGS  network flags for `docker run` (default: --network host, as on the CI runner)
#   MAX_IMAGE_MB     size budget from #37        (default: 200)
#
# Locally, against the compose database:
#   DOCKER_RUN_ARGS="--network task-management_default -p 3001:3000" \
#   DATABASE_URL=postgres://postgres:postgres@db:5432/task_management \
#   API_URL=http://localhost:3001 scripts/ci/smoke-test-image.sh task-management:ci
set -eu

IMAGE="${1:?usage: smoke-test-image.sh <image> [expected-git-sha]}"
EXPECTED_SHA="${2:-}"
DATABASE_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/taskdb_test}"
API_URL="${API_URL:-http://localhost:3000}"
DOCKER_RUN_ARGS="${DOCKER_RUN_ARGS:---network host}"
MAX_IMAGE_MB="${MAX_IMAGE_MB:-200}"
NAME="smoke-api-$$"
# A dummy, for this throwaway container only; nothing real belongs in CI (#44 scans for it).
JWT_SECRET="ci-smoke-test-dummy-secret-not-used-anywhere-real"

step() { printf '\n==> %s\n' "$*"; }
fail() {
  printf '\nFAIL: %s\n' "$*" >&2
  exit 1
}

# Print the container's logs whenever the script stops early: an image that will not start is
# unreadable otherwise.
on_exit() {
  status=$?
  if [ "$status" -ne 0 ] && docker inspect "$NAME" > /dev/null 2>&1; then
    printf '\n---- container logs (%s) ----\n' "$NAME" >&2
    docker logs "$NAME" >&2 2>&1 || true
    printf -- '---- end of container logs ----\n' >&2
  fi
  docker rm -f "$NAME" > /dev/null 2>&1 || true
  exit "$status"
}
trap on_exit EXIT

step "image: non-root, under ${MAX_IMAGE_MB} MB"
user=$(docker image inspect "$IMAGE" --format '{{.Config.User}}')
[ -n "$user" ] && [ "$user" != "root" ] && [ "$user" != "0" ] || fail "image runs as '${user:-root}'"
uid=$(docker run --rm --entrypoint id "$IMAGE" -u)
[ "$uid" != "0" ] || fail "image runs as uid 0"
# The sum of the uncompressed layers: the same number on every engine. `docker image inspect .Size`
# is not — with the containerd image store (Docker Desktop) it includes snapshot overhead.
bytes=$(docker history "$IMAGE" --human=false --format '{{.Size}}' | awk '{ s += $1 } END { printf "%d", s }')
mb=$((bytes / 1024 / 1024))
echo "user=$user uid=$uid size=${mb} MB"
[ "$mb" -le "$MAX_IMAGE_MB" ] || fail "image is ${mb} MB, over the ${MAX_IMAGE_MB} MB budget (#37)"

step "start the container"
# shellcheck disable=SC2086 # DOCKER_RUN_ARGS is a list of flags
docker run -d --name "$NAME" $DOCKER_RUN_ARGS \
  -e DATABASE_URL="$DATABASE_URL" -e JWT_SECRET="$JWT_SECRET" -e PORT=3000 \
  -e CORS_ORIGINS=http://localhost:5173 -e SHUTDOWN_TIMEOUT_MS=10000 "$IMAGE" > /dev/null

step "GET /healthz (waiting up to 60 s for the entrypoint and migrations)"
health=""
i=0
while [ "$i" -lt 30 ]; do
  if health=$(curl -fsS "$API_URL/healthz" 2> /dev/null); then break; fi
  [ "$(docker inspect "$NAME" --format '{{.State.Running}}')" = "true" ] || fail "the container exited"
  i=$((i + 1))
  sleep 2
done
[ -n "$health" ] || fail "/healthz never answered"
echo "$health"
if [ -n "$EXPECTED_SHA" ]; then
  short=$(printf '%s' "$EXPECTED_SHA" | cut -c1-7)
  echo "$health" | grep -q "\"version\":\"[^\"]*+${short}\"" || fail "/healthz does not report commit $short (#8)"
fi

step "GET /readyz: the pool reached the database"
ready=$(curl -fsS "$API_URL/readyz") || fail "/readyz is not 200"
echo "$ready"
echo "$ready" | grep -q '"database":"ok"' || fail "/readyz does not report database ok"
docker logs "$NAME" 2>&1 | grep -q 'migrations are up to date' || fail "the entrypoint did not report migrations"

step "a real request: register and log in"
email="smoke-$(date +%s)-$$@ci.test"
body="{\"email\":\"$email\",\"password\":\"correct horse battery staple\",\"name\":\"Smoke\"}"
code=$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d "$body" \
  "$API_URL/api/v1/auth/register")
[ "$code" = "201" ] || fail "POST /auth/register answered $code"
login=$(curl -fsS -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"correct horse battery staple\"}" "$API_URL/api/v1/auth/login") \
  || fail "POST /auth/login failed"
echo "$login" | grep -q '"accessToken"' || fail "login answered without an access token"
echo "register 201, login 200"

step "docker stop: a graceful exit within the drain window, not a SIGKILL"
started=$(date +%s)
docker stop -t 20 "$NAME" > /dev/null
took=$(($(date +%s) - started))
exit_code=$(docker inspect "$NAME" --format '{{.State.ExitCode}}')
echo "stopped in ${took}s with exit code $exit_code"
# 137 is a SIGKILL after the timeout: SIGTERM never reached Node (no exec, or no tini).
[ "$exit_code" = "0" ] || fail "exit code $exit_code after docker stop (expected 0)"
[ "$took" -lt 20 ] || fail "took ${took}s to stop; the SIGTERM drain did not run"

printf '\nSmoke test passed.\n'
