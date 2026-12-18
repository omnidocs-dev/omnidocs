# Engineering workspace

Open **My workspace & engineering** in a hosted space. Editors and owners create shared records. Linking a record requires visibility of each source and edit rights on directly linked pages. Losing access to a page hides records that depend on it, including indirect links. A deleted model item or a missing operation on a readable page is flagged for repair. Review records and team membership do not grant access or alter page publication.

- **Teams** link members and contacts to the sources they own within a space. Links appear in the knowledge graph. Pages show their owning teams and review status. The catalog retains original ownership alongside linked teams. Add a lead and escalation link when needed. Organization owners can manage a directory and assign its teams to sources across spaces. Only organization members receive directory contact details.
- **Document lifecycle** tracks a page or API operation, reviewer email, status, next review and notes. Assign a different editor and save In review to send an inbox notification. Approve or request changes with an explanation. The submitter receives the decision. A 15-minute server job adds one due notice per review until its next update. Only the assigned editor can approve that submitted page version. An older self-assigned review must be resubmitted to another editor before a decision. Newer versions and overdue dates show an outdated notice. The review history records the actor, time, status and submitted version.
- **GitLab Self-Managed** is available from Repositories → Link repository. Paste the HTTPS web or clone URL with the installation prefix, custom port and nested groups. Pasting a file link such as `https://git.internal:8443/gitlab/platform/orders/-/blob/main/src/handler.go#L12-28` also fills in the revision, path and line range. Check the preview for branch names containing slashes. Choose the project, a directory or a file. Use a commit SHA to pin the reference. For internal hosts, readers need network access and their own GitLab session. Do not enter credentials or tokens.
- **C4 code links** are available by right-clicking a code element. Paste a GitLab URL or select a workspace GitLab project or Markdown repository. The Go import preview also accepts a repository and package directory. The editor stores an independent link in the element's Markdown. Changing a catalog entry will not silently retarget existing diagrams. The preview constructs URLs locally without checking repository access or fetching code. Server-managed refresh is configured separately.
- **Repositories** use HTTPS repository and merge request links. Enter a file and symbol before importing GitHub commit JSON or GitLab changes. A removed symbol warning is a diff heuristic. Verify against the source. Select GitLab or GitHub in Provider to open a pinned commit or file. Revisions are recorded on save. Importing a diff without a commit identifier clears the previous revision. Provide the actual commit to enable pinned links. Manual edits preserve the last server sync result, including failures.
- **Data dictionary** uses one table per record. Put a column, type and constraints on each line. Link related tables and write one foreign key per line, for example `account_id → accounts.id`. Set Database and Schema to distinguish tables. Ambiguous names show a warning. Drag between columns to select an explicit target. Saved bindings use internal table and column IDs. Reconnect a renamed or recreated column if its previous identity is no longer available. Use Extract tables from SQL for simple CREATE TABLE declarations. Select one table per record. Review defaults and dialect-specific syntax. The parser never executes SQL. Drag a connector to a linked column, double-click an edge to remove it and save to keep the layout. Add API and code links for implementation context.
- **Sequence diagrams** number participants in link order. Use one message per line, such as `1 -> 2: Request`, `2 --> 1: Reply` or `1 ->> 2: Scheduled`. Use Logic to add and nest blocks. See the notation below. Drag the message rows to reorder them and use the sender, arrow and receiver controls to edit each call. The editor previews the diagram. Renumbering follows participant links. Remove dependent messages before deleting a participant or explicitly replace a missing source.
- **My workspace** collects your last-edited records, memberships, assigned reviews, favorite sources, watched pages, mentions, recently opened records and pages in the current browser session, team-owned sources and recently updated pages. All my spaces lists accessible assignments, favorites, watch and mention links across spaces. Favorites are personal.
- **Releases** freeze linked names and version numbers. Choose a unique name and version pair within the space. Download the comparison as release-notes.txt. Compare two bundles to generate notes. New releases freeze up to 8 MiB of JSON per bundle and compare each source by content hash. An operation captures its section or table row. Compare frozen versions with line-level differences. A missing operation or model item can still be inspected in the snapshot. New releases retain access checks for all original direct and indirect pages even if an intermediate record changes. A deleted or inaccessible page blocks access. For older releases without hashes, a version difference prompts manual inspection. Existing version-only releases cannot recover an earlier source snapshot.
- **Event catalog** records channels, broker, ownership, schema, retries and dead letters. Import one channel at a time from AsyncAPI JSON or YAML. For multiple channels enter the exact channel key before uploading. The importer resolves channel server references and rejects missing servers or conflicting protocols. Create another version to compare the stored schemas for a channel and broker. The structural check flags removed fields, new mandatory properties, changed types, restricted enums, tighter length and numeric limits, pattern changes and changed references. Verify actual consumer compatibility separately. Review imported operation names before using them as producer or consumer labels.
- **Requirements** connect acceptance criteria, Jira, process views, code, APIs and a test result. The coverage matrix identifies missing Jira, BPMN, C4, API, implementation and test evidence. A failed test remains visible.
- **Onboarding** follows sources in link order. Use Move up to reorder tasks. Assign individual learners by email. Only space owners receive per-learner completion totals. Each path has its own progress and a link to the next incomplete step. Earlier unscoped completions count only when a single path matches. Shared or ambiguous historical steps require confirmation per path. The original marks are retained separately when path membership changes.
- **Infrastructure** records environments, deployed versions, health and dashboard links. Compare the expected revision with the reported deployment and review the last 100 saved snapshots. Import Kubernetes Deployment, Argo CD Application or GitLab pipeline JSON. Prometheus result counts, Grafana dashboard versions and Sentry issue summaries are also supported.
- **Assistant** uses matching accessible graph sources and up to three hops of context. Impact analysis checks for dependency cycles, callers, missing owners and documentation. Search can send those findings to the configured model with up to six excerpts. Expand the source list to inspect supporting excerpts. Configure an approved AI endpoint before sending excerpts. Search works without it.

