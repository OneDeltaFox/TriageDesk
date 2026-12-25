# TriageDesk — development roadmap

**Baseline:** 2026-12-25; see [development context](DEVELOPMENT_CONTEXT.md). This is a proposed, maintainable backlog, not a commitment to ship every item. The project owner chooses the next feature. Mark work done only when its acceptance criteria are verified; link the PR and note any live deployment/validation still pending.

## P0 — establish a reliable baseline

- [ ] **Restore and verify a development workstation.** Clone `OneDeltaFox/TriageDesk` from `main`; use Node 22 (matches GitHub CI), install locked dependencies and configure a separate fictional-data Supabase environment only if needed. Confirm both app entry points, TypeScript/builds and test commands. Record failures rather than hiding them.
- [ ] **Verify deployment inventory.** Confirm the actual Cloudflare project/build command/output, canonical hostname, current deployed Git SHA, Supabase project/environment, migrations 001–031, Auth allowlist and deployed Edge Function versions. Historical docs mention manual migration installation and unreconciled CLI tracking; inspect read-only first and never replay historical migrations blindly. Record non-secret configuration and differences. No production mutation or test patient data.
- [ ] **Rehearse permissions and concurrency with fictional records.** Use isolated Owner, Admin, Editor, Viewer and nonmember accounts; test race isolation, access denial, revocation, concurrent duplicate intake and bed assignment, pool reservations and stale/uncertain retry behavior. Include simultaneous real PostgreSQL clients and two physical devices. Existing mock tests are useful but not live proof.
- [ ] **Review privacy and retention before broader use.** Compare privacy policy against current access roles, status-board payload vs. visible fields, onboarding, report-free reset and Clear Patient Data Only. Decide whether the Viewer RPC still needs complaint data. Verify reset/receipt behavior and document approved retention, provider backups/logs and account/privacy process. Do not add analytics tracking or retained patient history; do not claim HIPAA compliance without an actual review.
- [ ] **Reconfirm dependencies and release checks.** Re-run current dependency audit (older auth docs list advisories), targeted browser suites and production builds. Assess any build warnings; handle dependency changes separately and avoid broad upgrades without regression testing. Consider a connected-build/TypeScript CI check because the existing Pages workflow only builds the local demo.

## P1 — event-day workflow refinements (prioritize with owner)

- [ ] **Collect structured feedback from the next rehearsal or actual event workflow**, without patient records/screenshots containing identifiable data in Git. Review intake speed, duplicate warning, preassignment arrival, pod capacity/readability, disposition, mobile touch targets and status-board projection. Record each observed issue as a small scoped task.
- [ ] **Improve reliability/visibility where testing shows gaps.** Validate connection loss/reconnection, clear stale state, retries, and permissions updates; preserve draft safety and server authority. Any proposed Realtime change needs authorization and reconnect testing; do not replace polling merely for novelty.
- [ ] **Tune intake and complaint selection from feedback.** Quick picks already exist per race; first verify that current behavior works. Cross-race or persistent usage statistics, if ever requested, require explicit design/retention/privacy approval and must not retain patient-linked history after reset.
- [ ] **Accessibility and device pass.** Test phone portrait/landscape, tablet portrait/landscape, desktop, shared projection and keyboard navigation. Keep primary actions visible, no page overflow, clear bed/pod state without color alone, and preserve tap/drag/scroll interactions.

## P2 — product maturity (evaluate, not approved features)

- [ ] Document safe release/rollback, real-device acceptance checklist, and support/incident recovery procedure after P0 deployment inventory is confirmed.
- [ ] Evaluate demand for additional event configuration/layout templates and onboarding/usability improvements based on actual operational feedback. Any change must maintain race isolation and protected roles.
- [ ] If commercialization is considered, separately scope organizational access, legal/privacy/security review, acceptable support commitments, pricing/licensing and operational liability before claiming production readiness.

## Completed before this roadmap

- [x] Authenticated shared working board and restricted Viewer status; role management, verified access requests and invitations (PRs #16–19).
- [x] Guarded pod changes, pool reservation/turnover logic, report-free End Race and patient-only reset (migrations through 024; PRs #7–9).
- [x] Incoming planned pods, one-tap arrival and race-scoped duplicate active bib protection (PRs #13–15, #22).
- [x] Searchable/race-customized complaints, race-specific quick picks, Add & Next and streamlined menus (PRs #9, #20–21).
- [x] Incoming counts on both boards (PR #23, migration 031); responsive working board and forms (PR #24).
- [x] TriageDesk README rename (05447e8d).

The above means merged in source, not independently confirmed deployed. The existing application is the starting point; do not rebuild it, revert implemented features, or create a second competing board.

## Decision log

| Date | Decision / baseline |
| --- | --- |
| 2026-12-25 | GitHub is the durable source for code, development context and roadmap; retain previous detailed documents as historical references. |
| 2026-12-25 | Next work is baseline verification, then owner-prioritized improvements. No code, database or infrastructure changes are implied by this roadmap. |
