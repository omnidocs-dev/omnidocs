# Security and recovery

## Protect both kinds of keys

Use the same operating system account for maintenance. Store recovery copies in a separate access-controlled secret manager, away from database dumps and the Git checkout. Test a restore on an isolated host before cutover.

| Purpose | Location | Recovery |
|---|---|---|
| Backup encryption | Host file `$HOME/.config/omnidocs/backup.key` or `OMNIDOCS_BACKUP_KEY_FILE` | First use generates the default 32-byte binary key with private permissions. An explicitly configured file must already exist and be readable only by its owner. Copy it securely to any conversion or restore host. |
| Admin TOTP and queued messages | Backend volume `/data/.security-keys` or the service root's `.security-keys` | Preserve the complete keyring whenever it changes. Restore it to the same location with backend ownership and mode 0600 before starting against an encrypted database. |
| SMTP and legacy personal Jira | `/data/.smtp-key` and `/data/.jira-key` when configured | Preserve separately. New [project and organization integrations](TENANT-INTEGRATIONS.md) use the service keyring. |

The backup archive excludes the above keys. Losing the archive key prevents decryption. Losing the matching service keys can prevent startup or make protected credentials unreadable. A new random key cannot recover old ciphertext. For a multi-instance deployment, provision the same protected keys to every replica before allowing writes.

On the first new backend startup, the service converts existing MFA secrets, pending enrollments and outbox bodies in a database transaction. A successful conversion preserves the authenticator seed. The offline converter cannot perform that step without service keys. **After this startup, use a matching pre-upgrade backup for binary rollback.** Do not run older writers or mail workers against the converted store. The previous binary does not understand encrypted fields.

Run `./omnidocs admin rotate-keys` with the current backend image to take a safety backup and rotate the service keyring. Stop all other replicas first. The operation retains previous keys for earlier restores. Copy the updated keyring to secure storage. For an externally provided `OMNIDOCS_KEYRING_FILE`, use one base64-encoded 32-byte key per line, active first. Prepend the new key, retain prior keys and restart the service. This does not change the backup encryption key or the administrator's authenticator.

## Backups and restore

`./omnidocs backup` and `./omnidocs migrate-backup BACKUP_DIR` produce a private directory containing `backup.odenc`. Both conversion and restore also accept original directories containing `SHA256SUMS`, `database.dump` and `workspaces.tar.gz`. Original archives remain unchanged. Encrypted output uses AES-256-GCM with a fresh HKDF-derived archive key, ordered records and an authenticated end marker. The helper uses Node 18+ or an isolated Node container. Allow disk space on private temporary storage for the decrypted archive, extracted files and safety backup. Check temporary storage after an abrupt host failure.

1. Pause writes, retain the original backup and confirm all recovery keys are available. For cross-host conversion supply the same archive key to both hosts.
2. On trusted isolated storage, disable outbound integrations and mail. Restore the service keys first. Run `./omnidocs restore BACKUP_DIR` with the current checkout and confirm the replacement.
3. Restore signs out users and administrators, invalidates authentication links, pending MFA enrollments and OIDC flows, and revokes pending invitations and shared links. Corresponding queued links are removed. A normal update does not perform this reset. Existing membership grants are restored as of the backup date. Reconcile subsequent revocations, password changes and suspensions before opening access.
4. Verify `./omnidocs check`, login, MFA, restricted pages, the published architecture and the mail queue. Reissue approved invitations and links. Keep the rollback copy until the validation window ends.

## Sharing and AI

The access panel requires an explicit content choice. A diagram link shows the current title, node names, types and relationship labels. Review these visible strings for sensitive data. It omits original source files, other views, descriptions, repository mappings, custom properties and BPMN XML. The diagram is live and recomputes when the published view changes. Existing full-workspace links retain their prior scope. Set `OMNIDOCS_VIEW_ONLY_SHARES=1` to block creation and reading of full links. Revoke old links permanently through Manage access.

The assistant is inactive without a model and URL. For a pilot set `OMNIDOCS_AI_SPACES` to comma-separated approved space UUIDs, `OMNIDOCS_AI_HOSTS` to approved host names including any non-default port, and `OMNIDOCS_AI_EXCLUDE_PAGES` to additional excluded page UUIDs. Use `none` for the space list to disable all. With an existing provider, omitted space settings retain all-space availability. Pages with explicit rules or disabled inheritance and their descendants are excluded from AI retrieval. Ordinary search keeps its existing permissions. Requests record user, space and time in the audit trail without prompt text. Pattern-based masking covers common credentials and addresses but cannot recognize every secret. Only use approved endpoints.

## File-based credentials

The service accepts a path in `VARIABLE_FILE` for the approved settings in `server/service/secret-files.ts`. For example, a Compose override can mount a host-managed secret and supply its path. Save it as `compose.secrets.yaml` next to `compose.yaml` for the wrapper to load automatically. Include it explicitly when calling Docker Compose directly. Remove the corresponding plaintext variable after verifying the file-backed setting. Only the backend needs this token.

```yaml
services:
  backend:
    secrets: [ai_token]
    environment:
      OMNIDOCS_AI_TOKEN_FILE: /run/secrets/ai_token
secrets:
  ai_token:
    file: /etc/omnidocs/ai-token
```

The bundled PostgreSQL container and external database tools have their own connection settings. Do not remove their credentials when migrating the backend. Protect the host environment and Docker administration access. The security workflow requires GitHub Code Scanning support for CodeQL. Review Trivy and npm audit results and update pinned digests through reviewed dependency changes.

## API authorization and request limits

Hosted resource routes check the signed-in member against the requested organization, project or space before invoking the handler. For nested records, resolve the child within the authorized parent and enforce the action's role and any page policy in the handler. Administrative routes require a separate administrator session. Public share links and signed webhooks use their own credentials.

The hosted service shares counters through its database. Each HTTP method and registered route template has a separate one-minute window per client IP. Member routes also count by account across sessions. HEAD shares the GET budget. Changing an object ID or query does not create another bucket. Local Studio uses process-local counters.

| Operation | Base requests per minute |
| --- | ---: |
| Workspace import or export | 10 |
| Registration, verification and password operations | 12 |
| Login | 20 |
| CAPTCHA or SSO redirect | 30 |
| Administrator reads / writes by default | 120 / 30 |
| Search and code index reads | 90 |
| Live editing and activity pulse | 600 |
| Other reads / writes by default | 240 / 60 |

See [the route policy](../server/service/request-limits.ts) for overrides. For shared workspace routes the IP ceiling is five times the base limit, and each user retains the base limit. Additional login, write, mail and provider limits still apply. On HTTP 429 wait for the number of seconds in Retry-After. Monitor rejection rates and database write latency under representative load before tuning these defaults.