## Diagram explorer and team scope

The architecture explorer lists **ERD** and **Sequence diagrams** alongside Processes and Data flows. These views complement C4 levels 1–4. Select ERD to see linked tables across the workspace, then select a table for its columns and outgoing references. Sequence diagrams use the same participants and messages as the engineering workspace. Both editors save to the original records, so existing links continue to work.

### Visual editing

Right-click a diagram to enter edit mode if you have write access. In Sequence, right-click the background for participants and logic, a participant to start a call, a message to reply or wrap it, or a branch to add nested logic. In ERD, right-click the background to add a column or link a table, a column to edit its name, type or primary key, a linked column to connect it, or a relationship to remove it. Select text first for the browser clipboard menu. Escape dismisses the menu. Changes stay in the draft until you save.

- Choose **Sequence diagrams → New sequence**. Pick participants from workspace sources. Choose Call, Reply or Event and click the sender and receiver in order. Click the same participant twice for a self-call. Type directly on an arrow. Drag the grip on a message or use its up and down buttons to change order. Use the return arrow to add a response.
- Choose **ERD → New table**. The first column defaults to `id UUID PK`. Type names and types directly on the table and toggle the key icon for primary keys. Use **Link table** to bring an existing table onto the canvas. Drag between column handles or select the link icon on the target column and choose the matching source column. Double-click a relationship to remove it.
- **Advanced** opens the inspector for text input, SQL import, groups and source repair. Changes stay in the editor until you save. Undo and redo apply to the current editing session.

Select an organization on the dashboard and open **Teams** to browse the directory. Organization owners can create and edit teams. Within a space, open **My workspace & engineering → Teams & ownership** to assign sources or create a workspace-only team. Directory membership documents responsibility. Use **Manage access** for permissions.

### Conditions and control flow

Select **Logic** to insert a block or choose **Wrap in logic** on an arrow to enclose a range. A range must stay within one branch and include complete nested blocks. Select **Message** inside a branch and then the sender and receiver. **Nested block** inserts a block at the end of that branch. **Merge** keeps the messages in the preceding branch. **Unwrap** removes the frame and its separators while preserving all enclosed messages. Use Undo to reverse a change before saving.

