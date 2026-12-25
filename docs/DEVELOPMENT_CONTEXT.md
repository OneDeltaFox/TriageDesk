# TriageDesk — development context

**Last reviewed:** 2026-12-25 · **Source baseline:** [05447e8d](https://github.com/OneDeltaFox/TriageDesk/commit/05447e8d09c4341cbd9c242c2a59bbe52047b46d) on `main`

This is the current handoff for developers and AI coding sessions. It describes the repository, not a certification of the live service. Read [AGENTS.md](../AGENTS.md) before changes and [ROADMAP.md](ROADMAP.md) for proposed next steps. Update this page when a material product behavior, architecture, or operational constraint changes.

## Product and boundaries

TriageDesk (formerly Tent Flow Buddy, then Race Tent Command) is a visual patient-flow, capacity, and bed-management command whiteboard for race medical tents. Its primary audience is the charge nurse and authorized event-medical team working under time pressure. Prioritize fast intake, location awareness, bed availability, incoming patients, pod capabilities, dispositions, and readable shared displays. It is not an EHR, medical charting system, clinical decision-support tool, or long-term records system. Do not add diagnosis, vitals, treatment, medication, or clinical recommendations.

The board should remain high-contrast, glanceable, responsive, and usable with touch on phones/tablets as well as laptops and projection displays. Triage is entered by staff; the app never infers acuity from a complaint or location. Operational notes and race/bib numbers may be sensitive health information even without names.

## Which app are you changing?

| Surface | Entry / source | Purpose |
| --- | --- | --- |
| Authenticated connected board | `auth-dev/main.tsx`, `auth-dev/race-list.tsx`, `auth-dev/patient-board.tsx` | Supabase-backed, race-scoped working board used by Owner/Admin/Editor; `auth-dev/race-layout.tsx` adapts the restricted Viewer display. |
| Shared board UI | `src/components/tent-board.tsx`, `status-board.tsx`, `patient-movement.tsx`, `complaint-picker.tsx`; `src/lib/tent-data.ts`, `connected-board.ts`, `complaints.ts` | Shared UI and contracts; changes may affect both connected and local paths. |
| Public browser-local demo | `pages/main.tsx`, `vite.pages.config.ts`; also original TanStack Start route `src/routes/index.tsx` | Fictional patients only; local storage, no authentication or cross-device sync. Legacy Pages base is `/tent-flow-buddy/`; see [PAGES.md](../PAGES.md). |
| Database | `database/migrations/001_*.sql` through `031_pod_incoming_counts.sql` | Ordered server-side authorization, data model, RPCs, concurrency, resets; `database/tests/` exercises SQL. |
| Email functions | `supabase/functions/send-race-invitation/`, `request-race-access/`, historical `send-race-report/` | Server-authenticated onboarding/notifications. Report emailing was retired by migration 017. |

Technology: TypeScript, React, Vite, Tailwind, Radix/shadcn-style UI, dnd-kit, Supabase Postgres/Auth/Edge Functions; original TanStack Start entry remains. Playwright tests use mocked connected data or isolated demo browser storage; database tests use disposable PGlite and PostgreSQL.

Canonical intended connected URL: [triagedeskapp.com](https://triagedeskapp.com/), documented in onboarding deployment. Cloudflare delivery and Supabase/Resend/optional Google authentication are documented in the existing privacy policy. GitHub Actions Pages workflow is for the demo, **not** the connected build. GitHub `main` also syncs to Lovable. The actual hosting configuration, current deployed revision, Auth redirects, mail delivery, and applied migration state must be checked separately before a release.

## Current behavior in the repository

- **Race access:** Verified account signup, password and email-link sign-in, password reset, optional Google sign-in; new invitees set a password, existing users sign in. Active race directory exposes limited information to verified accounts; membership is not automatic. Requests must be approved. Migration 030 retires the earlier access-code workflow.
- **Owner:** race setup/layout/team administration, owner-only Admin grants/removal and destructive End Race/Clear Patient Data controls. **Admin:** manages patient operations, pods, race settings and Editor/Viewer access, but cannot manage Admins or clear/end a race. **Editor:** patient operations only. **Viewer:** restricted read-only status board. Server checks, not UI hiding, enforce access. Roles are per race.
- **Patient intake:** incoming notices, optional searchable race-customized chief complaint (Other with detail), race-specific frequent complaint quick picks derived from existing visits, optional detail fields, Add & Next. Duplicate active race numbers are caught in the UI and server; normalized comparison ignores whitespace at ends and case. Discharged runners may return as new visits. No persisted cross-race complaint stats.
- **Placement:** preassign to a pod without occupying a bed or starting medical time. Arrive assigns an open usable bed; full/closed pods cannot accept new placement. Both boards show aggregate incoming counts by planned pod separately from occupancy. Actual placement clears the plan. Drag/long-press behavior and tap-to-edit share the established movement path.
- **Timers:** notification-to-arrival when both times exist; Time in Medical begins on first bed assignment and continues across moves until disposition; pool intervals are tracked separately. Direct assignment does not fabricate a notification. An original bed reservation during a pool stay does not double-count census. Cleaning/ready actions use the current turnover ID.
- **Layout:** responsive forms and working board, high-contrast status projection, regular pod and pool distinction, stable bed IDs, guarded pod changes/deletion, race management and archive flows. Status board visually shows assigned bibs, triage, timers, beds and counts; complaints are not drawn on that display, though the narrow Viewer RPC currently returns a complaint field. It excludes operational notes, source, ETA, detailed history and incoming identities (only aggregate plans).
- **Synchronization:** connected board reloads service snapshots, typically every five seconds and on focus/network return; it is polling, not Realtime. Pauses during interaction; stale/uncertain states require safe refresh and no blind replay. Commands use server time, race-level locks, membership checks, revisions and protected stable IDs. Local demo storage is not a shared database.
- **Retention:** report-free End Race clears active patient-level records and closes the race, retaining reusable layout, team access and minimal idempotent reset receipt; Start Next Day reopens. Clear Patient Data Only keeps the race active. Both require Owner confirmation and explicit acknowledgement of active patients. No new retained performance reports or automatic timed deletion; provider backups/logs and previous copies are outside active-database deletion.

## Development history

The GitHub history is authoritative for merged code. These are useful checkpoints, not a duplicate exhaustive changelog:

| Merged PRs | Milestone |
| --- | --- |
| [#5](https://github.com/OneDeltaFox/TriageDesk/pull/5)–[#9](https://github.com/OneDeltaFox/TriageDesk/pull/9) | Projection contrast, metrics, patient-only reset, guarded pod editing/deletion and complaint configuration (October 2026). |
| [#10](https://github.com/OneDeltaFox/TriageDesk/pull/10)–[#15](https://github.com/OneDeltaFox/TriageDesk/pull/15) | Mobile menu/Incoming layout, preassignment, server duplicate checks, one-tap arrival. |
| [#16](https://github.com/OneDeltaFox/TriageDesk/pull/16)–[#19](https://github.com/OneDeltaFox/TriageDesk/pull/19) | Verified signup, Admin role, and onboarding; #19 replaces access codes with active race directory. |
| [#20](https://github.com/OneDeltaFox/TriageDesk/pull/20)–[#22](https://github.com/OneDeltaFox/TriageDesk/pull/22) | Searchable complaints, intake quick picks, Add & Next, early duplicate warning. |
| [#23](https://github.com/OneDeltaFox/TriageDesk/pull/23) | Incoming counts on working/Viewer boards; PR records migration 031 installed. |
| [#24](https://github.com/OneDeltaFox/TriageDesk/pull/24) | Responsive working board and intake/edit forms. |
| [05447e8d](https://github.com/OneDeltaFox/TriageDesk/commit/05447e8d09c4341cbd9c242c2a59bbe52047b46d) | README renamed to TriageDesk, November 25 in US Eastern time. |

Historical PRs describe successful targeted browser, TypeScript, build and SQL tests where applicable. A real concurrent-client test was skipped in local PGlite runs; dedicated PostgreSQL CI exists. These results are not fresh test runs or evidence of production acceptance.

## Field feedback — December 2026

The project owner reports a successful single-user operational trial at an IRONMAN event in December 2026, following earlier use at runDisney events. The team processed approximately 53 patients, with the owner operating TriageDesk exclusively on a phone. This provides real-world evidence of mobile workflow usability at that volume. The updated UI, most-common-complaint quick picks (less searching during intake), and patient preassignment workflow were specifically helpful. Preserve these features and their speed during subsequent refinements. The owner identified the extra steps for readying a cleaned bed through pod details as the main remaining mobile friction point. [PR #26](https://github.com/OneDeltaFox/TriageDesk/pull/26) proposes tapping the Cleaning (`CLR`) pill and confirming directly on the board, with existing turnover safeguards; check the PR for merge and deployment status.

This is qualitative owner-reported feedback, not an independently measured performance test. Multi-user synchronization, concurrent writes, and access/role behavior were not exercised by this trial and remain separate verification tasks. No event-specific patient data is recorded here.

## Existing references

- [Onboarding deployment](../auth-dev/ONBOARDING-DEPLOYMENT.md): current onboarding deployment requirements.
- [End Race](../database/END-RACE.md): migration 017 supersedes earlier report-retention workflows; migration 022 adds patient-only reset.
- [Database foundation](../database/README.md): schema rationale and test harness; initial checkpoints are historical.
- [Connected board](../auth-dev/CONNECTED-BOARD.md), [Authentication checkpoint](../auth-dev/README.md), [Invitation delivery](../database/INVITATION-DELIVERY.md): historical implementation details; later migrations/PRs supersede old limitations.
- [Privacy policy](../auth-dev/public/privacy.html): existing service statements; review alongside any change to permissions, data access or retention.
- [Routes](../src/routes/README.md): original TanStack routing conventions.

When documentation conflicts, inspect current source, latest migration and relevant merged PR. Never infer the live deployment or permissions from stale prose alone.
