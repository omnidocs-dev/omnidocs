#!/usr/bin/env bash
set -euo pipefail
umask 077
unset PGHOSTADDR PGDATABASE PGPASSWORD PGOPTIONS PGSERVICE DATABASE_URL PGCLUSTER
d=$(mktemp -d /tmp/omni-backup.XXXXXXXX)
cleanup(){
 if [[ -f "$d/cluster/postmaster.pid" ]]; then pg_ctl -D "$d/cluster" -m fast -w stop >/dev/null || return 1; fi
 rm -rf -- "$d"
}
trap cleanup EXIT
export PGHOST="$d" PGPORT=5432 PGUSER=compat
tar -C "$d" -xf - database.dump workspaces.tar.gz
python3 - "$d" <<'PY'
import sys,pathlib,tarfile
root=sys.argv[1]
with tarfile.open(root+'/workspaces.tar.gz') as t:
 for f in t:
  path=pathlib.PurePosixPath(f.name)
  if not (f.isdir() or f.isfile()) or not path.parts or path.parts[0]!='workspaces' or '..' in path.parts:raise ValueError('Unsafe archive')
  t.extract(f,root,set_attrs=False,**({'filter':'data'} if hasattr(tarfile,'data_filter') else {}))
PY
initdb -D "$d/cluster" --no-locale -E UTF8 -U compat --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$d/cluster" -l "$d/log" -o "-c client_min_messages=warning -c listen_addresses='' -k $d" -w start >/dev/null
for phase in convert verify; do
 createdb "$phase"
 pg_restore --no-owner --no-privileges --exit-on-error --single-transaction -d "$phase" "$d/database.dump" 2>"$d/restore.log" || { echo "Restore failed during $phase" >&2; exit 1; }
 node --import tsx server/offline-backup.ts "$phase" "$d" >&2
 if [[ "$phase" == convert ]]; then pg_dump -Fc -d convert > "$d/database.dump"; fi
done
cat "$d/database.dump"
