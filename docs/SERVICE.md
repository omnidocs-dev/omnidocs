# OmniDocs service

The local editor and portable HTML remain available. Service mode adds authenticated accounts, verified email, an Organization → Project → Space hierarchy, invitations, inherited access, revocable read-only links, and a separate Markdown revision history for each space. Existing local folders are never automatically assigned to an account or exposed by service mode.

## Personal mode with SQLite

Requires Node 22.14 or newer. Install dependencies with `npm ci` on the first run.

```sh
npm run service:local
```

The personal launcher uses the same API and frontend as production. It opens a loopback address, chooses a free port starting at 4174, and uses SQLite at `.service-data/metadata.sqlite`. Docker and PostgreSQL are unnecessary. On macOS, you can double-click `Start OmniDocs Service.command` after installing dependencies.

On the first run, the terminal shows an administrator login for `/admin/` and an activated personal member login for the home page. Save both generated passwords in your password manager. Later starts preserve the accounts and their passwords. If the database already has an administrator, it keeps that account and prints only newly created credentials. Only password hashes go into SQLite.

Personal mode keeps signup, access control, sharing, editing and revision history. Email goes into the local development mailbox at `.service-data/development-mail/`. Production uses its configured HTTPS and mail delivery.

For frontend development, use `npm run service:dev`, then open **http://127.0.0.1:5173**. The Vite proxy forwards `/api` to 4174; authentication Origin checks use the frontend URL. Use the configured hostname consistently.

The built HTML file is an offline workspace snapshot, not the hosted account system. Use the server URL for accounts and shared links.

## Member profile

Choose **Profile** in the dashboard header or visit `/#/profile` while signed in. Members can change their display name. Email, sign-in method and join date are read-only. Renaming a member leaves existing authorship history and permissions intact.

For password sign-in, enter the current password and confirm a different 12–128 character password. OmniDocs renews the current session, signs out other sessions and invalidates outstanding recovery links. A notice is queued when mail is configured. SSO-only accounts manage credentials through ZITADEL. If an account has both sign-in methods, use password sign-in to change the local password. Sessions created before the upgrade for a linked account may require a new password sign-in.

## Sign in with ZITADEL

For separate organization sign-in links and scoped Jira, Git and infrastructure connections, see [Tenant integrations](TENANT-INTEGRATIONS.md). The settings below apply to the default sign-in page.

1. In the ZITADEL Console, open your project and create a **Web** application using the **PKCE** authentication method. Register the redirect URI shown in OmniDocs under **Admin → Settings → ZITADEL SSO**. For example, use `https://docs.example.com/api/auth/zitadel/callback` for a hosted service. For personal mode, use the exact address printed by the launcher, such as `http://127.0.0.1:4174/api/auth/zitadel/callback`, and enable Development Mode for that application in ZITADEL. Use the exact scheme, host, and port when opening OmniDocs.
2. Under **Admin → Settings → ZITADEL SSO**, enter the ZITADEL instance's HTTPS origin and the application's Client ID. Click **Save ZITADEL settings**. OmniDocs saves these values in its database. Changing either value disables SSO until you enable it again.
3. Open **Admin → Settings → ZITADEL SSO** and click **Enable ZITADEL SSO**. Open the member sign-in page and choose **Login with SSO**. The server needs HTTPS access to your ZITADEL instance.

To restrict SSO, enter client IPv4 or IPv6 addresses or CIDRs in **Allowed client IPs or CIDRs**, one per line. Save to apply immediately. On deployments without configured [organization SSO](TENANT-INTEGRATIONS.md), matching users with platform SSO enabled opening `/#/login` go directly to ZITADEL. Outside the allowed networks the platform SSO button is hidden. When organization SSO is configured, the login page checks the email domain and client network before redirecting to a unique organization match. Leaving the list empty restores the optional SSO button for everyone. Changing the list cancels pending SSO flows and leaves existing sessions active. Admin sign-in is independent.

Behind a WAF, enter the client addresses seen by the WAF. Configure the WAF to overwrite `X-Forwarded-For` with the client IP and restrict access to the backend port to trusted proxies. The server checks access at both redirect and callback.

SSO is disabled by default. On the first successful sign-in with a verified ZITADEL email, OmniDocs links the matching active member account or creates a verified member account without a password. The new account is bound to the ZITADEL identity and follows the access rules for ordinary members. The registration mode controls password signups. SSO uses ZITADEL email verification to activate new members. Use a ZITADEL instance whose email verification you trust. Administrators continue to use the separate `/admin/` sign-in. **Disable ZITADEL SSO** blocks new and in-progress SSO sign-ins. Existing OmniDocs sessions remain active until sign-out, expiration, or revocation in **Admin → Users**.

When diagnosing a sign-in failure, run `./omnidocs logs -f backend` on the deployment server or watch the terminal running the local service. Reproduce the sign-in and look for `sso.failed`. The `flowId` links the start and callback logs. The `stage` and `reason` identify where the attempt stopped. A trace that ends at `redirect_to_provider` shows that OmniDocs logged the outbound redirect and received no matching callback.

