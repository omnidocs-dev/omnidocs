# Sequence, ERD and state controls

## Shared diagram editor

**Diagram name** identifies the document. Use **Undo diagram change** and **Redo diagram change** before saving. Open **Details & links ↗** to inspect the associated engineering record. Check linked sources after restoring an earlier version.

## Sequence

Use **Search sources** to find participants. **Close picker** returns to the diagram. Select a message and use **Change message kind** to switch its meaning. **Add reply** creates a return. **Delete message** removes the selected exchange.

Under **Sequence logic**, choose **Move block up** or **Move block down** to change order. **Merge with previous branch** combines adjacent branches. **Remove annotation** removes its note. **Remove block and keep messages** keeps the enclosed calls while removing their grouping. **Close logic** dismisses the inspector.

![A sequence with ordered participants and messages](orbit-sequence.png)

## Database tables

From **ERD**, select **Import tables**. Choose a synced repository and check its commit, or choose **Paste declarations**. Pick SQL DDL or Prisma, then select the schema files. Use a schema snapshot. The importer skips statements such as ALTER and DROP and does not replay migrations.

Choose **Preview tables**. Check physical names, columns and keys. Open the source line to inspect the file inside OmniDocs. Select the referenced tables too so their relationships can appear on the canvas. A warning marks any reference that will remain text. **Import selected** creates up to 25 new tables together. Existing tables are preserved. Review the result on the ERD overview.

Use **Table name**, then **Add column** for each field. In the SQL import area, paste a CREATE TABLE statement and choose **Read declarations**. Check types and primary keys before saving. **Connect columns** binds source and target by identity. If the destination changed, reselect the correct column in [the ERD](#erd).

## State properties

Select **Add state** and name the state. Use **+ Add a rule** to describe a constraint. For a **New transition**, select the event and **Choose destination…**. A final state cannot originate transitions.

Open **Variables → + Add variable**. Choose **Local variable** for test data or **Select a field…** for a linked definition. For an enum, fill **Allowed values (one per line)**. Choose **Save variable**, then **Close variables**. Save the diagram to persist the definition.

Use **+ Add condition**. Choose the variable, operator and **Compare with** target. **Combine with** selects AND or OR. **Remove condition** deletes a predicate. Choose **Close guard** or **Back to properties** to return. Validate before simulating. Use **Event data (JSON)** to supply test values when required.

![State editor with a selected transition and details](orbit-states.png)

## Compare a database design with code

Open the ERD overview and enable **Drift mode**. The first view compares the design with the last saved source snapshot. Run **Sync now** in Code intelligence before **Check synced Git** to inspect a newer commit. For pasted declarations choose **Compare source** and use the same database and format. An untracked table needs a matching original schema to establish its first baseline.

**Design ahead** means only the design changed from the accepted value. **Code ahead** means only the source changed. **Diverged** indicates changes on different properties. **Conflict** indicates incompatible changes on the same property. Unknown means the selected source could not be reliably compared. A possible rename is a suggestion for manual review.

Select a table. **Use code** updates the selected design property on confirmation. Verify dependent constraints and foreign keys together. **Accept agreement** advances the baseline for a property that now matches on both sides. Save a snapshot to record a comparison without accepting differences. Compare two revisions using design, code or baseline snapshots. For a design restore, exit Drift mode, open the table and choose **History**. Restoring design does not rewind the accepted baseline or write to Git.

Older Git imports can recover their original snapshot while still at revision one when exactly one synced repository matches the recorded path and commit. **Design only** identifies a local table without a source. Check synced Git to compare it against the imported files. Missing declarations in a complete selection show as Design ahead. Partial reads cannot prove absence across the repository. To refresh existing tables, review differences and use **Use code** for the selected changes. Reimporting a duplicate is unnecessary.
