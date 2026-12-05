#!/bin/sh
# Migrations are append-only (#122). Compared with the base branch:
#
#   - a migration that already exists there may not be modified, renamed or deleted:
#     node-pg-migrate records only a migration's NAME, so an edited body silently disagrees with
#     every database it has already run on, production included;
#   - a new migration's timestamp must be later than every migration on the base branch, so two
#     pull requests cannot interleave the history.
#
# A fix to a shipped migration is a new migration. The one exception is a migration that never
# applied in production: a broken one fails the deploy before it is recorded (#45), and a fix
# written after it would never run, because the broken one runs first. Such a migration may be
# deleted when its name is listed in scripts/ci/withdrawn-migrations.txt, with the evidence that
# production never applied it. The list is reviewed like code; there is no other override.
#
#   scripts/ci/check-migrations.sh [base-ref]        # default: origin/main
set -eu

BASE="${1:-origin/main}"
DIR="server/migrations"
WITHDRAWN="$(dirname "$0")/withdrawn-migrations.txt"

git rev-parse --verify --quiet "$BASE^{commit}" > /dev/null || {
  echo "base $BASE not found (fetch it first: git fetch origin main)" >&2
  exit 2
}

failed=0
fail() {
  echo "FAIL: $*" >&2
  failed=1
}

withdrawn() {
  [ -f "$WITHDRAWN" ] && grep -Eq "^$(basename "$1")([[:space:]]|\$)" "$WITHDRAWN"
}

# Name, status: every change under the migrations directory since the merge base.
changes=$(git diff --name-status --find-renames "$BASE"...HEAD -- "$DIR")

# The newest timestamp already on the base branch.
latest=$(git ls-tree --name-only "$BASE" "$DIR/" | sed 's#.*/##' | grep -oE '^[0-9]+' | sort -n | tail -1 || true)

if [ -z "$changes" ]; then
  echo "migrations: no change against $BASE"
  exit 0
fi

# Read from a here-document, not a pipe: a pipe would run the loop in a subshell, where `failed`
# is lost, and the check would print FAIL and still exit 0 (as it did until #45).
while IFS="$(printf '\t')" read -r status path renamed; do
  name=${renamed:-$path}
  case "$status" in
    A)
      stamp=$(basename "$name" | grep -oE '^[0-9]+' || true)
      if [ -z "$stamp" ]; then
        fail "$name: a migration name must start with its timestamp"
      elif [ -n "$latest" ] && [ "$stamp" -le "$latest" ]; then
        fail "$name: timestamp $stamp is not later than $latest, the newest migration on $BASE"
      else
        echo "ok    new $name"
      fi
      ;;
    M) fail "$path was modified; shipped migrations are append-only, write a new one instead" ;;
    D)
      if withdrawn "$path"; then
        echo "ok    withdrawn $path (listed in $WITHDRAWN)"
      else
        fail "$path was deleted; shipped migrations are append-only (unless production never applied it: see $WITHDRAWN)"
      fi
      ;;
    R*) fail "$path was renamed to $renamed; node-pg-migrate identifies a migration by its name" ;;
    *) fail "$path: unexpected change ($status)" ;;
  esac
done << EOF
$changes
EOF

exit "$failed"
