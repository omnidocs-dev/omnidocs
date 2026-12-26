# Studio controls at a glance

Use a local model for architecture exploration and a service space for collaboration. Controls depend on your current selection, account rights and active mode.

![Studio controls in OmniDocs](editor.png)

## Left rail and explorer

| Control | What it does | If unavailable |
| --- | --- | --- |
| Architecture explorer | Shows views and model items | Open a workspace |
| Pages | Opens the service page tree | Sign in as a member |
| Catalog & knowledge graph | Finds services and dependencies | Finish the current edit |
| My workspace & engineering | Shows assignments and engineering records | Check space access |
| Markdown files | Opens source documents | A scoped link can restrict sources |
| Search model | Locates elements in this model | Use dashboard search across spaces |
| Handbook | Opens the contextual article | Use the installed site for a standalone snapshot |
| Studio guide | Shows quick instructions for navigation | Close any active dialog first |

## Canvas and inspector

| Action | Expected result |
| --- | --- |
| Select an element | Details display its identity, responsibility and owner where available |
| Select an arrow | Direction, protocol and documented payload appear |
| Double-click a system | Its containers expand when the child model exists |
| Right-click a card | Context actions for that item appear |
| Docs | Shows documentation and available page links |
| Relations | Lists connected sources and destinations |
| Code | Shows linked implementation data where configured |
| MD | Opens the underlying source for inspection |
| Fit | Brings the visible diagram into the viewport |
| Escape | Dismisses an active menu or leaves connection drawing |

## Editing and persistence

| Control | Consequence |
| --- | --- |
| Edit workspace | Enters editing if the current source permits it |
| Add item | Opens the destination, item type and details form |
| Draw connection | Connects a source output to a target input |
| Edit selected | Updates an existing item without changing its identity |
| Auto-save | Writes submitted valid operations immediately where permitted |
| Apply to draft | Changes the staged model only |
| Review & save | Displays a diff before saving |
| Discard draft | Returns to the previously loaded files |
| Delete item | Shows dependent changes before confirmation |
| Delete connection | Removes the selected relationship and can save immediately |

For an end-to-end exercise, [add a practice container](#first). For a required peer approval, [review a proposal](#review).

## Explore changes with Time Machine

Open a saved page, diagram or engineering record and select **Time Machine** in its header. The first filter shows which item you are reviewing. In Code intelligence, select a repository first to review its sync history.

![The Time Machine button beside the ERD title in Studio](time-machine-entry.png)

For example, open the retry policy page to review only its published versions. In an ERD overview you see the whole schema. Open a table to step through changes to that table in the diagram. Architecture versions cover the space and open on the selected view. A version from before the view existed shows an availability message.

![Time Machine on an ERD with a removed note, edited amount and new tracking column](time-machine.png)

Choose **All workspace sections** to follow activity across the space, or filter by section and search by title, author or commit. Drag the slider or press **Play** to follow changes from oldest to newest.

In **Preview**, the summary compares each event with the previous retained version of the same item or diagram. Green marks additions, amber marks edits and red marks removals. When playing forward, removed elements briefly fade from the previous frame. Enable reduced motion on your device to keep the highlights without animation.

Choose **Changes** to inspect additions and removals or **Side by side** to compare two versions. By default the comparison starts at the preceding available version of the same item. For ERD, each event shows the available tables at that time. Deleted or inaccessible records may be absent. Git events show sync summaries and file paths when an index is retained.

**Return to live** closes the read-only preview. Browsing history does not save, restore or replace your current edits.
