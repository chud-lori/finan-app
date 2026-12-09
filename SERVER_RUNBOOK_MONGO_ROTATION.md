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

3. Update `.env`. The second expression rewrites only the password segment of `DB_URI` and
   leaves the username, host and query string alone.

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
