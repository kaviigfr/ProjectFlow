# Phase 14D — expanded QA and release readiness

Baseline `f09c62b`; reviewed 2026-11-15 (Asia/Colombo). This is a focused local QA/code review, not a production security certification. Historical smoke/core/Linux evidence remains in [the Phase 14B/14C guide](PHASE-14B-qa-guide.md). No hosted services were accessed.

## Coverage and fixture model

Five opt-in expanded scenarios use the existing disposable PostgreSQL 17, official local Supabase Auth v2.197.0/Kong, Flyway V1–V7, ES256/JWKS validation and restricted application role. The new preconditions seed **15 synthetic profiles**, **10 organizations** and OWNER/MEMBER memberships only in the run-owned database. Each scenario has its own owner, member and unrelated organization owner. Accounts are generated and confirmed through real local Auth; passwords/keys remain ephemeral.

Direct SQL establishes fixture preconditions, not business outcomes. Application roles/privileges/Auth RLS are unchanged. Every tested mutation subsequently goes through the normal UI or a real same-origin browser request to the existing API. No business response is mocked; role changes, projects, tasks, comments, notifications and sprint results use actual backend persistence. Seeded membership is **not** evidence of successful invitation acceptance or application onboarding.

| ID | Scenario and assertions | Evidence boundary |
| --- | --- | --- |
| 08 | MEMBER cannot invite or self-promote; owner promotes member through UI; refreshed ADMIN can see invitation UI but cannot invite ADMIN; last OWNER demotion is rejected and ownership persists | Invitation permission checks run before disabled delivery; no positive delivery/acceptance claim |
| 09 | MEMBER can read but cannot edit projects or move unassigned tasks; unrelated user and mixed organization/project/task paths return 404; foreign deep link reveals no private task; original task remains unchanged | Real browser/API requests, not fabricated IDs alone |
| 10 | Assignment produces recipient notification; member posts a real mention and edits own comment; even OWNER cannot edit/delete another author's comment; outsider cannot read/delete comments; other recipients cannot mark a notification; actual notification UI marks own item read | Notification recipient isolation, comment author checks and persistence; no mail/webhook involved |
| 11 | MEMBER cannot start/plan; owner plans work, starts a sprint; second active sprint is rejected; unfinished completion requires a choice; UI returns work to backlog, retains estimates/status and records historical snapshot; completed-sprint planning is rejected | Explicitly exercises unfinished-work semantics beyond the core happy path |
| 12 | Clearing the browser's session cookies denies protected identity/mutation requests and deep-link navigation; fresh real login restores identity and shows denied write did not persist | **Lost session**, not actual JWT expiry, refresh failure or server-side revocation |

All scenarios are independent, sequential, one worker, zero Playwright retries, Chromium API only. Secondary actor contexts use empty state, block foreign origins and close during fixture teardown. Native browser `fetch` supplies Origin/Sec-Fetch-Site on negative mutations, avoiding false authorization passes caused by missing-Origin CSRF failures.

## Execution evidence

Executed locally with Playwright **1.58.2**, Node **26.13.0**, existing system Chrome, locked Next **16.4.6** and React/React DOM **19.3.1**. The macOS managed-browser limitation was preserved; no browser installation/download was attempted. All runs verified real ES256 signatures/claims, Auth `/user`, Spring identity, anonymous Spring rejection, seven migrations and runtime privilege restrictions before test execution.

| Run | Result | Total harness time |
| --- | --- | --- |
| `26032a15ceec`, full expanded | 08 PASS 14.639s; 09 PASS 18.609s; 10 PASS 20.298s; 11 failed at an owner board-selection precondition; 12 PASS 6.285s | 131.985s |
| `6c3e2af244fa`, only 11 | Failed at a view-selection readiness precondition after reopening the board | 74.251s |
| `c8b126716b4b`, only 11 | Permission/planning/start/completion checks reached successfully; failed expecting a project-list row after a deep-link reload correctly restored the board | 82.547s |
| `72fb8458bbe3`, only 11 | **PASS**, test 29.541s, harness exit 0; all sprint permission/unfinished-completion/persistence assertions passed | 65.254s |