## Accounts and administrator access

- Users can open `/#/login`, `/#/register` and `/#/forgot` on the service URL. Public registration creates a standard account.
- Open `/admin/` from an approved management IP or VPN. On the first HTTPS sign-in, use the password and CAPTCHA to open authenticator setup. Confirm the six-digit code to unlock the dashboard. Later sign-ins also require an authenticator code. In **Admin → Settings → Authenticator**, enter a fresh code from your current authenticator to start a replacement. Overview shows account status, organization, project and workspace totals, and recent activity.
- In **Users**, search and filter accounts. An account page shows owned resources, access grants, active sessions and recent actions. Administrators can edit the display name, suspend or reactivate the account, sign it out and manage existing Viewer or Editor grants.
- In **Resources**, search by title or owner and filter by type or status. Edit names and descriptions, or archive and restore resources. An archived resource and its descendants pause regular access, including share links. Restoring reevaluates the existing membership and link rules. Archived resources count against the owner's plan.
- **Activity** lists recorded account, workspace, review and administrator actions with pagination and a source filter. Account suspension prevents sign-in and revokes sessions. Resource archival controls document and link access separately.
- The site administrator is a record in `users` with the `admin` role. Password verification uses the same salted scrypt format as member accounts. During initial setup, enter a password of 16–128 characters or create the account after startup with `./omnidocs admin rotate-password`. The administrator has a separate privileged session bound to the user ID.
- The administrator uses a separate session scoped to `/admin/`. The public account flow uses email and a separate cookie. Rotating the administrator password or authenticator key invalidates existing administrator sessions.

Open **Admin → Settings** to choose how new accounts activate. **Email verification** sends a link through the configured transport. **Administrator approval** leaves each request pending until an administrator opens **Users**, selects the account, and clicks **Approve account**. When mail is enabled, approval queues a one-time link. Otherwise, give the link privately to the account owner. **Automatic activation** is available for direct loopback deployments and lets users choose a password at registration. Accounts created this way must prove email ownership before they can sign in after moving the service to a public URL. In SSH preview mode, email delivery is optional. Without an email transport, use administrator approval or automatic activation.

User registration and both password sign-in forms start without CAPTCHA. A failed attempt requires a self-hosted image CAPTCHA for retries from the same IP and form for up to 15 minutes. Each challenge expires after three minutes and is single-use. User sign-in limits attempts by client IP, email and their combination. Administrator sign-in limits attempts both per IP and across the instance. Attempt limits are stored in the database and apply to all API clients.

To open the administrator panel directly, run the local launcher with `-- --admin`. Enter the credentials shown on first setup. The legacy `service:admin` launcher still accepts a custom initial password in an interactive terminal.

```sh
npm run service:local -- --admin
```

## SMTP delivery

1. Open **Admin → Mail** over HTTPS or a trusted local connection. Enter the SMTP host, port, encryption, sender name and sender email. Use the username and password from your provider. Leave both blank only for a relay that accepts unauthenticated submissions.
   If the relay uses a private IP and a DNS certificate, keep the IP in **Host** and enter the certificate's DNS name in **TLS Server Name (SNI)**. For example, connect to `192.0.2.10` and verify `mail.example.com`. This name identifies the TLS server without changing the connection address. Use a concrete DNS name without a URL, port or wildcard. Leave it empty to use the normal host checks. Re-enter the SMTP password when changing or clearing this name. Both STARTTLS and implicit TLS still require a trusted certificate.
2. Select STARTTLS (usually port 587) or TLS (usually 465). Leave SMTP off while setting up a new server and select **Save mail settings**.
3. Enter a test recipient and click **Send test email**. The test uses the saved SMTP settings. Check the recipient mailbox for delivery. Server acceptance alone does not confirm inbox placement.
4. Choose **Use SMTP** and save. Under **Admin → Settings**, choose **Email verification** for automatic registration links or **Administrator approval** for manual review.
5. Expand **Default messages** to inspect the subjects and example bodies. Messages use the configured public service URL. Recipients need to be able to open that address.

Under **Admin → Mail → Mail diagnostics**, select **Enable debug for 15 minutes**. The server stores an absolute deadline for all outgoing mail. Refreshing the page does not extend it. To end the window early choose **Stop debugging**. Start and stop actions appear in administrator activity. For multiple workers, a send already in progress on another worker can finish tracing until its original deadline.

Follow the backend while reproducing the problem. A test uses saved SMTP settings. Reproduce the original queued action to investigate webhook delivery.

```sh
./omnidocs logs -f backend | grep -E 'mail[.](debug|delivery_failed|test_failed|queue_failed)'
```

Group `mail.debug` events by `mailId` and `attempt`. Read `stage`, `stepMs` and `elapsedMs` in order. A last command of STARTTLS points to encryption negotiation. AUTH with 535 points to credentials or provider policy. RCPT TO with 550 indicates rejection at the recipient step. Webhook failures include HTTP status when available. Acceptance confirms transport handoff only. The trace omits message content, addresses, credentials and raw server replies. Expiry stops new debug output. Existing log entries follow backend retention.

