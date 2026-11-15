# Phase 14B / 14C — isolated Playwright QA

**Phase 14C finalization: Linux manual Chromium validation and the complete local core suite passed, including cleanup.** Automatic four-test smoke CI is now configured for main pushes and pull requests using the verified manual setup; its new event wiring has not yet run remotely. Optional manual diagnostics remain available. The macOS managed-browser limitation is nonblocking for Linux CI. The finalization section at the end supersedes earlier historical blocker/readiness statements, which are preserved as evidence.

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

This was the Phase 14B.2 recommendation; the Phase 14C implementation/status below supersedes it. Use the existing workflow's Linux/Node toolchain, Java 25, Python and Docker; provision only the three required official images. Require successful pinned-browser installation before tests. Reuse the backend job's current-commit artifact without Maven verification inside E2E. Allow roughly 1–3 minutes after prerequisites (local measurements above; Linux timing unverified), plus a bounded installation/startup budget.

Use always-run ownership-fenced cleanup on cancellation. Report sanitized outcomes and, if explicitly desired, masked synthetic failure PNGs only; never upload raw service logs, manifests, browser profiles, storage state, traces or request recordings. Phase 14B.2 made no workflow changes; Phase 14C changes are recorded below.

## Phase 14C execution evidence (2026-11-15, baseline `d2a1e6e`)

### Pinned Chromium: BLOCKED; no CI substitution

One bounded managed-browser attempt used a new explicit workspace cache, `frontend/.cache/ms-playwright`, instead of the default home cache. Playwright remains **1.58.2**, with Chromium headless shell **145.0.7632.6 / revision 1208**. The 95,530,994-byte official CDN archive downloaded completely and passed ZIP CRC validation. Observed SHA256: `8510b9b1575538aa6a092ed16d981738b2ebf52c5e41ea4c54a7ce16756cdcf5` (an observation, not an independently published checksum).

Extraction again stopped after ABOUT/LICENSE files; the installer exited **1** with `Unable to update lock within the stale threshold`. Changing cache location did not solve it. A small two-entry compressed ZIP completed with the pinned extractor. A deterministic 2 MB compressed entry instead left only 1,965,480 bytes and never resolved the extraction promise on local Node **26.13.0**; the unguarded probe process exited 0 without its completion sentinel. This reproduces an extractor/stream completion problem locally, independently of a corrupt Chromium download. It does **not** prove that Node 26 alone is the cause or that Node 24 solves it.

An isolated Node 24 comparison was attempted: official checksum metadata for `node-v24.22.3-darwin-arm64.tar.gz` was retrieved, but its one download timed out before checksum verification/execution. No downloaded runtime was executed and no global Node/dependency upgrade was made. No further browser download was attempted. Partial owned downloads/cache/runtime files were removed after recording evidence.

`scripts/e2e/install-chromium.py` now first runs that guarded 2 MB ZIP preflight (8-second sentinel deadline / 10-second process timeout). Local validation correctly returned **1 before any browser download**. Actual installation is limited to 240 seconds with a 30-second connection timeout, only Chromium headless shell, an explicit cache and owned-process termination. A stale-lock/parent error also signals its owned extraction group. There is no system-browser fallback in this installer; CI rejects `--system-chrome` entirely.

### Commands and results

From `frontend/`, supported commands now are:

```sh
npm run test:e2e:install                    # guarded pinned install; currently fails locally
npm run test:e2e                            # exactly four smoke tests; requires managed browser
npm run test:e2e:core                       # exactly three core tests; requires managed browser
npm run test:e2e -- --system-chrome         # explicit local-only alternative
npm run test:e2e:core -- --system-chrome
npm run test:e2e:core -- --system-chrome --scenario 05
node node_modules/@playwright/test/cli.js test --list --reporter=list
PROJECTFLOW_E2E_SUITE=core node node_modules/@playwright/test/cli.js test --list --reporter=list
```

Scenario filtering is allowed only for core tests; smoke cannot be filtered. The exact executed UI commands also supplied unique `--ownership-file /tmp/projectflow-phase14c-…-owner.json` paths for cleanup evidence. All execution used explicit existing system Chrome; no managed-browser or Linux test pass is claimed.

