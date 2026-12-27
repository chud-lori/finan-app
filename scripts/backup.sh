#!/usr/bin/env bash
# One-shot finan-app snapshot for server migrations. Captures the MongoDB
# database (mongodump archive — live-safe, no downtime) plus a redacted
# copy of .env and the docker-compose.yml in effect at backup time.
# Optionally pulls from a remote host via SSH.
#
# Usage:
#   ./scripts/backup.sh                                          # run on the host finan-app is on
#   ./scripts/backup.sh --from user@host:/path/to/finan-app      # ssh, back up, rsync down
#
# Output:
#   ./backups/finan-YYYYMMDD-HHMMSSZ.tar.gz
#
# Restore: see "Backups & server migration" in DEVELOPER.md.

set -euo pipefail
# The archive holds the whole ledger, so only the user who made it may read it.
umask 077

REMOTE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --from)
      REMOTE="${2:?--from needs user@host:/path}"
      shift 2
      ;;
    -h|--help)
      sed -n '2,/^$/p' "$0" | sed 's/^# \?//'
      exit 0
      ;;
    *)
      echo "✖ unknown arg: $1" >&2
      exit 1
      ;;
  esac
done

# ---- Remote mode: SSH in, run ourselves there, rsync the tarball back ----
if [[ -n "$REMOTE" ]]; then
  HOST="${REMOTE%%:*}"
  REMOTE_PATH="${REMOTE#*:}"
  if [[ "$HOST" == "$REMOTE" || -z "$REMOTE_PATH" ]]; then
    echo "✖ --from must be user@host:/path/to/finan-app" >&2
    exit 1
  fi
  echo "==> remote backup on ${HOST} (path: ${REMOTE_PATH})"
  scp -q "$0" "${HOST}:/tmp/finan-backup.sh"
  ssh "$HOST" "APP_DIR='${REMOTE_PATH}' bash /tmp/finan-backup.sh"
  REMOTE_TARBALL=$(ssh "$HOST" "ls -t '${REMOTE_PATH}'/backups/finan-*.tar.gz | head -1")
  mkdir -p ./backups
  echo "==> rsync ${HOST}:${REMOTE_TARBALL} → ./backups/"
  rsync -avz --progress "${HOST}:${REMOTE_TARBALL}" ./backups/
  ssh "$HOST" "rm -f /tmp/finan-backup.sh"
  echo "✓ remote backup landed in ./backups/$(basename "${REMOTE_TARBALL}")"
  exit 0
fi

# ---- Local mode ----
# Paths are relative to the repo root. Remote mode runs a copy from /tmp, so it names the folder.
cd "${APP_DIR:-$(dirname "$0")/..}"

if [[ ! -f .env ]]; then
  echo "✖ .env missing — run from the finan-app repo root (or its parent, via ./scripts/backup.sh)" >&2
  exit 1
fi

MONGO_CONTAINER="finan-mongo"
DB_NAME="finan"
STAMP=$(date -u +%Y%m%d-%H%M%SZ)
STAGE=$(mktemp -d 2>/dev/null || mktemp -d -t finan-backup)
OUT_DIR="./backups"
TARBALL="${OUT_DIR}/finan-${STAMP}.tar.gz"
mkdir -p "$OUT_DIR"

trap "rm -rf '$STAGE'" EXIT

echo "==> finan-app backup ${STAMP}"

# Mongo must be running — mongodump streams over the live socket.
if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^${MONGO_CONTAINER}\$"; then
  echo "✖ ${MONGO_CONTAINER} not running. Start mongo first: docker compose up -d mongo" >&2
  exit 1
fi

# mongodump --archive --gzip writes a single compressed stream to stdout, no
# intermediate files inside the container. WiredTiger snapshots are taken
# consistently per-collection; safe with concurrent writes.
# The login comes from the container's own environment, and the password goes through
# a config file descriptor so it never shows in a process list.
echo "==> mongodump (db=${DB_NAME}) → stage"
docker exec "$MONGO_CONTAINER" bash -c '
  p=${MONGO_INITDB_ROOT_PASSWORD//\\/\\\\}; p=${p//\"/\\\"}
  exec mongodump --username "${MONGO_INITDB_ROOT_USERNAME:?not set in the mongo container}" --authenticationDatabase admin \
    --config <(printf "password: \"%s\"\n" "$p") --archive --gzip --db "$1"
' _ "$DB_NAME" > "${STAGE}/finan.archive.gz"

# Only a plain value of a setting listed here is kept. Everything else, comments included,
# is redacted or dropped, so a new secret is safe without editing this list.
echo "==> redact .env"
awk -v sq="'" '
  open != "" { if (index($0, open)) open = ""; next }
  /^(NODE_ENV|FE_URL|PUBLIC_URL|NEXT_PUBLIC_API_URL|FROM_EMAIL|REPORT_FROM_EMAIL|MONGO_ROOT_USER|IMAGE_TAG)=[A-Za-z0-9_.:\/@+-]*$/ { print; next }
  /^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=/ {
    value = $0; sub(/^[^=]*=/, "", value)
    first = substr(value, 1, 1)
    if ((first == "\"" || first == sq) && !index(substr(value, 2), first)) open = first
    sub(/=.*/, "=<redacted>"); print
  }
' .env > "${STAGE}/env.redacted"

# Snapshot the compose file too — useful when restoring on a server running a
# different revision of the repo. Diff against the new docker-compose.yml to
# spot service additions/removals (e.g. the retired `ai` service).
cp docker-compose.yml "${STAGE}/docker-compose.yml"

echo "==> pack ${TARBALL}"
tar -czf "$TARBALL" -C "$STAGE" .

SIZE=$(du -h "$TARBALL" | cut -f1)
echo "✓ ${TARBALL} (${SIZE})"
echo
echo "⚠ Move off-host before treating as backed up — local disk failure ≠ backup."
echo "  e.g. scp ${TARBALL} laptop:~/backups/"