Enabled SMTP takes priority over development mail and the optional webhook. Failed deliveries retry through the outbox. Disabling SMTP restores the method shown in the delivery selector. Without a configured delivery method, hosted registration uses administrator approval.

Verification and approval links last 24 hours. Password reset links last one hour. Members receive confirmation after activation and password reset. Invitations and restricted share links go to the specified addresses. Public links do not generate mail. Review requests go to eligible reviewers, excluding the author. Authors receive feedback and publication notifications if they still have editing access.

In **Admin → Users**, open a member and select **Resend activation link** for an unverified account. With manual approval, first select **Approve account**. Under **Pending invitations**, select **Resend invite link** next to a resource. Resending keeps the original expiry if the link is valid. Expired links are replaced automatically. Older activation links created before this feature are replaced on first resend. Cancelled or accepted invitations cannot be resent.

**Admin → Mail → Recent emails** shows the last 50 messages over 30 days. Open a member in **Users** for their history. Check the transport status, attempt count, next retry time and SMTP message ID. “Accepted by SMTP” means the server accepted the message for delivery. Inbox placement requires separate confirmation. The history omits message bodies and tokens.

Approval and resend actions show the exact link, expiry and live status. Use **Copy link** before dismissing the result or leaving the page. Resource owners can also copy the invitation link after inviting someone. Password reset links are sent only to the account owner.

The service encrypts the saved SMTP password with a key stored in `.smtp-key` in the service data directory. Protect and back up this file alongside the database. Leave the password blank to reuse it for the same server, port, encryption and username. Re-enter it when changing any of those fields. The administrator API returns only whether a password exists.

## Structure and permissions

- Any verified user can create their own organizations.
- New accounts and existing accounts without an assignment use Free. In **Admin → Plans**, select **New plan** or **Edit**. Leave a limit blank for unlimited capacity or enter zero to disable creation of that resource. Editing a plan updates all its members.
- In **Admin → Users**, open a member, choose **Account plan**, check usage against the proposed limits and select **Save plan**. The server applies the change immediately. Refresh the member dashboard to see updated limits.
- Limits count owned resources across all projects, including archived resources. Invited members do not consume their own quota for shared resources. At a limit, members cannot create more of that kind. Above any limit, all resource creation and workspace imports stop. Existing resources retain their access and editing permissions.
- Owners create projects inside an organization and independent spaces inside a project. Every space starts with the supported canonical Markdown architecture structure and empty containers view.
- An owner can invite an exact email as `viewer` or `editor`, at any of the three levels. The invited user must verify that email and explicitly accept the invitation; invitations expire in seven days.
- Parent grants apply to all current and future descendants. Effective access is the strongest active direct/inherited grant. A child viewer grant cannot downgrade a parent editor grant.
- Only owners manage members, invitations and links. Editors change architecture documents; viewers read them.
- Access screens show direct and inherited grants. Inherited grants must be revoked at their source. Removing a parent grant does not remove independent child grants.
- A space link is always read only. Public links require possession of the URL. Restricted links additionally require a signed-in, verified account whose exact normalized email is listed on that link. They do not create membership or allow editing.
- Links expire after 1–365 days and can be revoked earlier. Copy a newly created link immediately; only its hash is retained, so an old URL cannot be reconstructed from the access screen.
- Read access covers the entire space: its diagrams, Markdown sources, model properties and payload documentation. Readers can copy visible content. Share a separate sanitized space when less information should be visible.

Each request rechecks the session and effective permissions. The service does not mount the unauthenticated local APIs or the local global file-event broadcast. The editor refreshes an open service workspace periodically while not editing. Revision conflicts return HTTP 409 instead of overwriting another writer's changes. An in-flight refresh cannot overwrite an active editing session.

### Initial account plans

| Plan | Organizations | Projects | Workspaces |
| --- | ---: | ---: | ---: |
| Free | 1 | 2 | 3 |
| Basic | 3 | 10 | 20 |
| Pro | 10 | 50 | 100 |
| Enterprise | Unlimited | Unlimited | Unlimited |
| Custom | 1 | 2 | 3 |

The service creates these plans once. Restarting preserves edited limits and member assignments.

## Import and export a workspace

- Open a project you own and select **Import workspace**. Choose an existing Markdown folder or a downloaded `.omnidocs.json` export. OmniDocs validates the documents and shows the result before creating a workspace. Imports count toward the owner's workspace limit.
- Only the account that created the space can export the workspace or model JSON in hosted mode. Invitations, ownership of a parent project and share links do not grant export access. Open your workspace in the editor and select **Export workspace**. The download contains its current published Markdown documents and relative paths, including saved diagram layouts and any Structurizr sources stored in Markdown. The existing model JSON download serves diagram model consumers.
- Import creates an independent workspace and records the imported documents as its first version. The export format carries workspace documents and metadata. Access grants, invitation links, pending drafts and earlier history are outside the exported snapshot. The transfer limit is 2,000 Markdown files and 10 MiB.

## Daily activity email