| Execution | Results | Wall time |
| --- | --- | --- |
| Smoke, `f08316e93a54` | 4/4 PASS, runner exit 0; case times 2.909 / 4.749 / 4.991 / 10.339 seconds | 58.369s |
| Initial core, `96345ac08b2a` | Switching failed at final reload; assignment PASS 11.997s; sprint PASS 16.061s; runner BLOCKED | 101.495s |
| First targeted selector attempt, `1f02741b1267` | Zero tests; anchored grep incorrectly matched Playwright's full title. Fail-closed runner exit 1; no pass claimed | 23.411s |
| Corrected switching-only, `12b6cbac4c3d` | Switching test PASS 13.790s; runner BLOCKED by cleanup warning | 39.966s |

No entire E2E suite was repeated. Only the failed case was targeted after its fix; no passing smoke, assignment or sprint scenario was rerun. Three core scenarios have passing **case** evidence across these executions, but there is no clean overall core-harness PASS in this phase.

### Added independent core workflows

- **Organization switching/project persistence:** one fresh account creates Alpha/Beta organizations and a project in each using UI controls. Scoped project lists, route-selected workspace and both persisted projects are checked after reload. The initial test reloaded before the final client navigation completed. It now waits for the hydrated selector, updated navigation href, expected URL and rendered Beta project before reloading. No assertion was weakened.
- **Task assignment/updates:** a separate owner creates a project/task, assigns the task to themselves through the member picker, edits title, description, priority and status, then verifies UI and API persistence after reload. This proves owner self-assignment, not multi-user delegation.
- **Sprint lifecycle:** a third account creates a sprint with runtime dates, plans a task with three points, starts the sprint, finishes the task and completes the sprint. Reloaded UI, persisted progress snapshot and CREATED/STARTED/COMPLETED history are checked.

Invitations/collaboration were not added: the narrow fixture still does not establish Auth RLS visibility for invitation/team lookups. No Auth policy, production route or application authorization change was introduced.

### Cleanup and portability

New `--ownership-file` records only a run ID, owned temporary path and completion status. Child processes inherit a run marker; credentials remain solely in the private fixture. Existing loopback bindings, role separation, V1–V7, real ES256 validation, resource labels and secret erasure are preserved. Core accounts are distinct from each other and from smoke accounts.

`cleanup-owned.py` is the Linux CI fallback. It validates the exact run ID, temporary-directory marker and each Docker resource label, terminates only Linux `/proc` process groups bearing that run's marker, then removes only the recorded run's containers/networks/volume/private workspace. Missing/completed manifests are no-ops. The workflow invokes it with `always()`; it does not prune/reset Docker or target developer services. `/proc` is intentionally Linux-only; the primary harness remains POSIX Darwin/Linux.

Smoke cleanup reported zero errors. Core attempts reported `owned-process-shutdown` even though secret directories were erased and existing container IDs were preserved. Inspection found no processes still referencing the failed workspaces. Review found an exit-versus-signal race: a group could disappear after the liveness check, causing an unhandled `ProcessLookupError`. Missing groups are now treated as stopped while permission/other failures stay visible; state polling also distinguishes exited zombies and allows bounded post-kill exit latency. A targeted real-process regression passed ten exited-group races plus termination of one live owned child. Historical cleanup exceptions were not typed, so this is a confirmed race fix, not proof of the exact historical exception. Future errors now record only their exception class.

No additional E2E run followed that cleanup fix. Thus integrated core cleanup remains **pending revalidation**, not silently relabeled successful. Final resource inspection and the targeted process regression are separate evidence. Completed-manifest fallback no-op passed locally; active `/proc` fallback, cancellation/crash recovery and full Linux E2E execution remain unverified. SIGKILL/host failure cannot guarantee an always-step will execute; the ownership manifest supports later fenced recovery.

### CI implementation: deliberately DISABLED

`.github/workflows/security-ci.yml` preserves the existing backend/frontend/secrets gates. It adds a disabled `e2e-smoke` job (`if: ${{ false }}`), not a new required check. On future manual workflow events only, the successful backend job can upload its verified JAR plus current Git SHA, with one-day retention. SHA-pinned official artifact actions were checked through read-only release/tag metadata: upload v7.0.2 and download v8.0.2. No GitHub settings or branch protection changed, and no workflow run was triggered.

