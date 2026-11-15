# Phase 14B.2 — isolated Playwright smoke tests

Verified 2026-11-15 (Asia/Colombo), source baseline `fdfe63e`. **Four scenarios passed twice locally using Playwright 1.58.2 and existing Chromium-based Google Chrome 157.0.8103.51 on macOS. Ready for review with the browser-installation/Linux limitations below.** No Phase 14C or CI integration is included. [Phase 14B.1 evidence](PHASE-14B1-auth-feasibility.md) and Phase 13 documents remain unchanged.

## Prerequisites and commands

Docker must already be running. Use Java 25, Python 3 and a compatible Node/npm installation (executed: Java 25.0.2, Node 26.13.0, npm 11.20.0). The pinned Playwright package declares Node >=18. Existing application libraries must be cached for offline compilation, with a trusted matching-POM backend artifact at `backend/target/backend-0.0.1-SNAPSHOT.jar`. The runner freshly compiles current sources, reusing only dependency libraries from that artifact; it does not execute old application classes or run Maven package/verify.

Required cached Docker images, resolved to local image IDs per run with `--pull=never`:

- `postgres:17-alpine`
- `public.ecr.aws/supabase/gotrue:v2.197.0`
- `public.ecr.aws/supabase/kong:2.8.1`

From `frontend/`, normal setup and execution are:

```sh
npm ci
npx playwright install --only-shell chromium
npm run test:e2e
```

Install prerequisites separately; the harness never downloads images, packages or browsers. The successful local execution explicitly selected the existing system Chrome instead:

```sh
npm run test:e2e -- --system-chrome
```

This flag selects only known local Chrome/Chromium executable paths; there is no silent fallback. Default execution requires Playwright's installed pinned browser. Both modes use Playwright's Chromium API and the same tests, not the Phase 14B.1 CDP probe. Each invocation creates fresh infrastructure/accounts and cleans up automatically. `--dependency-jar PATH` and `--frontend-modules PATH` select existing trusted prerequisites; the smoke harness checks installed Next/React/React DOM/Playwright versions against the lockfile.

Discovery does not start infrastructure:

```sh
node node_modules/@playwright/test/cli.js test --list --reporter=list
```

Do not execute `playwright test` directly: normal execution requires a private harness manifest. Non-loopback application targets fail configuration validation before test execution. Never supply a developer/hosted environment file or saved authentication state.

## Exactly four scenarios

All mutations use real UI controls and unchanged backend behavior; API reads corroborate results. No route mocks, session injection, authorization bypass, test login endpoint or arbitrary sleeps are used. Chromium only, one worker, no parallel execution, zero retries.

| Scenario | Assertions | Initial / repeat |
| --- | --- | --- |
| Anonymous boundaries | Dashboard redirects to login; identity API 401; no workspace main, private workspace selector or logout control | PASS, 4.261s / PASS, 2.639s |
| Login, persistence, logout | Real UI login; expected backend UUID; HttpOnly/Lax cookies; reload persistence; logout clears auth cookies; identity/navigation subsequently denied | PASS, 7.404s / PASS, 4.862s |
| First workspace | UI profile and organization creation; API confirms OWNER; profile/organization survive reload | PASS, 5.858s / PASS, 4.858s |
| Project-to-task | Owner creates project/task in UI; status control moves task to supported `DONE`; reloaded board and API retain Done | PASS, 13.543s / PASS, 10.750s |

Run `a4ec21ddae9e`: **69.287s total**, 31.066s summed test time, exit 0. Single repeat `9d7a5bff1e4e`: **57.601s total**, 23.109s summed test time, exit 0. Totals include compilation, service startup, migrations and cleanup. Both used exact locked Next 16.4.6 and React/React DOM 19.3.1. No additional smoke-suite runs were performed.

Login waits for the actual hydrated React form action before typing; server-rendered visibility alone caused premature interactions in Phase 14B.1. Locators otherwise use accessible roles, labels and text. The hydration check reads a React DOM implementation detail without modifying it; review it on React/Next upgrades. Persisted board selection is not an application feature, so the final test reopens the existing project after reload.

## Infrastructure, authentication and cleanup

`npm run test:e2e` invokes `scripts/e2e/auth-feasibility.py --run --smoke`. The proven Phase 14B.1 topology remains available without `--smoke`. It creates uniquely named/labeled containers, networks, volume, database and random loopback ports. It never reuses `projectflow-postgres-dev`, port 55432, BossOwner containers or hosted Supabase. No inherited datasource/Auth/application environment or `.env` files enter the isolated application copy.

Official Auth owns `auth` in the same disposable PostgreSQL instance. Runtime-generated P-256 signing keys, public JWKS and real password sessions remain ES256; Spring signature/issuer/audience/expiration/UUID validation is unchanged. Three separately confirmed synthetic accounts isolate mutating tests. The browser uses normal login and fresh contexts; no account credentials are stored in the repository or titles.

Existing Flyway V1–V7 run as a migration principal; Spring runs with Flyway disabled and a separate restricted DML principal. Guards verify no schema CREATE, migration membership, superuser, role creation, database creation or RLS-bypass privilege. Additional successful SQL assertions verify two profile/Auth foreign-key joins, two persisted OWNER memberships and one completed task in this run's database. Real Auth signature/claims, Auth `/user`, Spring identity and anonymous Spring rejection are checked before the suite.

