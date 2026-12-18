#!/usr/bin/env bash
set -euo pipefail
umask 077
source_dir=$1
dest=$2
mkdir -p "$dest"
source scripts/backup-security.sh
stage=$(mktemp -d /tmp/omni-convert.XXXXXXXX)
out=$(mktemp -d "$dest/.converting.XXXXXXXX")
trap 'rm -rf -- "$stage"; if [[ -n "$out" ]]; then rm -rf -- "$out"; fi' EXIT
open_backup "$source_dir" "$stage"
if [[ ${OMNIDOCS_MIGRATION_NATIVE:-} == 1 ]]; then
 runner=(bash scripts/convert-isolated.sh)
else
 # Exclude backups and environment files even with custom backup directories.
 image=$(tar -cf - deploy/migration.Dockerfile package.json package-lock.json scripts/convert-isolated.sh server shared | docker build -f deploy/migration.Dockerfile --target migration -q -)
 runner=(docker run --network none --rm -i "$image")
fi
tar -C "$stage" -cf - database.dump workspaces.tar.gz | "${runner[@]}" > "$stage/new.dump"
test -s "$stage/new.dump"
mv "$stage/new.dump" "$stage/database.dump"
(cd "$stage" && sha256sum database.dump workspaces.tar.gz > SHA256SUMS)
seal_backup "$stage"
mv "$stage/backup.odenc" "$out/backup.odenc"
target="$dest/omnidocs-migrated-$(date -u +%Y%m%dT%H%M%SZ)-${stage##*.}"
[[ ! -e "$target" ]]
mv "$out" "$target"
out=
printf 'Verified backup saved to %s\n' "$target"
