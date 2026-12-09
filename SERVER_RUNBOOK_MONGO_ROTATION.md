# Server runbook: rotate the MongoDB root password

Rotates `MONGO_ROOT_PASSWORD` on the deployed stack. Run it when the value may have been
exposed, on a schedule, or after anyone outside the operator has had shell access.

The procedure never prints a password and never asks you to type one. Every value moves
through a shell variable or a `docker exec -e` inheritance, so nothing lands in shell
history, in `ps`, or in a file you have to remember to delete. Keep it that way: if a step
tempts you to paste a literal, you are off the runbook.

Variable names used below, all read from the deploy directory's `.env`:

| Variable | Holds |
|---|---|
| `MONGO_ROOT_USER` | MongoDB root username, in the `admin` database |
| `MONGO_ROOT_PASSWORD` | Its password. The value this runbook replaces |
| `DB_URI` | Backend connection string. Embeds the credential it connects with |
| `MONGO_BACKUP_URI` | Backup connection string, in `/etc/finan-backup.env`, when backups are installed |

## Use the script

`scripts/rotate-mongo-root.sh` does everything below, with the checks and the rollback
built in. Prefer it. The manual steps are kept so the script is auditable and so there is
a path when something has drifted.

From your laptop, in the repository:

```bash
scp scripts/rotate-mongo-root.sh tencent:/opt/finan-app/
scp docker-compose.yml tencent:/opt/finan-app/docker-compose.yml.new   # first run only
```

On the server:

```bash
cd /opt/finan-app && sudo ./rotate-mongo-root.sh
```

It works out whether this is the first run (which also installs the tracked compose file
and adds the two variables to `.env`) or a later rotation (which only changes the
password). It prints what it is about to do and waits for confirmation. It verifies the
current password before changing anything, validates the compose file before any restart,
and prints the exact restore commands on every failure path.

Afterwards, read the new password with:

```bash
sudo grep '^MONGO_ROOT_PASSWORD=' /opt/finan-app/.env
```

## Preconditions

1. The deployed `docker-compose.yml` must be the one from this repository, which reads
   `MONGO_ROOT_USER` and `MONGO_ROOT_PASSWORD` from `.env`. If the file in the deploy
   directory still carries a password inline on the `mongo-init` command, replace it with
   the repository's version first and add both variables to `.env`, or step 3 will update
   `.env` while `mongo-init` keeps using the literal.
2. `MONGO_ROOT_USER` and `MONGO_ROOT_PASSWORD` are both present in `.env`. Compose refuses
   to start without them.
3. Take a database backup first. `scripts/backup.sh` writes one without downtime.
4. Work in the deploy directory. Every command below assumes you have already run
   `cd` into it.

## Migrate the deploy directory to the tracked compose

Skip this if `docker-compose.yml` in the deploy directory already matches the repository.
Do it once, before the first rotation, if precondition 1 does not hold.

Deploying is manual on purpose to notice: `.github/workflows/cd.yml` runs only
`docker compose pull backend frontend` and `docker compose up -d backend frontend`, with
no `git pull`. Nothing in CD updates the compose file or recreates the `mongo` service.

1. Find what the running container uses, so the new file keeps it. Neither command prints
   a credential.

   ```bash
   docker inspect finan-mongo --format '{{.Config.Cmd}}'
   grep -n keyfile docker-compose.yml
   ```

   Note the `--keyFile` path and the host side of the bind mount that supplies it.

2. Make sure `.env` carries the two variables the tracked file expects. If it already has
   `MONGO_ROOT_USER` and `MONGO_ROOT_PASSWORD`, skip this. If the credential currently
   lives only inside `DB_URI`, lift it out without printing it:

   ```bash
   cp -p .env .env.bak && chmod 600 .env.bak
   URI="$(grep -m1 '^DB_URI=' .env | cut -d= -f2-)"
   CREDS="${URI#*://}"; CREDS="${CREDS%%@*}"
   printf 'MONGO_ROOT_USER=%s\n' "${CREDS%%:*}" >> .env
   printf 'MONGO_ROOT_PASSWORD=%s\n' "${CREDS#*:}" >> .env
   unset URI CREDS
   grep -c '^MONGO_ROOT_' .env    # expect 2
   ```

   If `DB_URI` connects as a database-scoped user rather than root, do not lift that
   credential. Add the real root values instead, which is a rotation in itself: follow
   Rotate below and treat the current root password as the old one.

