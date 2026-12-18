# Compatibility and recovery

## Supported baseline

The pinned reference is `fda3691a86c93f9dc25d7d37da4437eddc9faac0`. Record the actual production commit or image digest, database version and configuration before planning an upgrade. If the deployed revision differs, rehearse from a backup of that revision. Passing the synthetic suite cannot establish compatibility with every deployed document.

- Preserve existing space, page, view, element and relationship IDs, URLs, parent relationships, permissions and published versions. Existing pages retain their publication state. Read operations never bulk-upgrade Markdown or page JSON.
- Unmarked native documents and `omnidocsSchemaVersion: 1` use the legacy scope rules. Existing Code diagrams can still be read and edited without a component scope. Adding a child that needs a parent still requires one. New Code views, elements and cross-level connection files carry `omnidocsSchemaVersion: 2`. New code diagrams require an owning component. Unknown versions block editing. The marker belongs to OmniDocs Markdown, independent of the Structurizr DSL.
- Keep new metadata optional for old content. Introduce a versioned reader and a fixture before making a new field mandatory. Keep old edit commands replayable. Preserve history snapshots and publish corrections as new versions.
- In hosted spaces `OMNIDOCS_CODE_VIEW_SPACES` controls new Code diagram creation. Use `none` during the rollback window, comma-separated space UUIDs for a pilot and `*` (default) for general availability. The setting applies to saves, proposals and approval. It leaves viewing, imports, existing content and local folder editing available. It is not a general write freeze.
- A legacy binary can ignore newer companion documents or reject flows containing L4. Keep writes paused while validating a release and use the exact matched backup if newer formats have been saved.

## Engineering integrity

The offline check parses stored records, checks their identity and revision, validates dependency cycles and checks snapshot keys and per-source hashes for new releases. Unreadable records, missing required snapshots and checksum mismatches block the guarded upgrade. Historical version-only releases, missing sources and unresolved foreign keys generate warnings. Review these before cutover. Legacy inline payloads have no original digest to compare against.

The upgrade suite also creates a populated store after validating the old reader. It restores that store separately, compares protected fingerprints, checks permissions and progress, completes an independent review and exercises assistant retrieval with a mock model. The pre-upgrade recovery test remains separate.

## Read-only rehearsal

Work in isolated staging. Disable outbound mail, webhooks and other integrations and restrict access to the restored data. Restore a consistent database and the matching workspace folders into empty storage. Preserve encryption keys and deployment configuration separately. Never point a staging writer at the live database or volume.

The CLI uses `OMNIDOCS_SERVICE_DATA` (defaults to `.service-data`) and the service database settings. For SQLite select `OMNIDOCS_DATABASE_ENGINE=sqlite` and provide an existing `metadata.sqlite`. For PostgreSQL configure the connection through a protected environment and use a read-only role with visibility into all relevant tables. The command does not start the service or run migrations.

```sh
umask 077
npm run --silent compat:check > before.json
# After upgrading the same frozen copy, before allowing user writes
npm run --silent compat:check -- --compare before.json > after.json
```

With a built Compose backend and running database, `./omnidocs check` runs the inspector from that image. To test a candidate reader before rollout use the candidate build in staging. Keep reports private. They contain table fingerprints and may include opaque record IDs. The inspector reads every history version and pending proposal, so allow time and memory for the largest space. Compare only reports produced by the same checker against a quiescent dataset.

A nonzero exit blocks deployment. Check the reported table and one-based row in its key order. Preserve the original records and resolve the reader or migration issue on a copy. Existing missing links or legacy scopes are warnings. Inspect them before rollout. The check covers snapshot hashes, model parsing, pending proposal replay, page versions, page ancestry, private drafts, collaborative documents and step decoding. It checks data preservation for the tables listed in `server/service/compatibility.ts` and Markdown seeds for spaces without snapshots. It does not contact external links, reconstruct every collaborative editing session or test each user's effective permissions. Test those paths with representative accounts in staging.

## Compose release and rollback

