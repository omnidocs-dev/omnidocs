#!/usr/bin/env bash
# Only a pinned historical checkout and disposable local databases are used.
set -euo pipefail
cd "$(dirname "$0")/.."
baseline=fda3691a86c93f9dc25d7d37da4437eddc9faac0
scratch=$(mktemp -d /tmp/omni-compat.XXXXXXXX)
cleanup(){
 if [[ -f "$scratch/pg/postmaster.pid" ]]; then pg_ctl -D "$scratch/pg" -m fast -w stop >/dev/null || return 1; fi
 rm -rf -- "$scratch"
}
trap cleanup EXIT
unset DATABASE_URL OMNIDOCS_POSTGRES_HOST OMNIDOCS_DATABASE_ENGINE PGSERVICE PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGOPTIONS
git archive "$baseline" server shared package.json | tar -xf - -C "$scratch"
ln -s "$PWD/node_modules" "$scratch/node_modules"
export OMNI_TEST_BASE="$scratch"
if [[ "${1:-}" == --postgres ]]; then
 pg_bin=$(dirname "$(command -v postgres || command -v pg_ctl)")
 export PATH="$pg_bin:$PATH"
 export PGUSER=compat PGHOST=127.0.0.1 PGPORT=$(( 30000 + RANDOM % 25000 ))
 PGPASSWORD=$(node -p "require('node:crypto').randomBytes(24).toString('hex')")
 export PGPASSWORD
 printf '%s\n' "$PGPASSWORD" > "$scratch/secret"
 initdb -D "$scratch/pg" --no-locale -E UTF8 -U compat --auth-local=trust --auth-host=scram-sha-256 --pwfile="$scratch/secret" >/dev/null
 pg_ctl -D "$scratch/pg" -l "$scratch/pg.log" -o "-c client_min_messages=warning -h 127.0.0.1 -p $PGPORT -k $scratch" -w start || { cat "$scratch/pg.log"; exit 1; }
 createdb legacy
 createdb restored
 createdb isolation
 createdb shared_owner
 createdb identity
 OMNI_TEST_TENANTS=postgres node --import tsx --test tests/organization-isolation.test.ts
 OMNI_TEST_TENANTS=postgres node --import tsx --test --test-name-pattern="^ZITADEL sign-in" tests/service-access.test.ts
 export OMNI_TEST_ENGINE=postgres
else
 export OMNI_TEST_ENGINE=sqlite
fi
node --import tsx --test tests/upgrade.integration.ts
if [[ "$OMNI_TEST_ENGINE" == postgres && ${OMNI_TEST_DOCKER_BACKUP:-} == 1 ]]; then
 mkdir "$scratch/source"
 cp "$scratch/db.dump" "$scratch/source/database.dump"
 cp "$scratch/workspaces.tar.gz" "$scratch/source/"
 (cd "$scratch/source" && sha256sum database.dump workspaces.tar.gz > SHA256SUMS)
 export OMNIDOCS_BACKUP_KEY_FILE="$scratch/backup.key"
 (umask 077; head -c 32 /dev/urandom > "$OMNIDOCS_BACKUP_KEY_FILE")
 OMNIDOCS_BACKUP_DIR="$scratch/output" ./omnidocs migrate-backup "$scratch/source"
 source scripts/backup-security.sh
 mkdir "$scratch/unsealed"
 open_backup "$scratch/output"/omnidocs-migrated-* "$scratch/unsealed"
 cmp "$scratch/source/database.dump" "$scratch/db.dump"
 cmp "$scratch/source/workspaces.tar.gz" "$scratch/unsealed/workspaces.tar.gz"
fi
