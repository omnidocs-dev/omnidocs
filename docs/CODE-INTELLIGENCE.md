# GitLab code coverage in Studio

Existing file links work without a connection. A Space owner can enable indexing for multiple projects. Connecting a repository grants every Space member access to its indexed paths, names, signatures, route names, references and change metadata, even if they lack access in GitLab. Use separate Spaces for different audiences.

## Configure a self-managed installation

Set the backend environment variable and recreate the backend. For a Compose .env file use single quotes around the JSON.

```dotenv
OMNIDOCS_GITLAB_SERVERS='[{"url":"https://git.internal:8443/gitlab","caFile":"/run/secrets/gitlab-ca.pem"}]'
```

Use the external installation URL, including any prefix. Omit caFile for a publicly trusted certificate. For a private CA, mount its PEM bundle read-only at that path in the backend container. HTTPS verification stays enabled. Redirects fail. An empty list disables new connections and scheduled reads. Back up the database and encryption keyring together before upgrading.

1. Open **Code intelligence → Connect GitLab** in a Space. Use a dedicated token with read_api access scoped to the projects needed. Search the membership list and select projects, branch and role. Connect the backend and frontend separately if they need different tokens.
2. In **Repositories → Architecture scopes & analysis rules**, choose a root and exclusions before the first sync. Map C1 systems, C2 containers and C3 components to repository-relative directories. For example, map the API container to the backend root, Orders to internal/orders and the Web container to the frontend root. Multiple mappings can overlap.
3. Sync, inspect warnings and check the commit shown. In the L4 view, right-click a missing declaration to create or link an element. Review its description and save using the normal editor. Existing Pages, API operations, Sequence diagrams and ERD tables are linked through visible knowledge graph references.
4. Review changes against the first successful snapshot or the last accepted snapshot. Inspect full diffs in GitLab. Accepting a review advances the comparison point for the repository. It does not update documents. Filter changes reset the analysis and comparison point. Disconnecting removes the index and credentials while keeping documentation links.

## Reading the numbers

Each project and revision has an independent index. Totals count eligible declarations across repositories. A mapped symbol matches a file, revision, repository and qualified name or a listed method on a mapped type. A C3 directory counts when covered by a component scope. Directory coverage approximates package coverage. Documentation counts descriptions, body text or linked Pages and API operations. Relationships and literal HTTP routes are static estimates. Dynamic dispatch, runtime prefixes, aliases and generated code can affect the results. A matching API route alone does not establish ownership.

Go, JS, TS and Vue are supported. Review exclusions, ignored entries and parser warnings before interpreting percentages. Removed, ignored and unreadable declarations do not count in the denominator. A dash means no eligible entries. A failed sync keeps the prior snapshot. Narrow the root for large repositories. Limits include 30,000 tree entries, 4,000 selected files and 20,000 symbols per analysis.

## Keeping the index current

Choose a sync interval in minutes or zero for manual sync. For push updates generate a webhook secret and copy the displayed URL and secret into the project's [GitLab webhook settings](https://docs.gitlab.com/user/project/integrations/webhooks/). Enable Push events and ensure GitLab can reach the backend. A matching branch and project queue a sync. The worker polls every minute. Use the repository history to verify the resulting SHA. Review notifications go to the Space owner. Email depends on mail configuration.

Run `npm test` and `npm run build` for regression checks. Run `node --import tsx --test tests/gitlab-https.integration.ts` with OpenSSL and loopback access to exercise private CA trust and redirect handling.