3. Put the repository's file in place, keeping a copy of what was there.

   ```bash
   cp -p docker-compose.yml docker-compose.yml.bak
   # copy the repository's docker-compose.yml into the deploy directory here
   ```

   If step 1 showed a keyfile path other than `./secrets/mongo-keyfile`, either move the
   file to match the tracked path or edit the bind mount to the existing one. Do not
   regenerate it: a new keyfile is a new replica-set shared secret and the member will
   refuse to start against the existing data.

4. Check the substitution before anything restarts. This fails loudly rather than starting
   an unauthenticated database, which is the whole point of the `:?` guards.

   ```bash
   docker compose config -q && echo OK
   docker compose config | grep -A2 'mongo:' | grep -- --auth
   ```

5. Recreate the database. **This is the only step with downtime**, a few seconds while the
   container restarts. The backend reconnects on its own.

   ```bash
   docker compose up -d mongo
   docker compose ps
   ```

6. Verify.

   ```bash
   docker inspect finan-mongo --format '{{.Config.Cmd}}'   # expect --auth and --keyFile
   curl -fsS localhost:3001/ready                           # expect db connected
   ```

   On failure, restore and recreate: `mv docker-compose.yml.bak docker-compose.yml` then
   `docker compose up -d mongo`. The data volume is untouched by any step here.

## Rotate

1. Read the current values and generate the new one. Hex output keeps the password safe to
   embed in `DB_URI` without percent-encoding.

   ```bash
   cp -p .env .env.bak && chmod 600 .env.bak
   export ADMIN_DB=admin
   export ROOT_USER="$(grep -m1 '^MONGO_ROOT_USER=' .env | cut -d= -f2-)"
   export OLD_PW="$(grep -m1 '^MONGO_ROOT_PASSWORD=' .env | cut -d= -f2-)"
   export NEW_PW="$(openssl rand -hex 24)"
   ```

2. Change the password in MongoDB. The names after `-e` pass the values in from the
   environment, so the container's argument list holds no secret.

   ```bash
   docker exec -i -e ROOT_USER -e OLD_PW -e NEW_PW -e ADMIN_DB finan-mongo sh -c \
     'mongosh --quiet -u "$ROOT_USER" -p "$OLD_PW" --authenticationDatabase "$ADMIN_DB" --eval "db.getSiblingDB(process.env.ADMIN_DB).changeUserPassword(process.env.ROOT_USER, process.env.NEW_PW); print(\"password changed\")"'
   ```

   Expect `password changed`. On `Authentication failed`, `.env` disagrees with MongoDB:
   stop here and resolve that first, nothing has changed yet.

3. Update `.env`.

   **On this deployment `DB_URI` does not need changing.** Checked 9 Dec 2026: the
   application connects as a user with `readWrite` on the application database only, and
   `MONGO_BACKUP_URI` in `/etc/finan-backup.env` uses that same scoped user. The root
   credential is consumed solely by the `mongo-init` service. Rotating root therefore
   touches one consumer, and the backend never reconnects.

   The `DB_URI` expression below applies only if a deployment has the application
   connecting as root. Confirm with `getUser(...).roles` before assuming it does: a user
   stored in the `admin` database can still hold narrowly scoped roles, so `authSource=admin`
   on its own proves nothing about privilege.

   ```bash
   sed -i "s|^MONGO_ROOT_PASSWORD=.*|MONGO_ROOT_PASSWORD=$NEW_PW|" .env
   sed -i "s|^DB_URI=mongodb://\([^:]*\):[^@]*@|DB_URI=mongodb://\1:$NEW_PW@|" .env
   grep -c "$NEW_PW" .env
   ```

   `grep -c` must print `2`. A `1` means `DB_URI` did not match the expected shape, most
   likely because it connects as a database-scoped user rather than root. In that case
   leave `DB_URI` alone and rotate that user's password separately with step 2, naming it
   instead of `ROOT_USER`.

