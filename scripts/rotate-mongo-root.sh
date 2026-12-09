#!/usr/bin/env bash
#
# Rotate the MongoDB root password on the deployed stack.
#
# Run on the server, from the deploy directory:
#   cd /opt/finan-app && sudo ./rotate-mongo-root.sh
#
# First run also migrates the deploy directory to the tracked compose file,
# which needs docker-compose.yml.new placed beside it first. Later runs only
# rotate. The script works out which case it is.
#
# No password is ever printed or passed on a command line. Values move through
# the environment, the same way scripts/mongo-backup/backup-mongo.sh does it.

set -euo pipefail

CONTAINER=finan-mongo
ADMIN_DB="admin"
ENV_FILE=.env
COMPOSE=docker-compose.yml
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

die() { printf '\nFAILED: %s\n' "$1" >&2; exit 1; }
step() { printf '\n==> %s\n' "$1"; }

[ -f "$ENV_FILE" ] || die "no $ENV_FILE here. Run this from the deploy directory."
[ -f "$COMPOSE" ] || die "no $COMPOSE here. Run this from the deploy directory."
docker inspect "$CONTAINER" >/dev/null 2>&1 || die "$CONTAINER is not running."

# Which case is this? The tracked compose reads the credential from .env; the
# old one carried it inline on the mongo-init command.
if grep -q '^MONGO_ROOT_PASSWORD=' "$ENV_FILE"; then
  MIGRATE=no
  ROOT_USER="$(grep -m1 '^MONGO_ROOT_USER=' "$ENV_FILE" | cut -d= -f2-)"
  OLD_PW="$(grep -m1 '^MONGO_ROOT_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)"
else
  MIGRATE=yes
  ROOT_USER="$(grep -oE -- '-u [A-Za-z0-9_]+' "$COMPOSE" | head -1 | awk '{print $2}')"
  OLD_PW="$(grep -oE -- "-u ${ROOT_USER} -p [^ \"']+" "$COMPOSE" | head -1 | awk '{print $4}')"
  [ -f "${COMPOSE}.new" ] || die "first run needs the tracked compose. From your laptop:
  scp docker-compose.yml tencent:/opt/finan-app/docker-compose.yml.new"
fi

[ -n "$ROOT_USER" ] || die "could not determine the root username."
[ -n "$OLD_PW" ] || die "could not find the current root password. Nothing has changed."

NEW_PW="$(openssl rand -hex 24)"
export ROOT_USER OLD_PW NEW_PW ADMIN_DB

printf 'Deploy directory : %s\n' "$PWD"
printf 'Root user        : %s\n' "$ROOT_USER"
printf 'Current password : found, %s characters\n' "${#OLD_PW}"
printf 'New password     : generated, %s characters\n' "${#NEW_PW}"
printf 'Migrate compose  : %s\n' "$MIGRATE"
printf '\nThis changes the database password'
[ "$MIGRATE" = yes ] && printf ' and replaces %s' "$COMPOSE"
printf '.\nThe mongo container restarts once, a few seconds.\n'
read -r -p 'Continue? [y/N] ' reply
[ "$reply" = y ] || [ "$reply" = Y ] || die "cancelled, nothing changed."

step "Backing up $ENV_FILE and $COMPOSE"
cp -p "$ENV_FILE" "${ENV_FILE}.bak-${STAMP}" && chmod 600 "${ENV_FILE}.bak-${STAMP}"
cp -p "$COMPOSE" "${COMPOSE}.bak-${STAMP}"
printf '  %s.bak-%s\n  %s.bak-%s\n' "$ENV_FILE" "$STAMP" "$COMPOSE" "$STAMP"

step "Verifying the current password works before changing anything"
docker exec -e ROOT_USER -e OLD_PW -e ADMIN_DB "$CONTAINER" sh -c \
  'mongosh --quiet -u "$ROOT_USER" -p "$OLD_PW" --authenticationDatabase "$ADMIN_DB" --eval "db.adminCommand({ping:1}).ok"' \
  | grep -q 1 || die "the current password does not authenticate. Nothing has changed."