The full run is not relabeled PASS. Only the failed scenario was rerun; the four successful scenarios, smoke suite and core suite were not repeated. Corrections were confined to test setup/readiness: reopen the actual project deep link after another actor's login/dev revalidation, wait for loaded controls and their hydrated handlers, and expect the restored board after a deep-link reload. No sleeps, permission exceptions or weaker business assertions were introduced. React property inspection is read-only and inherits the existing harness's hydration limitation.

**All five scenarios have passing case evidence**: four in the initial run, and 11 in its final targeted regression. A fresh combined five-test run was deliberately not performed, so no single-run full expanded-suite PASS is claimed. Recorded E2E verification runtime, including all failed/targeted attempts, is **354.037 seconds (5m 54.037s)**. Additional fast static checks were not individually timed. All four runs reported **zero cleanup errors**, preserved existing container IDs and erased ephemeral secret workspaces.

Failed screenshots contain synthetic data, mask inputs/development overlay, remain Git-ignored and are not uploaded. Raw logs, private manifests, JWTs, cookies and browser profiles are erased with the disposable workspace; the reporter prints fixed scenario names/outcomes/source locations only.

## Exact commands and manual CI

From `frontend/`, using cached backend libraries/images and existing frontend dependencies:

```sh
PROJECTFLOW_E2E_SUITE=expanded node node_modules/@playwright/test/cli.js test --list --reporter=list
npm run test:e2e:expanded -- --system-chrome --ownership-file /tmp/projectflow-phase14d-expanded-owner.json
npm run test:e2e:expanded -- --system-chrome --scenario 11 --ownership-file /tmp/projectflow-phase14d-sprint-regression-owner.json
npm run test:e2e:expanded -- --system-chrome --scenario 11 --ownership-file /tmp/projectflow-phase14d-sprint-hydrated-owner.json
npm run test:e2e:expanded -- --system-chrome --scenario 11 --ownership-file /tmp/projectflow-phase14d-sprint-final-owner.json
```

Those ownership paths were fresh when executed; choose new private paths for any future run. `npm run test:e2e:expanded` defaults to the existing managed Chromium cache; `--system-chrome` is explicit/local-only and forbidden in CI. The harness still compiles current Java sources offline without running Maven tests/verify/package, or reuses a verified current-commit artifact in CI. Selecting one scenario is restricted to the selected **non-smoke** suite; automatic smoke cannot be filtered.

The existing workflow gains an optional `e2e_suite` choice, default **smoke**. Expanded selection is honored **only** for `workflow_dispatch` with existing `validate_e2e: true`. Main pushes and PRs always run the same four smoke cases, even if a different suite input is present. There is one E2E job and one infrastructure implementation; existing backend/frontend/secrets jobs, artifact production/provenance, timeouts, pinned Chromium installation, permissions and always-run cleanup are preserved. No duplicate build/job or production secret is added.

After review and publication by an authorized human, optional Linux verification can use the existing Actions UI or:

```sh
gh workflow run security-ci.yml --ref <reviewed-ref> -f validate_e2e=true -f e2e_suite=expanded
```

**Not executed in this session.** Expanded Linux CI remains unverified; previous Linux smoke evidence does not establish that these five new cases passed remotely. No GitHub settings or branch protection changed.

## Focused release-readiness review

