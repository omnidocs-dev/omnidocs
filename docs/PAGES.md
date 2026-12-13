# Workspace pages

Open **Pages** in the Studio toolbar of a signed-in service workspace. Create a root page or use **+** beside a page to add a child. The first block must be a level-one heading. It supplies the page title in the tree. Renaming or moving a page keeps its address.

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

Pages, versions, access rules and comments live in the service database. Include the database in backups. Architecture Markdown exports, portable snapshots and workspace imports do not transfer Pages. Embedded PNG, JPEG, GIF and WebP files count toward the page size. Choose images smaller than 1 MB and keep the serialized page below 1.95 MB. There is no live co-editing or server-side draft autosave.