The service mail worker checks for a report every minute. At 08:00 Tehran time it queues one Persian email per verified creator summarizing the previous calendar day across their active spaces. It skips days without activity and suspended accounts. After downtime it considers the most recent due report. The daily checkpoint and messages are stored in the same database transaction.

Each space shows counts and up to 20 recent changes, including published architecture, diagram layouts, reviews, published pages, comments and changes to access. Private drafts and comment bodies stay out of email. Configure SMTP or the email webhook for delivery. Webhook adapters should send the HTML alternative with the plain text fallback.

## Change history and review

- Open **History** inside a space. Use the arrows to move between entries and **Before** or **After** to preview a snapshot on the canvas. The change tree shows affected views, elements, relationships, layout, and Markdown files with previous and new values. Added, updated, and removed items have distinct canvas highlights. Elements that were removed appear in **Before**.
- By default, editors can publish changes directly or submit them for review. A space owner can enable **Require review before publishing** and designate reviewers by email under **History → Review settings**. A designated reviewer also needs editor access to the space. Owners can review by default. An author needs a different reviewer to approve their own request.
- Submit from **Edit workspace → Review & submit**. The reviewer can comment, request changes, or approve and publish. Members with viewer access can browse published history. Public and email-restricted share links show the current published documents.
- If another version publishes during review, approval waits for the author to update the request against the latest version. The server checks for overlapping edits. Layout-only saves are recorded separately and publish immediately.

## Storage

The default transactional SQLite database at `<data>/metadata.sqlite` stores published Markdown snapshots, review requests and history events. The service captures the first snapshot from the space folder under `<data>/workspaces/<space UUID>/` on the first history visit, proposal or save. Subsequent hosted reads use published snapshots in the database. The local folder editor continues to save directly to Markdown. Any history from before the first snapshot is outside the service timeline.