Each guard is a descriptive label. The editor displays it and checks nesting without evaluating expressions or executing code. In Advanced, put one instruction per line. End every block with `end`.

| Opening line | Extra paths | Meaning |
| --- | --- | --- |
| `alt Payment accepted` | `else Retryable failure`, `else Otherwise` | Alternative paths |
| `opt Receipt requested` | | Optional interaction |
| `loop Attempts < 3` | | Repetition |
| `par Reserve stock` | `and Send invoice` | Parallel paths |
| `critical Commit` | `option Conflict` | Protected operation and exception paths |
| `break Cancelled` | | Leave the interaction |
| `timeout 5 seconds` | | Time limit |
| `group Checkout` | | Named section |

Use `note Text` and `ref Interaction name` as standalone annotations. They do not need an `end`. The current reader accepts legacy alt, else, loop and timeout blocks. Upgrade both the service and the UI before using additional keywords. Older readers cannot validate the expanded notation.

## Link repair and rollout

Engineering identifies an operation by its page, HTTP method and path. Old links with block and row numbers still resolve after reordering. Keep each operation unique within its page. For duplicate headings, resolve the ambiguity in the page first. For renamed or removed operations, edit the affected record and use **Replace source**. Reset a review to **Draft** before replacing its missing source. Create a new release to change a frozen bundle.

Set `OMNIDOCS_ENGINEERING_DISABLED` to a comma-separated selection of `team,review,repo,table,sequence,release,event,requirement,path,environment,workspace,assistant` to disable those features. Existing records remain stored. Use `*` to isolate Engineering while keeping core search and the API catalog available. Apply the setting to all backend instances. Clear it to resume normal operation.

## Optional read-only previews

Set OMNIDOCS_ENGINEERING_SOURCES to a JSON array in the protected backend environment. Example with public placeholder URLs and no credentials follows.

```json
[
  {"space":"00000000-0000-4000-8000-000000000001","kind":"repo","name":"API changes","url":"https://git.example.org/api/commit/latest"},
  {"space":"00000000-0000-4000-8000-000000000001","kind":"environment","name":"Stage","url":"https://deploy.example.org/api/stage"}
]
```

Use a unique name per space and kind. The optional token field is sent as a bearer token. Use least-privilege endpoints whose selected data may be seen by all editors of that space. Keep secrets out of record fields. Only configured HTTPS URLs are requested, with redirects disabled, an eight-second timeout and a 2 MB response limit. Without a record ID each source is an on-demand editor preview. Never enable live integrations when rehearsing a production backup.

## Automatic refresh and webhooks

Create an engineering record, then copy its ID from the details view. Add a source with that exact space, record and kind to the backend configuration and restart the backend. Set one source per record. A configured record updates automatically without a preview. Limit its upstream credentials and data to what every reader of that record may see.

```json
[
  {
    "space": "00000000-0000-4000-8000-000000000001",
    "record": "00000000-0000-4000-8000-000000000002",
    "kind": "requirement",
    "name": "Contract suite",
    "intervalMinutes": 10,
    "url": "https://ci.example.org/pipeline/latest"
  }
]
```

- Set intervalMinutes between 1 and 1440 to enable scheduled reads. The worker checks once per minute. Configure a repo endpoint returning GitHub commit or GitLab changes JSON, an environment endpoint returning one of the supported status formats, or a requirement endpoint returning a CI status or conclusion. Use a URL for the actual test suite linked to the requirement. The service does not discover pipelines automatically.
- For event-driven refresh, set hook to a separate random secret of at least 24 characters. Use a different secret per source. Send JSON POST requests to `/api/engineering/hooks/RECORD_ID` through HTTPS. GitHub uses the SHA-256 signature header and GitLab uses the secret token header. The event triggers a read of the configured URL. Event content never selects a URL or writes to the record. A 202 response acknowledges the trigger. Concurrent triggers are coalesced and refreshes within ten seconds are skipped.
- If a read fails, the last good values remain visible with a failed refresh timestamp. A concurrent editor save takes precedence. Connected catalog screens refresh every minute while visible and outside edit mode. These integrations do not deploy, modify repositories or execute cluster commands.