Auth runs only on the internal network. DB/gateway ports and application/browser services bind to loopback. Browser HTTP requests to other origins are blocked. The private manifest contains only run-owned endpoints and ephemeral synthetic accounts. Configuration and credentials stay in a mode-0700 temporary parent; secret files are mode 0600. Invitation delivery and its worker are disabled for these scenarios.

The harness owns the Playwright browser server and records its process group for timeout cleanup. Normal interruption is routed through cleanup; process groups stop before labeled containers/volume/networks and private state are removed. Cleanup errors prevent PASS. Both completed runs reported **zero cleanup errors**, erased ephemeral secrets/browser state/raw logs, and preserved all baseline running container IDs. Final inspection found no labeled spike resources. Cancellation/forced-crash cleanup paths were reviewed and syntax-checked, not separately fault-injected in this phase. SIGKILL or machine failure can still require ownership-checked manual recovery; never use broad Docker prune/reset commands.

## Secret-safe artifacts

Traces, video, HTML reports and saved storage state are disabled. A custom reporter emits only allowlisted scenario names, statuses, durations and test-source failure locations, never error bodies, fill arguments or network/session data. Raw subprocess output and Playwright error contexts remain private and are erased with the fixture.

On failure only, screenshots mask all inputs and the Next development overlay. Only those PNGs may be exported to ignored `frontend/test-results/<run-id>/` with private permissions; no raw traces, session state or network recordings are copied. Existing successful runs produced no screenshots. Generated reports, blob reports and `playwright/.auth/` are explicitly ignored. Failure screenshot behavior was source/type-checked; no deliberate failure was added to the four scenarios.

## Dependency and browser installation evidence

Phase 14B.1's isolated clean install hit npm **EIDLETIMEOUT**. This phase's controlled registry checks and focused package installation succeeded. Initial latest-tag metadata returned 1.65.1, but installation returned **ETARGET** for its `playwright@1.65.1` dependency. After explicit online metadata checks confirmed all three packages exist, this command succeeded once:

```sh
npm install --save-dev --save-exact @playwright/test@1.58.2 --ignore-scripts --no-audit --no-fund --prefer-offline --fetch-retries=0 --fetch-timeout=60000
```

Manifest and lockfile agree on **1.58.2**. Lockfile changes only add Playwright's package family and optional `fsevents`; existing dependency versions were preserved. Installation synchronized the previously stale local Next/React modules with their already locked versions. A fresh `npm ci` was not rerun, and no dependency scans were requested/performed here.

One `playwright install --only-shell chromium` attempt downloaded Chromium headless shell 145.0.7632.6 (revision 1208) but stalled during extraction: two files remained unchanged for over 100 seconds, and the owned installer was still waiting after approximately four minutes. It was stopped (exit 143); its partial cache/archive were removed. The extraction root cause is **not established**. No repeated download was attempted. **Pinned Chromium installation/execution remains UNVERIFIED**; successful tests used existing system Chrome explicitly. Do not treat this as validation of the pinned browser revision or Linux.

## Focused validation and remaining scope

- Discovery: exactly four tests, one Chromium project.
- Four tests plus the single permitted successful repeat: 8/8 executions passed.
- Targeted TypeScript check passed:

  ```sh
  node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --types node playwright.config.ts e2e/reporter.ts e2e/smoke/fixtures.ts e2e/smoke/workflows.spec.ts
  ```

- Python AST syntax, `node --check` for both `.mjs` helpers/browser launcher, manifest/lock consistency, ignored artifact paths and `git diff --check` passed.
- Targeted ESLint passed for the new config/spec/fixture/reporter/browser files. Fixture callbacks use the name `provide` to avoid React Hook lint rules mistaking Playwright's callback for React's `use`; no lint rules were disabled.
- Direct test execution without a manifest and configuration with a non-loopback target both failed closed (exit 1) without starting infrastructure.
- Node 26 emitted a nonfatal Playwright loader deprecation warning (`DEP0205`). Execution still passed; use the project's CI Node version for later Linux verification.

No full Maven/frontend suites, production build, security scan or GitHub Actions run occurred. Production source, application migrations, existing tests and workflows were unchanged. No staging, commit, push, merge, deployment, hosted access or developer credential/database change occurred.

HTTP development cookies do not carry Secure; production HTTPS cookie/headers remain pending. Official Auth RLS is retained: these four scenarios do not prove runtime row visibility for team/invitation/outbox Auth lookups. Comprehensive tenant isolation, invitations, email delivery, expiry/refresh and production/hosted security remain outside scope.

## Deferred CI recommendation

After approval, use the existing workflow's Linux/Node toolchain, Java 25, Python and Docker; provision only the three required official images. Run `npm ci` then `npx playwright install --with-deps --only-shell chromium`, requiring success before tests. Reuse the backend job's matching-POM artifact for dependency libraries and offline compilation; do not rerun full Maven verification just for this harness. Execute `npm run test:e2e` with one worker and no production secrets. Allow roughly 1–3 minutes after prerequisites (local measurements above; Linux timing unverified), plus a bounded installation/startup budget.

Use always-run ownership-fenced cleanup on cancellation. Report sanitized outcomes and, if explicitly desired, masked synthetic failure PNGs only; never upload raw service logs, manifests, browser profiles, storage state, traces or request recordings. First verify pinned Chromium extraction and a fresh Linux smoke run. **No workflow was modified. Stop here pending approval for Phase 14C.**