This default is intended for a single service instance on persistent local storage. Do not run separate SQLite instances against independently copied volumes. Back up the metadata database consistently (including pending WAL, or with SQLite's backup facility) and the workspace folders together, and verify restores.

A PostgreSQL adapter is implemented in `server/service/database.ts` using the locked Postgres.js dependency. It is selected by `DATABASE_URL` or by the Docker Compose database settings. The adapter uses bound parameters and an advisory transaction lock. Workspace seed folders still need persistent storage alongside the database.

```sh
DATABASE_URL='postgresql://USER:PASSWORD@HOST/DATABASE' npm run service
```

The Docker Compose stack uses one backend instance. PostgreSQL execution needs a deployment smoke test. Test backup restoration and shared-volume behavior before using multiple replicas. The migration ledger records ordered schema changes. Follow the [compatibility and recovery guide](COMPATIBILITY.md) before releases.

## Public deployment configuration

### Docker Compose on the deployment server

`compose.yaml` runs the React build in Caddy, the Express API in Node, and PostgreSQL 18 in separate services. Only the frontend port is published. The default bind address is loopback. For public deployment, configure the actual domain, listener and HTTPS port. Use a browser-trusted certificate and keep the backend and database ports private. If you place another proxy in front of Caddy, keep administrator access on a direct management path or configure and verify real client IP handling before allowing that proxy to reach the admin routes.

For manual transfer, copy `omnidocs-compose.tar.gz` to the server and extract it into the deployment directory. Setup generates the bundled database password in the private `.env` and offers an optional email webhook. If you enter an initial administrator password, setup stages a scrypt hash until the account is created in PostgreSQL. Keep the existing `.env` when replacing the code for a later deployment.

```sh
cd /opt/omnidocs
tar -xzf /path/to/omnidocs-compose.tar.gz
./omnidocs setup
./omnidocs update
./omnidocs status
```

Alternatively, run this from the local checkout to copy source and deploy:

```sh
bash scripts/deploy-compose.sh operator@docs-server.example
```

The deploy script opens setup on the server when configuration is incomplete. Subsequent uploads preserve the server configuration and named volumes. Use `./omnidocs admin status` to check whether the administrator account exists. Import local data separately when needed.

On the server, check the three health states and the private CA certificate:

```sh
cd /opt/omnidocs
docker compose ps
docker compose exec -T frontend cat /data/caddy/pki/authorities/local/root.crt
```

Use the trusted frontend URL for `/api/health`, the regular sign-in flow and `/admin/`. Back up PostgreSQL with `pg_dump` and the workspace volume separately. Preserve Caddy's data volume if LAN devices trust its internal CA.

If Compose reports an unhealthy backend, check `docker compose ps -a` and `docker compose logs --tail=80 backend` from `/opt/omnidocs`. The SSH deployment script prints this information when startup fails.

Frontend health checks use the internal HTTP proxy path. Verify TLS on the published frontend port with a client that trusts the configured CA. Caddy uses the configured site host to select the certificate when a client connects by IP without SNI.

### HTTPS through a CDN with an HTTP origin

Choose option 4 in `./omnidocs setup` and run `./omnidocs update`. The CDN can run with its own WAF disabled. Terminate HTTPS at the CDN for `OMNIDOCS_WAF_DOMAIN` and forward every path to port 8417 over a private network or encrypted tunnel. Plain HTTP does not protect data between the CDN and origin. Restrict inbound TCP 8417 to the CDN and keep DNS pointing to the CDN.

Set `OMNIDOCS_WAF_NETWORKS` to the trusted CDN source addresses as seen by the backend. Set `OMNISHIELD_CDN_HEADER` to a header the CDN overwrites with one client IP on every request. Supported headers include X-Forwarded-For, CF-Connecting-IP, X-Real-IP and True-Client-IP. Preserve the public Host and browser Origin. Disable caching for /api/ and /admin/. Use client addresses for `OMNIDOCS_ADMIN_NETWORKS`. Update SSO callbacks to match the public domain.

### OmniShield

The Docker backend runs Coraza with OWASP CRS on 4174 and keeps the application on loopback port 4175. For direct HTTPS choose option 1 with a public domain, DNS pointing to Caddy and reachable port 443. Caddy manages the certificate. Both setups keep the same API policies.

Review successful request and response shapes in Admin → Security before approving them. Learning records structure without drift alerts. Monitor reports differences. Enforce blocks explicit contract violations and selected sensitive response fields. Strict also rejects unapproved request shapes and read responses after approval. Changes after writes are reported to avoid retrying committed operations. Gateway rules run independently. Rich documents and signed webhook bodies use application validation.

`OMNISHIELD_MODE` defaults to enforce. Learning and monitor put gateway rules into detection mode. Existing route policies persist in the data volume in `.omnishield-v1.json`. This file is intended for a single backend instance. Each route keeps up to 24 distinct successful shape pairs and one previous policy. Avoid enabling strict checks until different roles and optional fields are represented. Review the operation inventory in `docs/omnishield.openapi.json`. Run `npm run shield:generate` after changing a handler, review the generated OpenAPI and wire definitions, then run `npm run build`, `npm run shield:calibrate` and `npm run shield:verify`. Rebuild before releasing new calibration data. CI compares the extracted contracts, operation inventory and synthetic test evidence. Only test route templates, status categories and validation results are used for calibration. No live traffic becomes an approved baseline automatically.

**Coverage** separates successful test responses and 4xx cases from live observations and administrator approvals. Contracts combine inferred TypeScript shapes with explicit schemas. Free-form content, maps and unknown nested values remain open. The application checks business rules, permissions and webhook signatures. Enforce screens body shapes, repeated query values, JSON error envelopes and successful read responses. Unexpected path or query formats are observed and passed to the application in Enforce. Strict rejects request deviations. Transport checks on callbacks and webhooks record status and media type after delivery. Review false positives across roles before tightening any policy.

**Client IP** reports the current dashboard connection and the configuration emitted by the gateway. For direct LAN access the TCP peer is authoritative. In direct HTTPS mode only isolated Caddy should reach the backend. In CDN mode restrict origin access and select a header that the trusted edge replaces. For multiple providers, configure the following example with actual egress ranges and verified header names.

```dotenv
OMNIDOCS_WAF_NETWORKS=192.0.2.0/24 2001:db8:1::/48
OMNISHIELD_CDN_HEADER=X-Forwarded-For
OMNISHIELD_PROXY_PROFILES=192.0.2.0/25=CF-Connecting-IP+X-Forwarded-For 2001:db8:1::/48=Forwarded
```

The most specific matching profile wins. Each profile must fit inside the trusted networks. A plus sign requires agreement. Missing, duplicate or conflicting selected headers fail closed. For Forwarded and X-Forwarded-For, the gateway walks up to 16 hops from right to left until the first address outside trusted ranges. Only configure trusted infrastructure ranges. Keep the HTTP origin on a protected network. Recreate the backend after changes and compare Client IP with the expected address before relying on IP blocks.

### Investigating gateway events

Set `OMNISHIELD_BLOCK_MINUTES` to an integer from 1 to 1440 (default 15). The gateway refuses repository, secret and backup paths immediately. Three CRS rejections in a one-minute window also block the verified source address. Loopback is excluded from automatic IP bans. A block returns 429 with Retry-After on subsequent requests. Release an address in Admin → Security → Blocked IPs. Active restrictions are stored in `.omnishield-blocks.json` on the single backend volume. The in-memory limit is 4096 active addresses. The short rejection counters restart with the process. Use a protected origin and a CDN client header that the trusted edge overwrites.

To check the request path without banning your address, request `/.well-known/omnishield-check`. Expect 403, X-OmniShield-Rule OD-100 and a request ID. This is a gateway diagnostic, independent of the Coraza blocking threshold. Verify Coraza separately with a harmless unsupported media type in a test instance.

The rule inventory is read from Coraza at startup. The configured Caddy version is reported only when a direct Caddy connection supplies it. The last 100 events include network metadata, time and redacted structure for eligible JSON up to 4096 bytes. Do not send secrets in paths or user agents. Restrict the administrator network and data volume. [IP Geolocation by DB-IP](https://db-ip.com) uses a local December 2026 snapshot. See deploy/shield/NOTICE.md for licensing and update instructions.

### HTTP on a trusted LAN

Run `./omnidocs setup`, choose **3**, enter the server’s private IPv4 address and list the administrator workstation IPs or VPN CIDRs. Run `./omnidocs update`. The backend serves the UI and API on `0.0.0.0:8417`. Open the exact configured URL, for example `http://192.168.1.10:8417`, so login and sharing links work. Without email delivery, registration requires administrator approval.

HTTP sends credentials and session cookies without encryption. Publishing on all IPv4 interfaces includes any public interfaces. Restrict TCP 8417 to trusted clients at the network boundary before starting this mode. Use HTTPS for public access.

### Preview over SSH without Caddy

Copy `compose.direct.yaml` next to `compose.yaml` on the server. The existing backend image serves both React and the API in this mode. The preview binds to the server's loopback interface and uses the existing PostgreSQL service and data volumes.

On the client, open an SSH session that forwards the preview port:

```sh
ssh -o ExitOnForwardFailure=yes -L 127.0.0.1:8417:127.0.0.1:8417 operator@docs-server.example
```

In that SSH session, start the preview:

```sh
cd /opt/omnidocs
docker compose -f compose.yaml -f compose.direct.yaml up -d --no-build --wait backend database
docker compose stop frontend
```

Keep the SSH session open and visit `http://127.0.0.1:8417` or `http://127.0.0.1:8417/admin/` in the browser. Verification and sharing links created in this mode use the tunneled URL. To return to the HTTPS deployment, run `docker compose up -d --wait` with the base configuration.

### Running behind an existing reverse proxy

```sh
export OMNIDOCS_PUBLIC_URL='https://docs.example.com'
export OMNIDOCS_SERVICE_DATA='/var/lib/omnidocs'
export OMNIDOCS_MAIL_WEBHOOK='https://mail-adapter.example.com/send'
export OMNIDOCS_MAIL_TOKEN='configure-on-the-server'
npm run build
npm run service
```

Serve frontend and API under the same HTTPS origin through a reverse proxy. The default backend binding is `127.0.0.1:4174`; configure `OMNIDOCS_HOST` explicitly for container networking. Keep the storage directory outside the web root. Do not set `OMNIDOCS_DEV_MAIL` for a public deployment.

The configured mail endpoint receives a JSON `POST` containing `{to, subject, text}` and an optional `html` alternative for daily reports, with an optional Bearer authorization token. Configure it to deliver verification, reset and invitation emails through your mail provider. Return a successful HTTP status only after accepting delivery. Use HTTPS for the webhook. The transport rejects redirects and times out after 15 seconds. The service retries queued messages with backoff and deletes them after delivery or expiry. Monitor the backend events `mail.delivery_failed` and `mail.queue_failed`.

To forward security and delivery warnings, set `OMNIDOCS_SECURITY_ALERT_WEBHOOK` to an HTTPS endpoint and optionally set `OMNIDOCS_SECURITY_ALERT_TOKEN`. Each warning type sends at most once per five minutes per backend instance. Payloads include the time, event, route template, and optional status. The backend logs each event as JSON, and Compose rotates the backend logs.

Sessions use opaque random tokens stored as hashes, HttpOnly/SameSite cookies, and Secure cookies for an HTTPS public URL. Writes validate the exact configured Origin and session CSRF token. Passwords use salted scrypt. Activation and reset links expire, are single-use, and revoke existing sessions. The activation link lets the mailbox owner set the first valid password. Authentication attempts are rate limited in the metadata database. Ownership and permission decisions are made in the API, regardless of frontend controls.

PostgreSQL serializes hierarchy and access changes and coordinates workspace writes per space. Password derivation and import validation run outside those locks. The service enforces resource quotas, limits JSON bodies, and logs access changes, unexpected API errors, and administrator sign-in outcomes. Load, delivery, recovery and deployment-specific proxy tests remain part of releasing it for public traffic. Live collaborative merging, billing, account deletion and ownership transfer are not implemented in this first service iteration.

## Management commands

Run `./omnidocs` on the deployment server from the extracted project directory. The setup wizard saves the selected access mode in `.env`. Override it for an individual command with `--direct` or `--https`.

The wizard also asks for the administrator username and password, the management IPs or VPN CIDRs, an optional HTTPS mail webhook and token, and the PostgreSQL mode. Rerunning setup preserves the database administrator password. Use `./omnidocs admin rotate-password` to set a replacement. The wizard displays a summary before saving. For external PostgreSQL, prepare a database for OmniDocs and enter its connection URL when prompted. The external service must be reachable from Docker. The backend validates the connection and runs migrations when it starts. Switching databases changes the connection and requires a separate data migration if you want to carry over existing data.

| Command | Action |
| --- | --- |
| `./omnidocs setup` | Configure the address, initial administrator, email delivery and database in `.env`. |
| `./omnidocs run` | Start existing images and wait for the health checks. |
| `./omnidocs stop` | Stop the containers. Their data stays in the volumes. |
| `./omnidocs backup` | Save an encrypted PostgreSQL and workspace archive in a private directory under `backups/`. |
| `./omnidocs check` | Inspect an existing database and workspace seeds using the built backend image, without migrating. |
| `./omnidocs update` | Build, stop the backend, verify a backup, check and migrate storage, then start the release. Allow a maintenance window and space for each backup. |
| `./omnidocs restore backups/BACKUP_DIR` | Verify checksums, ask for confirmation, take a safety backup and restore the selected backup. |
| `./omnidocs admin status` | Show the administrator username. |
| `./omnidocs admin rotate-password` | Enter a new password privately, update its hash in the database, and revoke existing administrator sessions. |
| `./omnidocs admin rotate-otp` | Replace the authenticator key in the database, show the new key once, and revoke administrator sessions. Use the panel for normal rotation. |
| `./omnidocs logs -f backend` | Follow backend logs. Use `database` or `frontend` for those services. |
| `./omnidocs status` | List containers and their health states. |

Read [security and recovery](SECURITY-OPERATIONS.md) before upgrading. Keep recovery copies of the archive key and backend encryption keys separately.

Backups briefly stop the backend so workspace files and PostgreSQL match. The command restores the previous running state after completion. Set `OMNIDOCS_BACKUP_DIR` to use a different directory. Only restore backups from your own deployment. Preserve the server's private `.env` and Caddy volumes separately if you need to recreate the server configuration or CA.

## Upgrading an HTTPS deployment

After extracting the release, run `./omnidocs setup` and enter the IP or VPN CIDR from which you will administer the service. Keep the management range narrow. Run `./omnidocs update` to build and start the release, then visit `/admin/` to enroll. On upgrade, `./omnidocs update` imports an existing administrator and its effective authenticator into the database. The command clears the bootstrap verifier and legacy authenticator from `.env` after it confirms the account exists. The administrator signs in again after migration. Rotate old passwords or keys if they were shared or remain in a legacy backup. Unset any administrator bootstrap variables exported by the shell after migration.

Verify a regular sign-in, an email activation and reset, administrator access from a permitted network, and denial from a second network. Check HTTPS for the public hostname, verify provider delivery, and run `npm audit` and image scanning from an environment that can reach the advisory feeds. If the previous service was publicly available, review accounts created under the old activation flow and contact affected owners to reset credentials and revoke old access.

## API groups

- `/api/auth/*`: register, login, verification, resend, logout, forgot/reset and current session.
- `/admin/api/*`: isolated administrator sessions and the registered-user directory.
- `/api/tree`, `/api/resources`: authorized hierarchy and resource creation.
- `/api/resources/:id/access`, `/api/resources/:id/invitations`: owner-managed access.
- `/api/invitations`, `/api/invitations/:id/accept`, `/api/memberships/:id`: invitation acceptance and owner revocation.
- `/api/spaces/:id/workspace`, `/api/spaces/:id/edits`: private documents and permission-checked saves.
- `/api/spaces/import`: validates a document bundle and creates a new space in an owned project.
- `/api/spaces/:id/history`: published snapshots, change requests, review events and space review settings.
- `/api/spaces/:id/shares`, `/api/shares/:id`, `/api/share/:token/workspace`: owner-created links and read-only access.

Tests exercise the real Express routes over in-memory HTTP transport and a real temporary SQLite database, including restart persistence, cross-account isolation, inheritance, future descendants, revocation, CSRF, invitation email matching, public/restricted shares, token replay, password reset and rate limiting. Browser QA uses a request bridge to this same Express app when loopback sockets are unavailable; it does not prove real network/HTTPS/mail delivery.


## Startup diagnosis

The server reports successful startup only after its HTTP socket is listening. Port conflicts and permission errors exit nonzero. `service:local` avoids an occupied port and only opens the browser after `/api/mode` returns JSON with `mode: service`. An older local server or a static frontend cannot satisfy this check. The frontend reports the failing API URL/status instead of only showing a generic connection error. `EPERM` when opening a socket is an execution-environment restriction; the launcher must then be run in a terminal allowed to open local ports.

## Landing page analytics

Open **Admin → Analytics**, enable any combination of providers, then choose **Save analytics settings**. Settings are stored in the service database. They take effect on the next landing page load. Each switch can be turned off without clearing its IDs.

| Provider | Required settings | What runs on the public landing page |
| --- | --- | --- |
| Microsoft Clarity | Project ID | Clarity recording and heatmap script |
| Google Analytics 4 | Measurement ID beginning with `G-` | Google tag for page views |
| Matomo | HTTPS installation URL and numeric Site ID | A page view sent to `matomo.php` through the [Tracking HTTP API](https://developer.matomo.org/api-reference/tracking-api) |

Use only public identifiers. A Matomo installation under a subdirectory can use an address such as `https://stats.example.com/matomo/`. The integration does not need API tokens or pasted scripts.

All providers are off by default. Visitors can allow or decline analytics and reopen **Analytics preferences** in the footer. The browser remembers the choice for that provider configuration. Changing an active destination asks visitors again. Leaving a tracked landing page reloads the document to keep recording scripts out of login, admin, shared links and workspace views.

For verification, open the public home page in a new private window, allow analytics and inspect the network requests and the provider dashboard. An external proxy must preserve the application's Content Security Policy on the home page. Browser tracking protection may block requests.

## Organization activity reports

In **Explorer**, select an organization you own and open **Activity reports**. Select a member or click a name to filter both histories. Choose today or the last 7, 30 or 90 calendar days, including today. Day boundaries use UTC. Event timestamps use the browser's local time. Reports refresh every 30 seconds in visible tabs. Each history page shows up to 50 events.

### Sign-ins

- Organization SSO records success and failure for the requested organization. Failures before a verified member can be established appear as **Unidentified**. A rejected request to start organization SSO, including a network denial, can appear as a failed attempt. Entering an email for discovery alone does not count.
- Password sign-ins for a verified account with one active organization are attributed there, including users granted access only to a child project or Space. A failed password attempt records the targeted account. It does not establish who typed the password.
- A successful platform login with multiple organizations counts for the first authorized resource that sends activity within 15 minutes. A scoped SSO login stays with the original organization. Unscoped failures with ambiguous membership, unknown emails, attempts blocked by CAPTCHA or throttling, and identity-provider failures that never return to OmniDocs have no organization entry.
- **All members** includes historical events and unidentified attempts. The member list covers current owners and existing accounts with membership at any level. Totals can exceed the sum of listed members.

### Activity and changes

Only a selected organization, project or Space with access, or an opened private Space, reports activity. An unscoped dashboard, administrative screens, profile and public share links are excluded. The browser reports the resource identifier while the tab is visible and focused. It stops reporting after one minute without interaction. No typed text, key values or pointer positions are sent. Inform members about these reports before enabling the release.

**Online** means a signal arrived in the last 75 seconds. Active time sums intervals of up to 45 seconds between consecutive server signals for one account per organization within a UTC day. Duplicate tabs share this clock. Short visits, inactivity grace periods, network interruptions and client behavior affect the estimate. This is not a timesheet.

Changes count recorded actions, including published architecture versions, layout updates, page publication and management, comments, catalog record saves, reviews and access events. History shows the project, Space and title when available. It excludes draft keystrokes, document bodies and comment text. The publication is attributed to the publishing member, including for shared drafts.

Migration 6 adds daily usage and temporary login attribution. Sign-in attribution and new activity measurements begin on upgrade. Existing versions and audit events with stable user identifiers can appear immediately. Older page edits with only a display name are not assigned retroactively. The 90-day display limit does not delete database history.

## Version retention in service mode

Migration 7 adds history for Catalog items and organization teams, version pins and retention limits. It leaves existing data intact on installation. Before deploying, take and test an independent backup. Old Catalog revisions that were overwritten before this release cannot be reconstructed. The current record becomes the starting point. Existing architecture, Page and Wireframe histories remain available.

The organization's **owner's plan** governs its history, including saves made by invited editors. In **Admin → Plans → Edit**, set the number of versions per item and the retention period in days. An empty field removes that limit. The current version counts as one and is always kept. Existing Basic and Pro subscriptions retain their names and resource quotas.

| Plan | Versions per item | Days |
| --- | ---: | ---: |
| Free | 10 | 30 |
| Basic | 50 | 90 |
| Pro | 200 | 365 |
| Enterprise | Unlimited | Unlimited |
| Custom or new plan without limits | Unlimited | Unlimited |

Each Page and each Catalog record, diagram or organization team has its own budget. Architecture Markdown and layout changes share one sequence per Space. A version is eligible for permanent removal as soon as **either** limit is exceeded. Cleanup runs on publication and on a six-hour interval while the service is running. Lowering a plan or moving an owner to a lower plan can remove older versions on the next cleanup. Raising a limit cannot recover deleted data.

Snapshots dated at or before migration 7 have a **30-day grace period from migration**. Owners should pin important revisions within that window. New revisions are subject to limits immediately. Historical pins, Page versions referenced by comments, architecture request bases and restore sources are protected outside the regular limit. Immutable release bundles and their frozen contents are preserved separately. A release does not keep every unrelated version of its source Space. Audit metadata can outlive a snapshot. Catalog source links and permissions are checked again when reading older snapshots.

- **Architecture → History** lets you select a saved version and a comparison baseline. Use Before and After for the canvas and inspect the change tree. Restoring publishes the selected architecture and layout as a new version. When review is required, restore submits a request instead. An outdated restore request must be recreated against the current head.
- **Pages → History** compares two publications. Edit a copy of the earlier version and publish it when ready. Owners can pin either selection.
- **Catalog, diagrams and organization teams → History** shows who saved each revision and when. Choose From and To to compare fields and linked sources. Restore copies the From revision into a new revision after current access, link and validation checks. A restored review returns to Draft. Organization directory teams are managed from Teams. Wireframe editing also retains its separate draft recovery tool.
- **Organization → Activity reports → Change history** shows version numbers and links to the associated items where available. Pinned versions remain subject to normal access rules.

These limits apply to published content in service mode. They do not rotate database backups, remove release snapshots, or change local editor undo history.