The prepared job uses Ubuntu 24.04, Java 25, Node 24, locked npm dependencies, the guarded `--with-deps` managed Chromium installer, and only the three isolated fixture images. It downloads the same workflow's backend artifact. `--built-commit-file` requires the current Git SHA, a matching embedded POM and an unchanged tracked backend; it extracts trusted current-build classes/resources/libraries and **does not invoke Maven at all**. Local commands retain targeted offline compilation by default. CI artifact reuse has only static validation, not an executed CI pass.

Only the four smoke tests are wired into CI; core tests remain opt-in and separate. The job has a 15-minute total limit, bounded install/image/test steps, one browser worker, zero retries and always-run fenced cleanup. There are no production/hosted secrets, auth-state reuse, trace/video/network uploads or raw-log artifacts. Generated browser/test artifacts are ignored by Git and ESLint.

### Final checks and next actions

Python/Node syntax, smoke/core discovery (4 and 3 tests), corrected one-case discovery, targeted TypeScript/ESLint, YAML syntax and `git diff --check` passed. A negative ZIP preflight and the focused process-cleanup regression passed their expected fail-closed/safe outcomes. Full actionlint/GitHub workflow execution was not available/performed. No full Maven/frontend suites, production builds, scans or manual CI runs occurred.

**Not ready to enable CI or declare Phase 14C complete.** In order:

1. Obtain/use the existing workflow's Node 24 runtime; require the guarded ZIP preflight to pass before another browser installation attempt. Resolve the pinned-browser extraction blocker without changing Auth/JWT security.
2. Verify managed Chromium launch and one focused smoke run, then integrated core cleanup under the corrected signal handling. Do not repeatedly run passing suites.
3. Once pinned installation works, change the disabled job to **manual-only**, preserve manual artifact production, and obtain an actual Linux run after authorization. Only later consider push/PR gating; no branch-protection change is included.

Production HTTPS/Secure cookies, hosted headers/roles, comprehensive tenant isolation, invitations, expiry/refresh and production operational security remain unverified. Stop here; no commit, push, merge or deployment was performed.

## Final stabilization — 2026-11-15

This section supersedes the preceding readiness/cleanup status without rewriting earlier execution evidence. Existing uncommitted work was preserved. No application authentication, dependency version, hosted resource, developer database or repository setting changed.

### Managed Chromium recovery and isolation

Exactly one bounded recovery attempt was made, using a private **Node 24.22.3** runtime whose official archive SHA256 was verified against `nodejs.org/dist/latest-v24.x/SHASUMS256.txt`. No global runtime or application dependency was upgraded. The same pinned Playwright installer/cache was used; no system-browser substitution was made inside the installer.

The 2 MB ZIP preflight **passed on Node 24**, unlike the previously recorded Node 26 result. Managed Chromium installation nevertheless failed after **5.87s**, before successful extraction/launch, with the same `Unable to update lock within the stale threshold` error. The archive was not repeatedly downloaded. No second recovery/install attempt followed.

Targeted checks narrowed the remaining issue:

- The filesystem had approximately **37 GiB free** and **384 million free inodes**; there was no evidence of capacity/inode exhaustion.
- Requested/stat-observed directory modification timestamps matched under Python, Node 26 and Node 24.
- The pinned lock library held and released standalone locks for 6.5 seconds under Node 24, both in temporary storage and a fresh workspace-cache directory, including after importing the browser registry. These probes did not download browsers.
- Combined with the earlier valid Chromium ZIP CRC, successful Node 24 ZIP preflight, and failure during the real installer's cache-lock coordination, this isolates the remaining failure to the **local installer/cache-lock path**, rather than an application/Auth failure or an observed Chromium executable failure. The exact actor/reason changing the installer's expected lock metadata remains unresolved; standalone lock/cache checks do not reproduce it.

**Managed Chromium remains BLOCKED on this macOS setup. No successful pinned-browser launch is claimed.** The working system-Chrome mode is preserved and was explicitly selected for local validation. Linux installation/launch remains pending; Node 24 alone is not claimed to resolve the complete installer problem.

### Complete suites and cleanup investigation

Exactly one complete smoke run and one complete core run were performed in this stabilization pass. Both used Node **24.22.3**, Playwright **1.58.2**, existing system Chrome, fresh synthetic users and disposable Auth/PostgreSQL infrastructure. All business assertions passed:

