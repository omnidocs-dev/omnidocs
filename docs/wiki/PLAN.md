# OmniDocs documentation programme

## Product audit • base a7b8b5e

Run `node scripts/wiki/inventory.mjs` to enumerate source locations under output/wiki-audit. The baseline has 208 TS/TSX modules, 1,206 native JSX control sites (366 contextual), and 59 literal API registrations. These are source occurrences. Repeated controls, composed URLs, custom components, generated context menus, conditional states, permissions and keyboard commands need separate checks. The separate control guide maps all 1,206 sites to illustrated articles and validates the rendered instructions. Its percentage measures documented source occurrences only.

Run `node --import tsx scripts/wiki/browser.mjs` after building, with Chrome installed and PLAYWRIGHT_CORE set to the absolute path of a local playwright-core package. The harness creates a temporary SQLite fixture. It visits the dashboard, Pages, Catalog, Work and four diagram entry points. It captures the four architecture levels, flow, deployment and process in the local demo. Browser evidence stays in output/playwright/wiki. The expanded suite passed 253/253. Browser checks distinguished owner (Access and Export workspace), inherited editor (Edit workspace), inherited viewer (Read-only access). Visiting a view does not prove its complete editing workflow.

## Decisions and acceptance gates

1. Serve the same English source through the public site and Studio.
2. Keep English labels aligned with the UI.
3. Link a learning path, task guides and feature reference.
4. Use Orbit Commerce throughout. Keep practice data separate.
5. Provide overview images, annotated details and concept diagrams with text alternatives.
6. Resolve help from the current view without closing drafts.
7. Pin bundles to releases. Retain prior editions with changes, New and Updated labels.
8. Keep official sources in Git. Review visual edits before publishing. Retain rollback history.
9. Allow anonymous official reading including administration and installation.
10. Restrict organization material to active members. Enforce access on the server for reads, search and revisions.
11. Support disconnected reading, search, update packages and PDF printing at three scopes.
12. Verify tour actions in resettable practice with resumable progress.
13. Provide responsive navigation, themes, bookmarks, resume, copy, zoom, level and duration.
14. Combine typo-tolerant offline search, filters and optional multilingual grounded answers.
15. Default AI off. Distinguish local and cloud providers. Keep private content out of cloud by default.
16. Audit missing, stale and broken content independently of product test counts.
17. Collect feedback and usage locally. Never forward tenant telemetry automatically.

## Editorial map and verification matrix

| Journey | Entry and evidence to capture | Failure or alternate path |
|---|---|---|
| First visit | Personal, hosted and folder start, authentication, MFA and profile | Expired verification or unavailable SSO |
| Team setup | Dashboard, organization, project, space, plan | Quota, archived resource |
| Invitations | Accept as editor and viewer, compare access and share link | Child grant and revoked parent |
| Studio | Explorer, model search, source browser, details and shortcuts | Missing folder permission |
| C4 | Context, containers, components, code and boundaries | Missing next level, disabled code creation |
| Editing | Add, connect, review file diff, reopen | Validation, conflict, undo and deletion |
| Operations | Flow, deployment, BPMN and linked task | Broken component reference |
| Pages | Template, RTL text, image, child, comment, shared draft and history | Override, stale save, private draft |
| Knowledge | Search, catalog, graph, impact and health | Hidden or missing source |
| Contracts | API operation, event, schema and ownership | Import multiple channels |
| ERD | Column, key, table link and SQL | Incompatible relationship |
| Sequence | Participants, event, reply and branches | Invalid message |
| State | Variables, transitions and simulation | Guard fails or invalid final |
| Wireframes | Frames, layers, interactions, prototype and collaboration | Invalid input, concurrent changes |
| Implementation | Repository, Go import, symbol, coverage and refresh | Stale index or access denied |
| Delivery | Teams, reviews, requirements, tests, onboarding and releases | Superseded review or missing evidence |
| Tenant | Jira, SSO, integrations and activity | Plan restriction |
| Administrator | Users, mail, plans, retention, activity | Disabled sign-in |
| Portability | Folder, workspace import, Structurizr, JSON and HTML | Unsupported input or omitted data |
| Recovery | Backup, isolated restore and upgrade | Missing credentials or integrity failure |

For each action record role, prerequisites, source control, initial state, action, visible outcome, failure recovery, screenshot version and evidence. Recheck after a UI change. Keep screenshots synthetic. Review every source before inclusion in public bundles.
