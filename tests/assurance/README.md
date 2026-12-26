# OmniDocs access and coverage checks

Use Node 24, Chrome, OpenSSL and a checkout with the compatibility baseline in Git history. PostgreSQL integration needs the server utilities on PATH and a non-root account. Run from the repository root.

```sh
npm ci
npm ci --prefix tests/assurance --ignore-scripts
npm run build
npm run test:coverage
npm run test:browser-access
npm run test:browser-routes
node --import tsx --test tests/gitlab-https.integration.ts
npm run test:upgrade
npm run test:upgrade:postgres
```

The coverage run requires the wiki bundle because the provider policy test depends on it. It reports Node execution only. The coverage check compares the report to the source file list and enforces the backend and shared floors in coverage.mjs. Frontend and script coverage are reported separately. Chrome exercises roles, navigation, and membership revocation after reload. It uses pre-authenticated test accounts on loopback. Keep the generated screenshots and fixture output local.

The PostgreSQL runner creates a temporary cluster and independent databases for tenant separation, shared ownership and identity tests. Git uses a local HTTPS fixture. Identity responses are simulated. No live credentials are needed. Use a separate approved test tenant to validate provider settings before a production rollout.

Treat coverage as regression evidence. A line executed during testing may still have untested behavior. Changes to thresholds require a review of the affected flows.