4. If backups are installed and `MONGO_BACKUP_URI` in `/etc/finan-backup.env` connects as
   root, rewrite its password segment the same way.

   ```bash
   sudo sed -i "s|^MONGO_BACKUP_URI=mongodb://\([^:]*\):[^@]*@|MONGO_BACKUP_URI=mongodb://\1:$NEW_PW@|" /etc/finan-backup.env
   ```

5. Recreate the two services that authenticate. `--no-deps` keeps `mongo` itself running,
   so there is no database downtime: the password change took effect immediately and
   MongoDB does not reread `.env`.

   ```bash
   docker compose up -d --force-recreate --no-deps mongo-init backend
   ```

6. Verify. All five checks must pass before you clean up.

   ```bash
   docker exec -i -e ROOT_USER -e NEW_PW -e ADMIN_DB finan-mongo sh -c \
     'mongosh --quiet -u "$ROOT_USER" -p "$NEW_PW" --authenticationDatabase "$ADMIN_DB" --eval "print(db.adminCommand({ping:1}).ok)"'
   docker exec -i -e ROOT_USER -e OLD_PW -e ADMIN_DB finan-mongo sh -c \
     'mongosh --quiet -u "$ROOT_USER" -p "$OLD_PW" --authenticationDatabase "$ADMIN_DB" --eval "print(1)"'
   docker logs finan-mongo-init 2>&1 | tail -1
   docker compose ps
   curl -s localhost:3001/ready
   ```

   Expected: `1` from the new credential; `MongoServerError: Authentication failed.` from
   the old one; `replica set already initiated` from `mongo-init`; `finan-be` up and
   healthy; and `{"status":1,"message":"ready","data":{"db":"connected"}}` from `/ready`.
   A `/ready` reporting the database as disconnected means the backend still holds the old
   credential, which is the rollback trigger.

7. Clean up.

   ```bash
   shred -u .env.bak 2>/dev/null || rm -f .env.bak
   unset ROOT_USER OLD_PW NEW_PW ADMIN_DB
   ```

## Rollback

Use this when step 6 fails. It needs `.env.bak` from step 1, so do not run step 7 first.

```bash
export ADMIN_DB=admin
export ROOT_USER="$(grep -m1 '^MONGO_ROOT_USER=' .env.bak | cut -d= -f2-)"
export NEW_PW="$(grep -m1 '^MONGO_ROOT_PASSWORD=' .env | cut -d= -f2-)"
export OLD_PW="$(grep -m1 '^MONGO_ROOT_PASSWORD=' .env.bak | cut -d= -f2-)"

docker exec -i -e ROOT_USER -e OLD_PW -e NEW_PW -e ADMIN_DB finan-mongo sh -c \
  'mongosh --quiet -u "$ROOT_USER" -p "$NEW_PW" --authenticationDatabase "$ADMIN_DB" --eval "db.getSiblingDB(process.env.ADMIN_DB).changeUserPassword(process.env.ROOT_USER, process.env.OLD_PW); print(\"password reverted\")"'

cp -p .env.bak .env
docker compose up -d --force-recreate --no-deps mongo-init backend
curl -s localhost:3001/ready
```

Also revert `/etc/finan-backup.env` if step 4 changed it. If the revert itself fails to
authenticate, the database holds a password that is in no file: recover by stopping the
stack, starting `mongo` without `--auth` and `--keyFile`, setting the password with
`changeUserPassword` through the localhost exception, and restoring the flags. Restore from
the step 3 backup only as a last resort.

## Not covered

- Rotating the replica-set keyfile. That is a separate procedure with downtime, and a
  single-member set has no second member to coordinate with.
- Rotating a database-scoped application user. Same step 2 command with that username, but
  its password lives only in `DB_URI`, so step 3's first expression does not apply.
- The repository's `CLAUDE.md` and `DEPLOY.md` are untracked local notes and do not carry
  these steps.