| Run | Case results | Harness result / total time |
| --- | --- | --- |
| Smoke `c071dcfd0c0e` | 4/4 PASS: 2.758 / 5.213 / 4.843 / 9.859s | **PASS**, exit 0, cleanup errors 0, **56.430s** |
| Core `ef451b3ed988` | 3/3 PASS: switching 13.779s, assignment 13.473s, sprint lifecycle 16.950s | **BLOCKED**, exit 1, one teardown `PermissionError`, **67.284s** |

The core run is **not** relabeled an overall PASS. Its typed cleanup error enabled the next correction: `killpg(pid, 0)` can be denied during exited-group inspection, and a signal may race with group exit. Liveness now reads only `ps` group/state fields first. Missing/exited/zombie-only groups are stopped; an actual signal permission denial is ignored **only after an independent process-state check proves no living member remains**. Permission errors for living groups and process-inspection failures still block cleanup. No blanket `PermissionError` suppression was introduced.

A focused regression verified ten real exited groups, safe handling of a simulated dead-group permission denial, and propagation of the same denial for a living group. The correction was then verified through the actual integrated harness, without repeating business tests:

| Cleanup-only run | Result |
| --- | --- |
| Normal `d6b343606b44` | All services/browser plus a completed Playwright discovery child; **PASS**, exit 0, no cleanup errors, **23.538s** |
| Controlled failure `60b3e369731f` | Intentional failure after the same setup/discovery; harness correctly returned **exit 1**, no cleanup errors, **22.352s**; verification wrapper PASS |

Both cleanup-only checks used the normal ownership-fenced teardown, real disposable Docker resources, a real browser and actual child processes. They erased ephemeral secret directories, set the ownership manifest's `completed` flag and preserved existing running container IDs. The failure run recorded `Controlled cleanup verification failure`; it was not an ignored scanner/test/startup error. These checks prove teardown independently, **not a new full core-suite overall PASS**. No passing business suite was repeated after the teardown correction.

`--check-cleanup` and `--check-failure-cleanup` are explicit harness-only diagnostics. They require a Playwright fixture, are mutually exclusive, perform discovery rather than business tests, and cannot bypass the default four-test smoke gate. The normal diagnostic's exit status is determined after `finally`, so a teardown failure still makes it nonzero.

### Reproduction and exact validation paths

Use a trusted Node 24 installation on PATH; the temporary recovery runtime used here is removed after this session. From `frontend/`, create fresh ownership paths before every invocation:

```sh
e2e_owner_dir=$(mktemp -d "${TMPDIR:-/tmp}/projectflow-validation.XXXXXX")
npm run test:e2e -- --system-chrome --ownership-file "$e2e_owner_dir/smoke.json"
npm run test:e2e:core -- --system-chrome --ownership-file "$e2e_owner_dir/core.json"
npm run test:e2e -- --system-chrome --check-cleanup --ownership-file "$e2e_owner_dir/normal.json"
npm run test:e2e -- --system-chrome --check-failure-cleanup --ownership-file "$e2e_owner_dir/failure.json"
```

The last command intentionally exits **1**: inspect the sanitized report for the exact controlled-failure reason, `controlledFailureInjected: true`, `cleanupDiscoveryOnly: true`, empty `cleanupErrors`, `existingContainersPreserved: true` and `ephemeralSecretFilesErased: true`; the ownership manifest must say `completed: true`. Arbitrary nonzero exits are not successful cleanup checks. Do not rerun these passing checks just to reproduce already recorded evidence.

The actual executions used fresh `/tmp/projectflow-stabilization-{smoke,core,cleanup-normal,cleanup-failure}-owner.json` paths and an isolated, checksum-verified Node 24 PATH. No public/manual login endpoint or saved session state was used.

### Safe Linux validation path

The automatic `e2e-smoke` job remains `if: ${{ false }}`. Existing backend/frontend/secrets jobs and their gates are preserved. The existing workflow now accepts a Boolean `validate_e2e` input, **default false**. The new `e2e-linux-validation` job runs only when the event is `workflow_dispatch` **and** that input is explicitly true; it waits for all three existing jobs. This is experimental validation, not a required push/PR gate.

Both E2E job definitions have identical steps. Ubuntu 24.04, Java 25, Node 24 and Python >=3.10/Docker availability are explicitly configured/checked. Installation requires the guarded Playwright-managed Chromium path and Linux dependencies; `--system-chrome` is forbidden in CI. The same manual workflow run's backend JAR and Git SHA are downloaded; matching commit/POM and clean-backend guards remain in place, with no Maven invocation inside E2E. Bounded timeouts, generated local credentials, exactly four smoke cases, no sensitive artifact uploads and always-run ownership-fenced cleanup remain unchanged.

