# Repository, coverage and import controls

## Attach implementation evidence

For **GitLab · self-managed or GitLab.com**, paste the repository URL including any installation prefix and nested groups. Complete **Branch, tag or commit**. For a stable reference use a commit SHA. Capture the **Merge request URL** and summarize relevant changes under **Merge request and change notes**.

**Remove this link** removes a reference from the record. Check other documents separately because their saved links can remain independent.

## Map a source tree

1. Choose **Open coverage** and check **All repositories** or the intended repository. **Whole Space** broadens the model scope.
2. Open **Architecture scopes & analysis rules**. Choose **Select element**, then **+ Map directory**. Enter a repository-relative path such as services/orders.
3. Enter **Excluded folders or paths · one per line**. Document the **Reason for exclusion** where applicable. For scheduled refresh, use **Sync interval in minutes · 0 off**.
4. Choose **Save settings**, then **Sync now**. Inspect **Sync history** and the revision before reviewing results. If a webhook secret is generated, follow **Copy this secret now** and keep it outside documentation. **Disable webhook** stops that trigger.

## Investigate a gap

After **Sync now**, choose **Whole Space** and **All** to browse the repository within the selected analysis root. **Path only** entries include documentation, images and files outside the enabled language and test filters. Select a file to preview its synced revision in OmniDocs. The arrow expands declarations. Choose **View source** on a symbol to jump to its lines in the read-only editor. Press Ctrl+F or Command+F to search. Excluded directories stay hidden. Older snapshots need one sync to include these paths.

Use **Inspect coverage** to see how coverage is counted. Check files excluded due to parsing errors or size and unresolved file or symbol links in selected repositories. Use **All declarations →**, **Filter symbols** or **Find symbol or file…**. In the source browser, **Search files and symbols** filters the tree. Use **Expand all**, **Collapse all** and **Show more** for large folders.

Choose **View source**, **Compare commits ↗** and **Source references**. Inspect the resolved links. Choose **Destination L4** and **Destination symbol** or **New element**. Use **Refresh analysis** to check changes. **Accept reviewed snapshot** advances the comparison baseline without rewriting the code. **Close code intelligence** returns to the canvas.

## Import Go declarations

Select **Go files · one package**. Check **Package / module**, then **Preview declarations**. Choose **Link imported files to GitLab or a configured repository** when appropriate. Review **Include declaration source in shared Markdown and history** before enabling it. A source snippet is shared with workspace readers. Use **Import changes** after checking the preview. From an existing code element use **+ Link GitLab or configured repository**.
