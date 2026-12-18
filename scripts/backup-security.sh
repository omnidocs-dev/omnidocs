# The service and the conversion container never receive the backup key.
backup_crypto() {
  local mode="$1" key="${OMNIDOCS_BACKUP_KEY_FILE:-$HOME/.config/omnidocs/backup.key}"
  if [[ ! -e "$key" && "$mode" == seal && -z "${OMNIDOCS_BACKUP_KEY_FILE:-}" ]]; then
    mkdir -p "$(dirname "$key")"
    (set -C; head -c 32 /dev/urandom > "$key") || return 1
    printf 'New backup key created at %s. Store a separate recovery copy now.\n' "$key" >&2
  fi
  if [[ ! -f "$key" || -L "$key" || $(wc -c < "$key") -ne 32 || $(LC_ALL=C ls -ld "$key" | cut -c5-10) != "------" ]]; then
    echo 'A private 32-byte backup key file is required (chmod 600).' >&2
    return 1
  fi
  local runner
  if command -v node >/dev/null && node -e 'process.exit(Number(process.versions.node.split(".")[0])<18?1:0)'; then
    runner=(node scripts/backup-crypto.mjs)
  else
    runner=(docker run --rm --network none -i -v "$PWD/scripts/backup-crypto.mjs:/crypto.mjs:ro" node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 node /crypto.mjs)
  fi
  { cat "$key" && cat; } | "${runner[@]}" "$mode"
}

seal_backup() {
  local folder=$1
  tar -C "$folder" -cf - database.dump workspaces.tar.gz SHA256SUMS | backup_crypto seal > "$folder/backup.odenc"
  backup_crypto open < "$folder/backup.odenc" > /dev/null
  rm -- "$folder/database.dump" "$folder/workspaces.tar.gz" "$folder/SHA256SUMS"
}

open_backup() {
  local folder=$1 stage=$2
  if [[ -f "$folder/backup.odenc" ]]; then
    backup_crypto open < "$folder/backup.odenc" > "$stage/verified.tar"
    tar -C "$stage" -xf "$stage/verified.tar" database.dump workspaces.tar.gz SHA256SUMS
    rm -- "$stage/verified.tar"
  else
    local file
    for file in database.dump workspaces.tar.gz SHA256SUMS; do
      [[ -f "$folder/$file" && ! -L "$folder/$file" ]]
      cp "$folder/$file" "$stage/$file"
    done
  fi
  (cd "$stage" && sha256sum database.dump workspaces.tar.gz | cmp SHA256SUMS -)
}