After review and after these changes are available on GitHub, an authorized human can use the Actions UI, select this workflow's reviewed ref and explicitly enable `validate_e2e`, or run:

```sh
gh workflow run security-ci.yml --ref <reviewed-ref> -f validate_e2e=true
```

**That command was not executed.** Actual Linux browser installation, artifact reuse, business execution and active `/proc` fallback remain unverified. Do not enable the automatic gate or change branch protection until that evidence exists. The prepared job fails closed on browser/fixture/coverage/cleanup errors.

### Final local status and limits

Targeted Python/Node syntax, TypeScript, ESLint and workflow YAML/semantic checks passed. Semantic checks confirmed that the original frontend/secrets jobs and original backend gate steps are unchanged, the automatic gate remains disabled, the manual input defaults false and both E2E step lists match. No full Maven verification, all-frontend suite, production build, scan or GitHub Actions run occurred.

Final inspection found **zero** processes referencing stabilization workspaces, private fixture directories, spike containers, networks or volumes. Developer PostgreSQL and all **nine** BossOwner containers remained running. The temporary Node 24 runtime was erased; incomplete task-owned browser extraction/lock entries were cleared while valid caches were preserved. A final cleanup warning would remain a blocker; the two post-fix integrated diagnostics reported none.

The guarded implementation is suitable for a local review/commit with its disabled gate and explicit experimental manual path. This is **not overall Phase 14C/CI PASS**: pinned macOS Chromium, actual Linux execution, and a clean full core-harness run after the final teardown correction remain unverified. Production/hosted security limitations from the earlier sections remain pending. No staging, commit, push, merge, deployment or repository-setting change was performed.

## Phase 14C finalization — 2026-11-15

Baseline **`1b13e7a`**, clean working tree before these finalization edits. This section supersedes the earlier pending Linux/core-cleanup status. Phase 14C implementation and its requested local/manual verification are complete; production/hosted verification is not implied.

### Verified Linux workflow #34

