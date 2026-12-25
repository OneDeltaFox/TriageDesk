<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## TriageDesk development instructions

- Start with [docs/DEVELOPMENT_CONTEXT.md](docs/DEVELOPMENT_CONTEXT.md) and [docs/ROADMAP.md](docs/ROADMAP.md). Check current source, latest migration and relevant PRs; older documentation is historical. Keep the context and roadmap updated in the same PR for material changes.
- Build a fast, readable operational whiteboard for race medical tents, not an EHR/chart, diagnosis or clinical decision-support system. Preserve the visual tent layout, minimal intake, role boundaries, and medically meaningful timer semantics. Do not add vitals, treatments, medications or retained clinical records.
- Determine whether work targets the authenticated `auth-dev/` build, the browser-local `pages/` demo, or shared `src/` components; never mix patient storage or auth behavior. Prefer existing UI/components and small, scoped changes; preserve mobile/tablet/desktop usability, touch scrolling, long-press drag and accessible contrast.
- Treat bibs, complaints, notes, event/team identifiers, access tokens and patient records as sensitive. This repository is public. Use fictional test data only; do not commit real patient data, private configuration, user credentials, JWTs, service-role keys, mail secrets, sensitive screenshots or production exports. Only Supabase publishable credentials belong in browser configuration and local config must be ignored.
- Enforce permissions server-side and maintain race isolation, narrow Viewer payloads, explicit role checks, RLS, stable IDs, race lock/revision/turnover checks and safe handling of stale or uncertain commands. Do not bypass RPC safeguards or automatically replay a stale operation.
- Add sequential database migrations rather than altering already-applied migration history; review role grants, SQL search paths and backwards compatibility. Never apply SQL, change live configuration, deploy functions, send real notifications or clear/reset production data without explicit owner approval and verified target. Tests must never connect to production. Preserve report-free reset and do not add persistent patient analytics without explicit authorization.
- Work from current `main` on a focused branch; review the diff and test, then open a PR with purpose, validation results, migration/deployment implications and limitations. Preserve published Git history and Lovable compatibility. Keep `main` working; report whether a change is merged versus actually deployed.
- Verification commands (as applicable):
  - Root: `npm ci`, `npx tsc --project tsconfig.auth.json`, `npx vite build --config vite.auth.config.ts`, `npm run build:pages`.
  - Browser: `npx playwright install chromium`; `npm run test:e2e`, `npx playwright test --config playwright.auth.config.ts`, `npx playwright test --config playwright.pages.config.ts`. Run relevant tests first; disclose failures/skips and any teardown issue.
  - SQL/email: `cd database && npm ci && npm test`; real concurrent-client coverage runs against disposable PostgreSQL 17 in CI. Never use a hosted production database.
- Code review should check scope, all affected roles and surfaces, error/empty/loading states, responsive behavior, data privacy and regression of critical workflows. Do not imply hosted acceptance from mock tests. Update the handoff when the next developer needs to know what changed.