| Area / sources inspected | Finding and limit |
| --- | --- |
| `SecurityConfig.java`, `lib/auth.ts`, Supabase server client | Signature/issuer/audience/expiration/UUID validation remains enabled; Next verifies `getUser` before taking the token from `getSession`. Cookies are HttpOnly/Lax and Secure in production mode. Direct Spring Bearer validation is stateless. Real expiry/refresh/revocation semantics were not newly exercised. |
| Project/Task/Team/Sprint/Collaboration services and proxies | Membership/role/author/recipient checks are server-side; resource queries include organization/project scope. Negative requests cover member vs outsider and mixed-parent paths. This is application-enforced tenancy, not tenant-specific runtime SQL RLS. |
| `ApiErrors.java`, project/team/collaboration/sprint proxies | Domain errors, invalid input and integrity failures use controlled messages/statuses; proxies reject unknown input and enforce same-origin writes, no-store, redirect rejection and bounded upstream calls. Unknown-500/fault injection was not exercised. |
| Team/project/task/sprint/discussion/notification components, collection controls | Success paths and relevant permission/validation feedback ran in a browser. Source provides loading/error/retry states; broad network-failure/access-change behavior remains a gap. Team read-error captions can still say “Loading” while collection controls display the actual error. |
| V1–V7 and datasource/Flyway configuration | Migrations apply to the disposable database; app-user IDs depend on real `auth.users`. V7 has uniqueness/state/lease/terminal-ciphertext constraints. Application defaults enable Flyway on the runtime datasource: deployed role separation requires explicit provisioning/configuration. No new migration or grants were shipped. |
| `security-headers.ts`, `next.config.ts` | CSP, anti-framing, nosniff, no-referrer and permissions policy are configured. CSP intentionally permits inline scripts/styles; this is not a strict nonce/hash policy. Comments render as text; the identified raw script sites are the existing theme/invitation capture scripts. Hosted HTTPS/HSTS/header behavior is unverified. |
| Environment and deployment guide | Required database/Auth/site variables must target the intended deployment. Invitation delivery/worker are disabled by default; production needs dedicated encryption keys, delivery profiles, receiver idempotency, monitoring and recovery procedures. No actual environment values or credentials were printed. |
| CI and artifacts | Four automatic smoke cases remain the default; new coverage is manual-only, uses the same verified artifact/fixture path and fails closed on missing data/test counts/cleanup. No new security or dependency scan was run. |

Review scope was read-only outside the QA harness/specs/configuration/documentation. **No confirmed small P0/P1 production-code defect was found that justified a fix.** This is not evidence that no vulnerability exists; no production code was modified and no broad penetration/dependency/hosted audit was performed.

## P0–P3 risk register

P0 = immediate critical exposure; P1 = must close before the affected production release; P2 = material hardening/coverage follow-up; P3 = minor tooling/UX follow-up. “Pending evidence” is a release prerequisite, not an observed hosted misconfiguration or exploit.

