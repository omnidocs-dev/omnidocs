# Workspace pages

Open **Pages** at the top of the Studio sidebar in a signed-in service workspace. Search the tree or choose **New page** to create a root page or use **+** beside a page to add a child. The first block must be a level-one heading. It supplies the page title in the tree. Renaming or moving a page keeps its address.

Use the link tool in the editor to search for other pages, diagram views and model elements. In Studio, open the Docs tab on an element or view to see linked pages. **Link an existing page** opens a draft with the model link appended. Save it to publish the link. Links use stable identifiers. The label is the text you wrote, so it can differ from a renamed destination. The Links panel shows current titles and incoming references within the workspace.

## Access and publishing

- A signed-in, verified workspace member is required. Public and restricted diagram share links do not grant page access.
- Pages inherit from the workspace or their parent by default. A workspace owner can change inheritance and add email overrides under **Access**. A member must have access to every ancestor. A blocked or archived branch is hidden from members, including its descendants.
- Viewers can read content, discussions and versions. Commenters can also post and reply. Editors can also edit, create children and resolve or reopen threads. Overrides can grant more or less access within Pages without changing diagram permissions. Only workspace owners can change rules, move branches or archive and restore them.
- Moving a page changes inherited rights throughout the branch. Explicit rules remain attached. Owners retain access to archived content.
- Links do not grant access. Link labels and quotes belong to the document containing them. Avoid copying confidential titles or text into a more widely shared page.
- Saving publishes a new page version directly. The diagram proposal workflow is separate. If another writer saved first, your save is rejected and your draft stays open. Copy the edits before refreshing.
- Compare any two saved versions in **History**. Preview both to see layout and image changes. Edit a copy of the earlier selection to restore it as a new version.
- Select a passage in reading mode and click the comment icon beside the selection. Hover over highlighted text to preview the thread or tap the highlight to open it. A line connects the passage to the comment. Comments retain their original quote and version. If the text changes, the reader looks for a unique matching passage. Ambiguous or removed quotes remain in the discussion.

## Storage

Pages, versions, access rules and comments live in the service database. Include the database in backups. Architecture Markdown exports, portable snapshots and workspace imports do not transfer Pages. Embedded PNG, JPEG, GIF and WebP files count toward the page size. Choose images smaller than 1 MB and keep the serialized page below 1.95 MB.

## Writing together

- **Edit** saves a private draft on the server after a pause. Wait for **Private draft saved** before navigating away. Use **Resume draft** or **Discard draft**. A new page has one draft slot per writer and parent. Publishing clears the corresponding draft. A concurrent change in another tab stops the draft save.
- **Edit together** opens a separate shared draft for editors of a published page. Changes synchronize through short polling and ProseMirror steps. Editors who join later can see that draft. Leaving keeps synced work. **Publish shared draft** creates one version under the publishing editor's name. Private drafts stay private. While a shared draft exists, publish it before publishing a private revision. If another editor publishes first, copy any remaining unsynced text before reloading.
- Select a template for a decision, meeting, incident, runbook or API. Type **@** to mention a member in the document or a discussion. **Watch** subscribes to published changes and comments. Page creators automatically watch their pages. The bell lists up to 100 recent notices and rechecks access.
- **Live diagram** inserts a reference to a view in the published model. A visible tab checks for model changes every 30 seconds. History stores the view identifier. Keep a separate image if you need a point-in-time diagram.

## Finding and reviewing knowledge

Use **Ctrl/Cmd + K** from the dashboard to search accessible workspaces. In a workspace, search covers the published model and visible published pages with up to 60 matches. Open **Links** to review incoming references in context.

Open **Catalog** from Pages or **Catalog & knowledge graph** from Studio. Filter services by name, technology or owner. Select a graph node to explore its neighborhood. Impact analysis follows incoming model dependencies and reports the shortest number of hops. It cannot predict outages or discover dependencies missing from the model.

**Decisions & APIs** lists published pages with a document type block immediately below the title. Change the status in the editor and publish a new version to record the decision. **OpenAPI ↑** converts a local OpenAPI 3 or Swagger 2 JSON/YAML file into editable documentation. It accepts up to 500 KB and 300 HTTP operations. It does not resolve references, fetch remote schemas, execute requests or sync changes from the original file.

**Documentation health** reports service coverage from visible direct page references, missing owners, missing architecture targets and pages last published more than 90 days ago. Coverage depends on your permissions.