[GitHub Actions workflow #34](https://github.com/kaviigfr/ProjectFlow/actions/runs/43693540550) completed **SUCCESS**, on commit **`1b13e7a5af754afd977139edff22f99733161388`**, triggered by `workflow_dispatch` on 2026-11-15. Read-only GitHub API run/job metadata was inspected in this session; no new workflow was triggered and no raw logs or secrets were retrieved.

- **Manual Linux Chromium validation: SUCCESS**, 08:17:12–08:20:11 UTC, **2m 59s** for that job. Pinned Playwright-managed Chromium installation, backend artifact download, fixture prerequisites, isolated images, the four-test smoke step and ownership-fenced cleanup all succeeded.
- **Backend tests, build and dependency scan: SUCCESS.** Artifact provenance recording and upload succeeded.
- **Frontend tests, lint, types, build and dependency scan: SUCCESS.**
- **Redacted Git history secret scan: SUCCESS.**
- The old disabled automatic smoke job was skipped as expected in that historical run. Its skip is not counted as browser execution; the separate manual job supplies the Linux evidence.

The Linux job used the pinned **Playwright 1.58.2** managed Chromium setup, Ubuntu 24.04, Node 24, Java 25 and the existing Python/Docker checks. This establishes successful Linux installation and smoke execution, unlike the still-documented macOS extraction/cache-lock issue. These remote checks were not rerun locally.

### Final complete core execution: PASS

Executed exactly once from `frontend/`:

```sh
npm run test:e2e:core -- --system-chrome --ownership-file /tmp/projectflow-14c-final-core-owner.json
```

The ownership path was fresh for this execution; use a different fresh path when reproducing. Local macOS execution explicitly selected existing Chrome, with Node **26.13.0**, Playwright **1.58.2**, locked Next **16.4.6**, React/React DOM **19.3.1**. This was not a managed-browser or Linux core-suite claim.

| Core scenario | Result | Test time |
| --- | --- | --- |
| Organization switching and project persistence | PASS | 14.052s |
| Task assignment and representative updates | PASS | 11.216s |
| Sprint creation, planning, start and completion | PASS | 15.176s |

Run **`262b6e5cff66`**: **3/3 PASS**, runner **exit 0**, overall **PASS**, total **69.698s**, **zero cleanup warnings**. No fix or retry was needed. All three cases ran together with separate synthetic accounts and real UI/backend persistence.

The harness also verified real local ES256/JWKS/issuer/audience/subject/expiration compatibility, Spring identity and anonymous rejection, V1–V7, restricted runtime credentials, Auth/profile foreign-key persistence, OWNER memberships and a persisted completed task. The ownership manifest reported `completed: true`; the private fixture directory was erased.

Final independent inspection found **zero** processes referencing this run's workspace and **zero** spike-labeled containers, volumes or networks. Developer PostgreSQL and all **nine BossOwner containers** remained running. Existing running container IDs were preserved. This closes the previously pending full core-harness cleanup result; earlier failed runs remain historical evidence rather than being relabeled.

### Automatic smoke CI and optional diagnostics

The duplicate disabled/manual E2E job definitions are consolidated into **one `e2e-smoke` job**. Its steps are identical to the successful manual job from baseline `1b13e7a` / run #34; only the job's name/event condition and corresponding backend artifact-production conditions changed.

| Event | Smoke job and backend E2E artifact |
| --- | --- |
| Push to `main` | Enabled |
| Pull request | Enabled |
| `workflow_dispatch`, `validate_e2e: true` | Enabled as an optional diagnostic using the same setup |
| Manual invocation with input false/omitted | Disabled |
| Scheduled run | Disabled; existing scheduled quality/security jobs remain |
| Push to another branch | Not triggered by this workflow; job condition also excludes it |

The manual Boolean input remains **default false**. The existing workflow/Actions UI still provides the optional diagnostic; no separate infrastructure implementation is maintained. No branch protection or required-check repository setting was changed.

The smoke job waits for **backend, frontend and secrets** to succeed. Backend provenance/upload now uses the same event condition as the consumer, so main pushes and PRs have the verified executable JAR and commit stamp available. Retention remains one day. E2E downloads the current workflow's artifact, checks commit/POM/backend compatibility and reuses built classes/libraries with **no Maven verification or compilation inside the E2E job**.

The proven setup remains unchanged: managed Chromium with Linux prerequisites; isolated PostgreSQL 17 and official local Auth/Kong; runtime-generated credentials; ES256 security validation; separate migration/runtime roles; loopback bindings; one worker; zero retries; 15-minute job, bounded install/image/test operations; and `always()` ownership-fenced cleanup. Hard runner/host termination can still prevent an always-step from executing, as previously documented; the ownership manifest supports fenced recovery where available. Raw logs, traces, cookies, state and network captures are not uploaded.

**Exactly four smoke scenarios run automatically.** The three core business tests remain opt-in through `test:e2e:core` and are outside the automatic browser gate. No new application authentication endpoint, mock happy-path response, authorization exception or hosted credential was introduced.

### Focused checks and remaining limits

YAML/semantic checks passed for all of the following:

- The original frontend/secrets jobs and original backend test/build/scan steps are unchanged.
- Unified E2E steps exactly match the successful baseline manual job; no duplicate E2E infrastructure job remains.
- Eight event/input cases cover main/other pushes, PRs, manual true/false/omitted and scheduled execution. Artifact production uses the identical consumer condition.
- Read-only permissions, all-three-job dependencies, bounded timeout, four-smoke command and `always()` cleanup are preserved.
- `git diff --check` passed. Frontend and Python sources were unchanged, so additional TypeScript/ESLint/Python checks were unnecessary under the targeted verification limit.

Only one local core E2E run occurred. No local smoke repeat, browser download, full Maven verification, all-frontend suite, production build or scan ran in this session. Existing workflow metadata was read; no manual Actions run was triggered. Only the workflow and this QA guide were edited. Nothing was staged, committed, pushed, merged or deployed.

**Safe to commit these finalization changes.** The newly configured automatic event path still awaits its first natural push/PR execution; do not claim a new remote automatic run has passed. Managed Chromium on macOS remains a documented local limitation, not a Linux CI blocker. Core workflows were verified locally, not on Linux. Production HTTPS/Secure cookies, hosted headers/database privileges/role separation/tenant isolation, invitation/Auth RLS lookups and broader operational security remain subject to the hosted verification guide and are not certified by Phase 14C.