| ID | Severity / status | Risk and closure requirement |
| --- | --- | --- |
| R1 | **P1 — pending production evidence** | Hosted runtime/migration separation, no DDL/escalation, browser-role denial and Auth lookup least privilege are not proven by local fixtures. Complete the metadata checks in the [hosted verification guide](PHASE-13-hosted-verification.md); retain application authorization and test deployed tenant boundaries. |
| R2 | **P1 — pending for an invitation-enabled release** | Positive invite delivery/acceptance is unverified here. Fixture delivery/worker stay disabled; Auth RLS is retained and the runtime's narrow column grant does not prove row visibility. Provision the intended least-privilege Auth lookup model, real delivery profile/AES key lifecycle and idempotent receiver; verify delivery, acceptance, cancellation, expiry and terminal token erasure in an approved isolated/staging setup. Do not disable RLS or grant runtime BYPASSRLS to make tests pass. |
| R3 | **P1 — pending production configuration** | Verify deployed HTTPS, public site/Auth redirect URLs, issuer/JWKS/audience, Secure cookies, actual headers/HSTS and restricted backend exposure. Local HTTP and configured source headers do not prove ingress behavior. |
| R4 | **P2 — coverage gap** | Lost-cookie tests do not simulate token expiration/refresh or server-side session revocation. Add deterministic Auth-supported session lifecycle tests; do not substitute forged tokens or weaken ES256 checks. |
| R5 | **P2 — accepted hardening tradeoff** | CSP uses `unsafe-inline`. A stricter nonce/hash policy requires deliberate Next streaming/theme/invitation integration and separate verification; no active XSS was demonstrated. |
| R6 | **P2 — verification gap** | New manual expanded Linux path has static checks only. Run it once after approval/publication; do not infer its success from Phase 14C smoke. Whole expanded suite stability after the fixture corrections still needs a fresh combined run. |
| R7 | **P2 — operational prerequisite** | Production V7 ordering, migration credential isolation, outbox alerts/backlog/dead-letter handling, key rotation/recovery, backup/restore and rollback procedures need deployment evidence. The current test disables delivery and does not exercise operations. |
| R8 | **P3 — source-observed UX issue** | Team member/invitation loading captions key off mutation error state; collection controls provide read-error feedback/retry separately. Align captions in a later UI-error-state change and add focused failure tests. |
| R9 | **P3 — test-tooling limitation** | Hydration checks read React DOM implementation properties. Keep versions locked and review on Next/React changes. macOS managed Chromium installation remains limited; explicit local Chrome works, while pinned Linux smoke was verified previously. |

**P0: none identified in this limited pass.** R1–R3 are the outstanding P1 release gates; no hosted configuration was inspected or changed to close them. They do not block committing the isolated QA additions, but they prevent a production-readiness certification. Keep invitations unavailable if R2 is not satisfied.

## Feature gaps and recommended next milestone

Remaining gaps include positive invitation/outbox/email flows, actual expiry/refresh/revocation, concurrent role removal during writes, pagination/load/error recovery at scale, broad browser coverage and production operational recovery. Member preconditions were seeded, so invitation-based joining is not counted as covered. New expanded coverage is macOS/local only.

Recommend **hosted staging readiness plus invitation/session lifecycle verification** next: close R1–R3 using the existing hosted guide and approved deployment processes, run the manual expanded Linux suite once, then add a real local/staging receiver and least-privilege Auth lookup fixture for invitations and deterministic session lifecycle coverage. Only consider promoting expanded cases into the automatic gate after repeatable Linux evidence and an agreed runtime budget. No next milestone was started here.

## Final focused verification

- Discovery found exactly **five expanded scenarios**; the default smoke selection still discovers exactly **four**. No existing smoke/core scenario or assertion was changed.
- Targeted strict TypeScript, ESLint, Python AST syntax, manifest/lock dependency consistency and `git diff --check` passed. The initial syntax command used the wrong working directory and was corrected; the successful Python syntax checks ran from the repository root.
- Workflow YAML and six suite-selection cases confirmed expanded selection is manual-only. Existing backend/frontend/secrets job definitions, automatic event conditions, fixture-installation/cleanup steps and job count are preserved. No new build job was introduced.
- CLI guards reject mixed suites, a smoke scenario filter and mismatched non-smoke filters before creating infrastructure. Expanded test counts still fail closed; the smoke minimum remains four successful tests.
- Final inspection confirmed all **four** ownership manifests completed, **zero** remaining private fixture directories/process references and **zero** spike containers/networks/volumes. Developer PostgreSQL and all **nine** BossOwner containers remained running. See each run's cleanup evidence above.

Files changed: the existing E2E harness, Playwright suite selector/reporter, npm script, manual workflow choice, three new expanded fixture/helper/spec files and this report. No dependency versions, production application sources, database migrations or credentials changed. No staging, commit, push, merge, deployment, hosted access, full Maven verification, all-frontend tests, production builds, security scans or manual GitHub Actions runs occurred.

**Safe to commit the scoped QA additions**, with the explicit combined-suite/Linux gaps above. Production release remains blocked on the P1 evidence/configuration gates; this report does not certify production readiness.