## Optional service integrations

These settings apply across the installation. Leave them empty to disable delivery. Configure the backend environment and recreate the backend to change settings. Use HTTPS for remote endpoints. Plain HTTP is accepted only on loopback, which refers to the backend container in Docker.

| Variable | Purpose |
| --- | --- |
| OMNIDOCS_PAGE_WEBHOOK | Receive a POST after publication containing event `page.published`, space ID, page ID and version. Includes restricted page identifiers. Delivery is best effort with a three-second timeout and no retry. |
| OMNIDOCS_PAGE_TOKEN | Optional bearer token for the webhook. |
| OMNIDOCS_AI_URL | Full URL for a trusted chat completions endpoint, including the path such as `/v1/chat/completions`. |
| OMNIDOCS_AI_MODEL | Model name offered by the endpoint. |
| OMNIDOCS_AI_TOKEN | Optional bearer token for the model. |

In workspace search, expand **Ask about these results**. **Send question** sends the question and up to six current matching titles and excerpts to the configured endpoint. The service checks access again before sending. Use an endpoint approved for private content. The assistant provides links to the source matches. Check claims and citation numbers against the originals.

## Self-hosted Jira

An installation administrator can enable a single Jira Server or Data Center site in **Admin → Jira**. Enter the HTTPS base URL including the context path, for example `https://jira.internal:8443/jira`. Save and reopen Pages. The OmniDocs backend must be able to resolve the hostname and reach that URL without redirects. Use HTTPS for OmniDocs or a local loopback preview. Jira connections are disabled on plain HTTP LAN deployments.

1. In your Jira profile, create a [personal access token](https://confluence.atlassian.com/enterprise/using-personal-access-tokens-1026032365.html). The server must support Bearer tokens and the Jira REST v2 endpoints for the current user and issues.
2. Open **Pages → Jira**, check the displayed address, paste your token and select **Test & connect**. The backend checks the account with `GET /rest/api/2/myself` before storing the encrypted token.
3. Edit a page. Select **Jira** in the editor toolbar, enter a key like `OPS-42` or paste a browse URL from that site, then choose **Find issue → Insert Jira issue**. Save the page.
4. Open the published page to load current issue details. Use the refresh button on a card to check again. Search by key to find linked pages or filter the knowledge graph by **jira**. The graph contains links only from visible published pages.

The integration is read-only. Each reader needs a separate Jira connection to see status, summary, issue type and assignee. The site address and issue key are visible to everyone who can read the page and remain in its version history. Jira details are fetched on demand using the reader's token. They are excluded from page content, search excerpts and the assistant. The backend does not send document text or comments to Jira.

**Disconnect** removes your stored credential from OmniDocs. Revoke the original token in Jira if it is no longer needed. Changing the site or disabling the integration removes every stored Jira credential. Existing cards keep their original site and key. Back up the service data file `.jira-key` securely along with the database to recover connections.

### Internal certificate authorities

When a private CA issues the server certificate, install the trusted CA certificate bundle in PEM format on the backend. In Compose, copy the public CA bundle into the backend data volume (for example `/data/internal-ca.pem`), set `OMNIDOCS_EXTRA_CA_CERTS=/data/internal-ca.pem` in the Compose environment and recreate the backend. For a direct Node deployment set `NODE_EXTRA_CA_CERTS` to the bundle path before starting the process. This extends trust for the entire Node backend. Keep certificate validation enabled.

## Connecting implementation details to API operations

In a hosted space, select a code element, relationship or diagram. In the inspector, use **New API reference** to start a linked reference page or **Link API reference** to choose an editable published API page. The picker also lists individual operations imported from Swagger or OpenAPI. Selecting an operation inserts a model link beneath its heading and publishes a new page version. The picker checks the published version before saving. Existing drafts are independent.

The API register reads level-two headings such as `POST /orders`. Links under that heading belong to the operation until the next level-one or level-two heading. Links above the first operation apply to the page. A single model item can be linked to multiple operations. To remove an association, edit the page, remove the corresponding link and publish.

Open **Catalog → Decisions & APIs** to search by page title, HTTP method and path, or linked model item. Operation links open the corresponding heading. Model links open the diagram with the referenced element or relationship selected. The inspector, knowledge graph and impact analysis use the published references visible to the current user. Archived pages are excluded. API operations are documented references and do not invoke the endpoint.