printf '  authenticated\n'

step "Changing the password in MongoDB"
docker exec -e ROOT_USER -e OLD_PW -e NEW_PW -e ADMIN_DB "$CONTAINER" sh -c \
  'mongosh --quiet -u "$ROOT_USER" -p "$OLD_PW" --authenticationDatabase "$ADMIN_DB" --eval "db.getSiblingDB(process.env.ADMIN_DB).changeUserPassword(process.env.ROOT_USER, process.env.NEW_PW); print(\"ok\")"' \
  | grep -q ok || die "changeUserPassword failed. The old password is still in force."
printf '  changed\n'

step "Recording it in $ENV_FILE"
if [ "$MIGRATE" = yes ]; then
  printf 'MONGO_ROOT_USER=%s\n' "$ROOT_USER" >> "$ENV_FILE"
  printf 'MONGO_ROOT_PASSWORD=%s\n' "$NEW_PW" >> "$ENV_FILE"
else
  awk -v pw="$NEW_PW" '/^MONGO_ROOT_PASSWORD=/ { print "MONGO_ROOT_PASSWORD=" pw; next } { print }' \
    "$ENV_FILE" > "${ENV_FILE}.tmp" && mv "${ENV_FILE}.tmp" "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
[ "$(grep -c '^MONGO_ROOT_' "$ENV_FILE")" = 2 ] || die "expected 2 MONGO_ROOT_ lines in $ENV_FILE. Restore from ${ENV_FILE}.bak-${STAMP}."
printf '  MONGO_ROOT_USER and MONGO_ROOT_PASSWORD written\n'

if [ "$MIGRATE" = yes ]; then
  step "Installing the tracked compose file"
  mv "${COMPOSE}.new" "$COMPOSE"
fi

step "Validating the compose file before anything restarts"
docker compose config -q || die "compose is invalid. Restore:
  mv ${COMPOSE}.bak-${STAMP} $COMPOSE && mv ${ENV_FILE}.bak-${STAMP} $ENV_FILE"
printf '  valid\n'

step "Recreating $CONTAINER (the only downtime)"
docker compose up -d mongo
for i in $(seq 1 30); do
  docker exec -e ROOT_USER -e NEW_PW -e ADMIN_DB "$CONTAINER" sh -c \
    'mongosh --quiet -u "$ROOT_USER" -p "$NEW_PW" --authenticationDatabase "$ADMIN_DB" --eval "db.adminCommand({ping:1}).ok"' 2>/dev/null \
    | grep -q 1 && break
  [ "$i" = 30 ] && die "mongo did not accept the new password within 30s. Restore:
  mv ${COMPOSE}.bak-${STAMP} $COMPOSE && mv ${ENV_FILE}.bak-${STAMP} $ENV_FILE && docker compose up -d mongo"
  sleep 1
done
printf '  up, and the new password authenticates\n'

step "Checking the application still reaches the database"
docker inspect "$CONTAINER" --format '  mongod: {{.Config.Cmd}}'
curl -fsS localhost:3001/ready && printf '\n' || printf '  WARNING: /ready did not answer. Check: docker compose logs --tail 40 backend\n'

cat <<EOF

Done.

The new password is in $ENV_FILE as MONGO_ROOT_PASSWORD. Read it with:
  sudo grep '^MONGO_ROOT_PASSWORD=' $PWD/$ENV_FILE

Backups of the previous state, delete once you are satisfied:
  ${ENV_FILE}.bak-${STAMP}
  ${COMPOSE}.bak-${STAMP}

Nothing else needs changing: DB_URI and /etc/finan-backup.env both authenticate
as a separate, database-scoped user, not as root.

Worth confirming now, while the backups are still here:
  docker compose up mongo-init          # should report the replica set already initiated, exit 0
  sudo systemctl start finan-backup.service && systemctl is-active finan-backup.service
EOF