1. Confirm the tested source revision, record the old image digests and secure the original configuration, secrets and certificates. Check free disk space and backup retention. Stop all additional writers and arrange a maintenance window. Take an independent backup and prove it restores on isolated infrastructure.
2. Run `./omnidocs update` from the release directory. It builds first, stops the backend, captures a custom PostgreSQL dump plus workspace archive and checks the archive lists and checksums. The private backup path is printed. Copy it to protected off-host storage. The update does not prune old backups.
3. The candidate runs the preflight, migration and second inspection under one database transaction. Any protected data or warning change aborts it. On a backup failure or an explicitly rejected upgrade the wrapper attempts to restart a previously running backend. An uncertain migration outcome leaves the backend stopped for inspection. After commit, a failed health check requires operator review.
4. Before reopening writes, run `./omnidocs status` and `./omnidocs check`. Confirm page and diagram links, a restricted page, a shared draft, an outstanding review and historical previews. Compare counts and warnings against staging expectations. Enable pilot writes only after the release decision.
5. For rollback, stop writers first and retain a separate copy of the failed state. Starting the new backend can re-encrypt MFA and queued mail immediately. If only the additive database upgrade ran, the new backend has never started and no new-format writes occurred, redeploy the pinned previous binaries using the existing database after confirming staging compatibility. Otherwise restore the pre-update dump and workspace archive into **fresh isolated storage**, verify the previous release against it, then switch the service to that pair. Reconcile all writes since the backup before cutover. Restoring an older backup can discard those writes.
6. The existing `./omnidocs restore BACKUP_DIR` is an explicitly confirmed, in-place operation. It takes an encrypted safety backup, replaces data and revokes sessions, pending invitations, authentication tokens and share links. PostgreSQL restore with `--clean` can leave later objects absent from the archive. Prefer a clean recovery target for cross-version rollback.

The additional backup and comparison steps are part of `./omnidocs update`. Direct process startup, `docker compose up`, `./omnidocs run` and SQLite startup still use the normal transactional bootstrap. For SQLite, stop the service before copying the entire data directory, including any WAL files, and verify recovery on another copy.

## Release checks for maintainers

Run `npm test`, `npm run build`, `npm run test:upgrade` and `npm run test:upgrade:postgres`. Upgrade tests need the pinned Git object and installed dependencies. PostgreSQL tests require matching local server and client tools, an unprivileged user and permission to start a temporary loopback cluster. The tests use synthetic content, run the old source with the checkout's installed dependencies, rehearse opening unchanged data with the old reader, publish an existing draft and approve an existing proposal in the candidate, then verify a separate restore with the old source.

Append ordered steps to `migrations` in `server/service/database.ts`. Preserve the baseline bootstrap and existing IDs and names. The current protection compares all columns of protected tables. For a future additive column, explicitly define the compatible projection of pre-existing fields, verify defaults separately and test rollback. Any intentional data conversion needs a reviewed migration, preserved source, deterministic verification and a tested recovery path.

## Convert a backup without replacing a running service

Run this from the new checkout on a trusted host. Supply a trusted OmniDocs directory containing `backup.odenc` or the matching legacy database.dump, workspaces.tar.gz and SHA256SUMS. See [key custody and restore](SECURITY-OPERATIONS.md) before conversion. A PostgreSQL dump can execute arbitrary SQL. Checksums check integrity only. Keep the backup, configuration, encryption keys and reports private.

```sh
./omnidocs migrate-backup /absolute/path/to/omnidocs-backup
```

The command creates a new directory under `backups/omnidocs-migrated-*` or `OMNIDOCS_BACKUP_DIR`. It never calls Compose or restores to the active service. The default Docker build needs network access to install dependencies. Only application sources are sent to the build. Conversion runs in a disposable container with networking disabled. Use a trusted local Docker daemon. Allow disk for two restored databases and several copies of the dump.

On a trusted, isolated, non-root host with the project's npm dependencies installed, Node 24, Python 3, Bash, sha256sum and PostgreSQL 18 tools in PATH, the same conversion can run without Docker.

```sh
OMNIDOCS_MIGRATION_NATIVE=1 ./omnidocs migrate-backup /absolute/path/to/omnidocs-backup
```

Both paths check the input checksum manifest, validate workspace archive paths, restore into a temporary PostgreSQL cluster on a private socket, check the old data, migrate, dump and restore again. The command compares protected table fingerprints, findings and schema version before publishing the new directory. Workspace archive bytes are copied unchanged. Migration 2 adds `engineering_records` and `engineering_personal`. Migration 3 adds `engineering_snapshots` for new release payloads. Older inline snapshots and positional operation links are read without rewriting stored records. Older binaries cannot read the separate release payloads. Use the matched pre-upgrade backup for rollback after new writes and reconcile those writes before switching traffic. Existing pages stay published. Teams, owners, approvals, assignments, secrets and deployment state are never inferred from old text.

For a cutover, pause writes before the final backup and keep writes paused through verification. An earlier conversion excludes later edits. Deploy the new binaries in an isolated target with matching keys and outbound integrations disabled. After checking the target, run `./omnidocs restore /absolute/path/to/omnidocs-migrated-...` there, confirm the replacement, run `./omnidocs check` and follow the validation steps above before switching traffic. Keep the original unchanged. Do not copy the older snapshot over newer live work.
