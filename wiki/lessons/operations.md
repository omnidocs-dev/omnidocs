# Manage users and capacity

Use an administrator account on the approved management network. Organization ownership and platform administration are separate roles.

## Activate a member

1. Open **Admin → Settings**. Check whether activation uses email verification or administrator approval.
2. For a pending approval, open **Users** and verify the requested identity before accepting.
3. Open the member and check **Account plan**. Compare usage with the proposed limits. Select **Save plan**, then verify the member dashboard.

## Diagnose a limit

In **Plans**, check each resource limit. A blank limit permits unlimited creation. Zero disables creation. Changes affect every member assigned to that plan. Include archived resources when calculating usage.

## Recover a missing space

In **Resources**, search by owner and check the status of the space, project and organization. Restoring an archived parent can reactivate descendant access and unexpired share links. Review that impact first. Check **Activity** for the actor, action and time.

## Verify administrator access

On HTTPS installations, complete authenticator enrollment and confirm the six-digit code. Keep the setup key out of screenshots. If the admin page cannot be reached, check the approved management range with the operator. See [service operations](#service).

## Protect a workspace with OmniShield

The hosted Docker service includes a request firewall powered by Coraza and the OWASP Core Rule Set. OmniDocs also checks JSON responses for selected sensitive fields and checks operation-specific contracts. The gateway checks headers and URLs for rich documents and signed webhooks. Their content follows the application validators so that code examples can be saved and webhook signatures can be verified.

Open **Admin → Security**. Check **Overview** for the firewall mode, rate limiter, response self-test and last policy write. A missing report means the live state is unknown. The chart covers the last 15 minutes of this process and excludes health and dashboard checks. Gateway counts include all paths since startup. Open **API policies**. Search for a route such as **workspace** and open its details. Check the request count, peak sizes, policy mode and observed shapes. Field types and compact signatures describe the data. The learning history omits values, cookies and document text.

Open **Coverage** to compare tested response statuses, tested client errors, live requests and approved shapes. Search by method or path. A passing example covers one scenario. Check roles, exports and uncommon fields before enabling Strict.

Open **Client IP** to see how this dashboard request reached the server. Compare the client, the network peer and the selected address header. The deployment controls which networks can supply a client address. Multiple required headers must agree. On a direct connection the server uses the TCP address. If you see the proxy address where you expect a user address, check the edge configuration before applying IP restrictions.

In **Events**, search for the response header **X-Request-ID**, a rule number, an IP address or a country. Expand a row to compare the client with its network peer, the response status, rule severity and a redacted JSON outline. Credentials, cookies, query values and raw payloads are excluded. The latest 100 events are retained. The local DB-IP dataset estimates the network country. Private addresses have no country.

**Blocked IPs** lists active restrictions and expiry times. Access to private repository metadata, configuration or backup paths triggers immediate denial. Three Coraza refusals in one minute also block a client. The default duration is 15 minutes. Confirm **Unblock** to release an address early. Check whether a shared network address represents several users.

**Rules** lists rule IDs, custom controls and exceptions. The default inbound score threshold is 5. Level 1 contributes to blocking and level 2 provides additional detection. A paused WAF continues protecting private files and enforcing existing IP restrictions.

For a short diagnostic window, choose **Pause blocking** on Overview and confirm the duration. Coraza keeps detecting matches for 1, 5 or 15 minutes. **Resume blocking** restores enforcement immediately. The gateway also resumes automatically on expiry or restart. Authentication, rate limits, trusted proxy checks and API policies stay active.

In **API policies**, select individual routes or **All editable matches** across pages. Choose a mode and confirm **Apply to selected**. These changes persist. A protected or stale selection prevents the entire update. Each changed route keeps its previous revision for rollback.

1. Exercise normal work with representative users and roles. Include empty and populated workspaces.
2. Review **Events**. A gateway match records a rule number. A match alone does not mean a request was blocked.
3. Review the successful shapes for a route. Choose **Approve shapes** only when they represent valid traffic. This replaces the previous baseline.
4. Use **Monitor** to check for unexpected changes. **Enforce** applies the additional built-in checks. **Strict** also checks approved request shapes and read responses. Shape changes after a write are reported because the change may already be committed.
5. If a valid client stops working, choose **Roll back** for that route and review the new shapes. Changing a route does not disable gateway rules.

Behind a CDN, visitors use HTTPS and the origin can use HTTP over a protected network. Accept traffic only from trusted CDN addresses. For a public installation without a CDN, use Caddy and a public domain. Local Studio does not include this gateway.
