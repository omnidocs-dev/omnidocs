# Handbook delivery report • 0.1.0

This is the first working edition. The remaining verification queue is part of the deliverable.

| Phase | Result | Remaining work |
| --- | --- | --- |
| 0 · Audit | Enumerated native controls and literal routes. Opened an isolated hosted space as owner, editor and viewer. | Exercise conditional states, administration and external integrations beyond the sampled scenarios. |
| 1 · Content design | Recorded 17 decisions and a 20-area matrix. Mapped the site to a 7-lesson path, 16 task guides, 17 reference topics, 6 administration guides and release notes. | Expand individual state captures for conditional actions. |
| 2 · Platform | Built public and disconnected readers, contextual panel, team publication, independent approval and version packaging. | Git application of an approved file is manual. The block editor includes Markdown and preview. There is no media asset manager. Historical switching requires an archived release. |
| 3 · Editorial | 47 English articles, 55 distinct image files including conceptual diagrams, an annotated checkout example and a 155-page A4 export. | Some illustrations show the overall section. Capture individual states, annotate more controls and verify remaining reference text. |
| 4 · Learning and search | Two real Studio practice tours, a payment guard exercise, local search, filtering, bookmarks, team scopes and opt-in official-source AI. | Additional tours, organization-specific AI policies and live provider verification remain. Local AI accepts loopback only. No private guide excerpts are shared with an AI provider. |
| 5 · Verification | Production build, all 253 tests, isolated SQLite and PostgreSQL upgrade and restore tests, Chrome exercises and ZIP integrity checks passed. | The quality report flags text matches and changed files. It cannot certify completeness. The local feedback report covers the latest 500 events. Cross-session funnel analysis and automatic issue assignment remain outside this edition. |

## Evidence

- Run `npm run wiki:audit` for the latest triage files under output/wiki-audit. The release scan found 1,206 native control occurrences outside the handbook. All 1,206 occurrences in 78 files have an audience, action, result and associated illustration across 96 sections and 293 instructions. Chrome checked the rendered rows. This is 100% documentation coverage of the enumerated native sites. The independent caption check found 366 contextual labels, 64 without an exact match and 776 literal matches. The browser did not operate every possible interaction. Repeated controls and fragments count separately.
- Chrome opened every article locally and decoded its referenced images. It exercised the practice tours without HTTP requests, the search typo path, mobile layout, theme switching, bookmarks, team draft submission and approval, scope switching and the Studio panel. Sample PDF pages were rendered for visual inspection.
- The model adapter used a mock provider. No production installation, external provider, Git remote or user workspace was changed by these checks.

See [operations](OPERATIONS.md) for reproduction and [plan](PLAN.md) for the acceptance matrix.
