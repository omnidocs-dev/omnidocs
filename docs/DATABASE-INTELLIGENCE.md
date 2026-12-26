# ERD schema import

An editor can create tables from pasted declarations or the latest synced repository snapshot in a Space. The browser never executes repository code. No connection to a database is required.

## Boundaries

- `shared/database/domain.ts` defines the source, adapter contract and validated table model. Each column has a physical name and its original definition. Each reference maps a single source column to a destination column. Constraints also retain composite declarations.
- `shared/database/analyze.ts` registers adapters and checks limits, names and duplicates. Files for one format form a single analysis unit. Detection uses file names. Users decide which files to include.
- `shared/database/plan.ts` projects selected tables into the existing data dictionary and orders writes by dependency. A cycle or omitted target keeps the key text and produces a warning. A self-reference is also a cycle. Existing tables are never linked by guesswork.
- `src/DatabaseImport.tsx` requests sources through the Space preview endpoint, presents a selection and submits normalized declarations. Preview and persistence use the same plan. The legacy single-table editor uses the SQL adapter through `shared/ddl.ts`.
- `server/service/table-import.ts` validates the submitted batch, rejects existing database/schema/table names and delegates writes to the engineering writer in one transaction. Each write returns a URL for downstream links. Source labels are editable metadata supplied by the editor, not evidence of repository identity. Imported definitions are visible under the same rules as manually created ERD tables.

## Add an extractor

Implement Extractor under shared/database/adapters. Give it a unique id, title, filename predicate and pure extract function. Return tables with source file and one-based line numbers. Resolve physical names before emitting references. Report unsupported syntax as warnings or fail the analysis when a declaration cannot be represented. Register it in extractors. Add fixtures to tests/database-import.test.ts for positive, ambiguous and incomplete inputs. No Git client, database driver or React dependency belongs in an extractor.

## Supported inputs

Use SQL CREATE TABLE statements with simple identifiers and explicit referenced columns, or multiline Prisma models with one field per line and explicit relation fields. SQL migration history, standalone indexes, implicit Prisma join tables, generated migrations and arbitrary ORM code are outside this version. Type definitions retain dialect syntax. This import is additive and does not synchronize changes or remove tables.

A Git batch reads up to 20 files and 1 MB at a pinned revision. Review up to 25 selected tables per transaction. Inspect warnings and compare with the source before applying. Schema declarations can include literal defaults. Exclude sensitive definitions before sharing a diagram.

## Version lineage and drift

Each imported table starts with baseline v1 and its reviewed source. The engineering revision is the design clock. Git commits identify snapshots on a fixed repository binding and branch. No timestamp or lexicographic SHA ordering determines direction. Old records stay untracked until an editor establishes an equivalent baseline.

Use Check synced Git after syncing Code intelligence. This reads the latest indexed revision for the original selection. Compare source accepts an explicitly selected snapshot. Review is read-only until the editor submits decisions. A saved snapshot creates a catalog revision and is covered by the existing history permissions, pinning and retention. Restoring an older design keeps the current baseline. Baselines can combine properties accepted from different revisions. The displayed source commit refers to the review, not necessarily every property of the baseline.

The comparison units are table name, schema, individual column declarations, the set of foreign keys and the set of constraints. SQL keyword normalization is conservative. Independent changes within one unit can require a manual decision. Layout, documentation and internal binding IDs are excluded. The risk indicator is a heuristic. Manually check dependent columns and constraints before accepting deletions.

The backend rechecks the design revision and the indexed repository, branch, revision and file paths for Git-backed writes. Declarations are submitted by authorized editors, not independently attested by the Git provider. Partial or unreadable sources cannot establish a reliable deletion. Additional declarations are marked new only with an inventory of the original file selection (up to 256 names). No automatic deletion or Git write is performed.
