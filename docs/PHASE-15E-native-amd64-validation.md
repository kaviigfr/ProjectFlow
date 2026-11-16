# Phase 15E — manual native AMD64 memory verification

Prepared 2026-11-15; evidence updated **2026-11-16**. **Native CI verdict: PASS** for commit `1daba143e25ff91b99713b43fb019c2dfb74410c`. Actual Render hosting and hosted Supabase readiness remain **UNVERIFIED**. The update records verified run results supplied by the project owner; this documentation-only session made no hosted requests or artifact downloads and did not start applications, touch Docker/databases, trigger CI, commit or push. Historical preparation and repair evidence below is retained with its original scope.

## Verified native AMD64 evidence — recorded 2026-11-16

- [Successful main security/quality CI: 43830992668](https://github.com/kaviigfr/ProjectFlow/actions/runs/43830992668).
- [Successful native AMD64 validation: 43833735624](https://github.com/kaviigfr/ProjectFlow/actions/runs/43833735624).
- Verified commit: `1daba143e25ff91b99713b43fb019c2dfb74410c` for the supplied evidence; it also matches local HEAD at documentation review.

| Measurement / check | Verified result supplied |
| --- | --- |
| Platform | Native Linux AMD64, existing `ubuntu-24.04` manual validation |
| Artifact image build | **16 seconds** |
| Startup to healthy HTTP response | **15.549 seconds**, health **200** |
| Container memory limit | **536,870,912 bytes / 512 MiB** |
| Peak accounted memory | **244,113,408 bytes / 232.80 MiB** |
| Available peak headroom | **54.5303%**, approximately **279.20 MiB** |
| Existing acceptance threshold | Peak ≤85% of limit (**435.20 MiB**): **PASS** |
| Idle observation | **61.017 seconds**, exceeding the 60-second minimum |
| Authentication / invalid-token checks | **PASS**, including the workflow's positive identity and negative JWT checks |
| Organization/database persistence | **PASS** |
| Restricted database fixture / V1–V7 | **PASS**, seven migrations |
| OOM events | **Zero** |
| Cleanup | **PASS** |

Peak conversion and headroom were independently recalculated locally from the supplied byte counts. Idle minimum/maximum memory, process RSS, image digest, artifact checksum and exact run-completion timestamps were not supplied or retrieved in this session and are not invented here. The date above is the evidence-recording date, not a claimed workflow completion timestamp. Existing diagnostic retention/provenance procedures remain applicable; preserve the redacted run record before artifact expiry.

This closes the **native CI small-workload memory gate** that ARM64 and emulated AMD64 evidence could not close. It does not relabel Phase 15D's emulated headroom failure as a pass. Real ES256 test signatures and local database restrictions do not prove hosted Auth settings, browser-role denial or deployed tenant isolation. One CPU, synthetic fixtures and roughly one minute idle do not establish Render Free fractional-CPU performance, cold starts, long-term/concurrent load or Supabase network behavior. Even this CI startup exceeded the application's existing 10–12 second proxy bounds; actual Render cold-start/retry UX remains an acceptance gate, without weakening timeouts or replaying writes.

For remaining gates and a strictly read-only hosted audit checklist, see [Phase 15F hosting readiness](PHASE-15F-hosting-readiness.md). No deployment authorization is implied by this PASS.

## Why native measurement was needed

[Phase 15C](PHASE-15C-hosting-validation.md) passed a native ARM64 small workload with a 309.61 MiB peak. [Phase 15D](PHASE-15D-amd64-validation.md) passed functional checks through AMD64 emulation but peaked at 503.07 MiB, failing the existing 15% headroom target. Those historical results alone did not establish native AMD64 capacity; the native run recorded above now supplies the bounded CI evidence. This workflow uses GitHub's standard **`ubuntu-24.04` X64 runner**, not `ubuntu-24.04-arm`, and installs no QEMU/binfmt/emulation setup. Host `uname`, Python host architecture and Docker-daemon architecture must all indicate Linux AMD64. The application image and running process are also checked.

Workflow: **Native AMD64 memory validation (manual)**, file [native-amd64-memory.yml](../.github/workflows/native-amd64-memory.yml). Only `workflow_dispatch` is declared; the job accepts `main` only. No push, PR, schedule or workflow-run trigger is added. Existing security/quality, automatic four-case Chromium smoke and manual E2E workflows are unchanged. This is an optional diagnostic, not a newly required gate.

## Artifact provenance — no Maven build

Input `source_ci_run_id` must identify a **completed successful main-push run of `.github/workflows/security-ci.yml` at exactly the manual workflow's commit SHA**. The helper reads metadata using the job's short-lived token with `actions: read` and `contents: read` only. It rejects PR, unrelated, failed, running and stale-commit source runs. It never prints token values or the complete API response.

The pinned download action retrieves the existing **`e2e-backend`** artifact from that run. The existing artifact retention is **one day**; an expired/missing artifact fails closed, with no fallback to an old local JAR or ad hoc Maven build. A downloaded `backend.commit` must equal `GITHUB_SHA`. The helper verifies the single intended executable JAR name, JarLauncher/Start-Class, absence of stale duplicate application classes, matching embedded POM and matching default/free properties. It records the actual JAR SHA-256 and commit in diagnostics. Source CI's successful conclusion and artifact service establish the reuse boundary; these metadata checks are not a new independent compilation or supply-chain attestation.

The existing [artifact Dockerfile](../backend/Dockerfile.artifact) builds once with `--platform=linux/amd64 --network=none`, recompiling only the existing deployment guard and copying the JAR. There is **no Maven invocation, new dependency build or change to the artifact/source Dockerfiles**. Production base images remain digest-pinned. PostgreSQL 17 and Node 24 protocol-fixture tags are pulled once with explicit time limits; their resolved IDs are recorded by the fixture probe. These mutable fixture tags are a reproducibility limitation, separate from the pinned application base images.

## Runtime and checks

The Python harness provisions only resources with a random per-run name and `projectflow.native-memory` ownership label: one network, one named data volume and PostgreSQL/JWKS/application containers. API and database host ports bind only loopback. Generated database credentials, TLS CA/server material and ES256 signing keys/tokens remain in a private temporary directory. Nothing targets an existing database.

- PostgreSQL 17 uses TLS with certificate/hostname verification. Separate synthetic migrator/runtime principals have no superuser, bypass-RLS, role/database creation or escalation membership. The migrator applies V1–V7; runtime receives application DML, not schema ownership or Flyway history access.
- A synthetic minimal `auth.users` table supports the actual V1 foreign key; RLS is enabled. Runtime receives **no Auth SELECT grant** for the invitation-disabled workload. This is not proof of managed Supabase Auth row visibility.
- An isolated HTTPS fixture supplies real ES256 signatures/public JWKS. Application responses must accept the intended subject and reject anonymous, expired, wrong-audience and corrupted-signature tokens with 401. This does not simulate real Supabase login/refresh/revocation or SMTP.
- The actual application must start once, return health UP/200, provision its profile, create/list an organization and persist it in PostgreSQL, independently checked with SQL. Idle health must remain 200 for at least 60 seconds.
- The application runs the unchanged entrypoint/profile as UID 10001 with **512 MiB**, **zero swap**, one CPU and 128 PIDs. Its root filesystem is read-only with a 64 MiB `/tmp`. The helper verifies effective cgroup limits, x86_64/non-root execution and launch-policy flags.
- Existing 192 MiB heap, 128 MiB metaspace, 32 MiB code cache, 24 MiB direct memory, 512 KiB stacks and Serial GC remain unchanged. Hibernate validates; Flyway, invitations and HTTP dispatch remain disabled. ES256/audience, CORS and all authorization behavior remain intact.

Samples record elapsed time, cgroup `memory.current`/`memory.peak`, OOM/limit-event counters, process RSS/thread count and numeric `memory.stat` breakdown (including anonymous/file/cache categories). Startup duration is container start to first observed UP/200 and includes polling overhead. Idle is health-only polling, not a concurrent-load or long-term soak test. One CPU does not reproduce Render Free fractional-CPU scheduling, sleeping/cold-start behavior or Supabase network latency; a capacity PASS would not close those hosting gates. Process RSS is not substituted for container memory.

## Verdict enforcement

The harness exits nonzero for both **FAIL** and **UNVERIFIED**; scanner/network/prerequisite errors cannot produce a green capacity result.

| Result | Conditions |
| --- | --- |
| PASS | All required authentication/persistence/native/limit checks pass; at least 60 seconds idle; complete samples/state; no OOM, limit event, restart or unexpected exit; cleanup complete; peak ≤85% of 512 MiB |
| FAIL | Observed check failure, OOM/resource-limit event, restart/exit, incomplete cleanup, or peak above the existing 15% headroom gate |
| UNVERIFIED | Missing prerequisite/artifact, wrong/unavailable native platform, build timeout, or otherwise incomplete observation without an already known failed condition |

Threshold is **435.20 MiB** (456,340,275.2 bytes). Integer arithmetic accepts the largest whole-byte value below that boundary and rejects the next byte; rounding displayed MiB never changes enforcement. Known OOM/headroom/auth failures take priority even if the run ended before idle observation completed. There are no startup retries or automatic limit increases.

A workflow with skipped jobs, missing measurements, failed setup, or canceled execution is **not a PASS**, even if GitHub presents some successful prerequisite steps. The final cleanup step can keep the workflow red if recovery fails; a late fallback success never hides an earlier failed primary cleanup/test.

## Time bounds and cleanup

| Operation | Limit |
| --- | --- |
| Whole job | 40 minutes, leaving room for bounded cleanup/upload after normal stage failures |
| Checkout / Java setup | 2 / 3 minutes |
| Source metadata / download / artifact checks | 2 minutes each; individual helper subprocesses normally 30 seconds |
| Each protocol-fixture pull | 100 seconds plus 15-second kill allowance; four-minute step cap |
| Image build | 300 seconds plus 30-second kill allowance; six-minute step cap |
| Fixture database / HTTPS readiness | 40 / 20 seconds |
| Separate migration | 60 seconds |
| Startup | 180 seconds; individual HTTP calls four seconds |
| Complete fixture/check process | 420 seconds plus 45-second termination allowance; nine-minute step cap |
| Fallback cleanup | 150 seconds plus 15-second kill allowance; three-minute step cap |
| Artifact upload | Three minutes |

A durable ownership manifest is written **before** Docker resources are created. Primary `finally` cleanup and a separate **`if: always()`** fallback inspect exact names and labels before removal, remove containers before the named volume/network, and refuse mismatches. Private workspaces require their own matching marker and safe temporary path; files are retained if resource cleanup fails rather than deleting evidence underneath live resources. Cleanup is idempotent; no global prune, anonymous volume sweep or unowned process/container removal occurs. SIGINT/SIGTERM enter primary cleanup. A canceled step has a later fallback where GitHub permits it.

Hard runner loss/forced job termination cannot guarantee execution of Python or an `always()` step. GitHub-hosted runner teardown is the final isolation boundary. This is not a persistent self-hosted-runner cleanup guarantee; the workflow must remain on the standard ephemeral runner. No local Docker run was attempted merely to test an ARM host's rejection.

## Diagnostics and secret handling

The only uploaded paths are `native-memory-diagnostics/*.json` and `diagnostics.log`, retained seven days in `native-amd64-memory-RUN_ID-ATTEMPT`. They contain:

- Redacted/fixed stage and verdict codes, build duration/status, provenance SHA/checksum, resolved application/fixture image IDs.
- Numeric startup/idle/memory samples/headroom, boolean API/privilege/native checks, OOM/restart state and cleanup outcomes.
- Fixed checkpoint JSON lines and fixed exception type names/known log flags, never exception messages or full raw logs.

Raw application/PostgreSQL/JWKS logs, environment files, Docker inspect dumps, HTTP bodies, user IDs, cookies, tokens, keys and credential workspaces are **not uploaded**. Commands capture output internally and replace errors with fixed messages. Temporary build output is kept outside the uploaded directory; failed builds expose only a sanitized stage/exit/duration result. Migration passwords and truststore passwords are passed privately; the issuer runs as the runner UID so Linux token file permissions remain private/readable to the harness. Do not broaden the artifact glob or enable shell tracing for debugging.

## Manual execution — future authorized action

1. Review and publish these changes through normal human-controlled Git operations; nothing is committed/pushed here. The dispatch workflow must exist on the default branch.
2. Wait for the existing automatic main security/quality workflow to succeed at that **same commit**, and identify its run ID while its one-day `e2e-backend` artifact remains available. A previous green commit is deliberately rejected. If artifacts expire, an authorized operator must arrange fresh existing CI evidence; there is no automatic rerun/fallback here.
3. Confirm included GitHub Actions minutes/billing controls before invoking a private-repository hosted runner. This introduces no paid plan/resource, but runner usage may consume included quota; stop if execution would require paid usage.
4. In Actions, select **Native AMD64 memory validation (manual)** → **Run workflow** → branch **main**, and provide `source_ci_run_id`. Or, after authorization:

```sh
# Replace the value with the successful SAME-COMMIT main security CI run ID.
SOURCE_CI_RUN_ID=REPLACE_WITH_RUN_ID
gh workflow run native-amd64-memory.yml --ref main \
  -f source_ci_run_id="$SOURCE_CI_RUN_ID"
```

5. Inspect the actual run/jobs and download its sanitized diagnostic artifact. Accept only complete native measurements with PASS and successful cleanup; preserve run URL, SHA, timings, peaks and verdict as new evidence. The successful run above is now recorded; use this procedure only for a separately authorized future revalidation.

**Not invoked in this session.** No GitHub settings/branch protections or automatic workflow behavior changed.

## Focused local evidence and remaining blockers

- **16 policy/provenance/cleanup tests PASS**, covering exact threshold bytes, prior ARM/emulated examples, incomplete metrics, early OOM/exit/restart/auth failures, ARM-host rejection, CLI/subprocess value leakage, stale/untrusted source runs/artifacts, stale duplicate application classes and ownership/idempotency safeguards. Docker, GitHub and databases are mocked/not accessed by these tests.
- Python syntax, workflow YAML/dispatch/permissions/timeouts/action-pin/step-order checks, extracted shell syntax, diagnostic-upload allowlist, fixture permission policy and `git diff --check` are validated locally.
- Existing automatic CI, application sources, Dockerfiles, migrations, credentials and E2E suites remain unchanged. No native Docker build, full test suite or browser run was repeated locally.

**Current status:** the supplied successful main/native runs close the initial native-execution, same-commit CI provenance and measured-headroom prerequisites. Future reruns still require fresh eligible artifacts and available included quota. Hosted PostgreSQL/Auth/tenant/HTTPS/email/backup/operations gates remain independent and pending. This is not permission to deploy to Render, Vercel or Supabase.

**Native memory verdict: PASS for the recorded CI workload. Hosted deployment readiness: pending.** The workflow/harness preparation was previously safe to commit; this evidence update changes documentation only.

## Historical CI blocker investigation — commit `5014360`

Read-only remote evidence: [main CI run 43716279035](https://github.com/kaviigfr/ProjectFlow/actions/runs/43716279035) and [native workflow validation run 43716277917](https://github.com/kaviigfr/ProjectFlow/actions/runs/43716277917), both at `50143609ec56073c6fcf2665fd6ca9011d521e79`. Backend and frontend jobs succeeded; the secret job failed and smoke was consequently skipped. No new run was triggered during this investigation.

### Secret scan: two confirmed false positives

Gitleaks **8.30.1**, the same checksum-pinned version used in CI, reproduced these findings. Historical source inspection established that each flagged line is deployment-security policy prose, not a credential assignment, issued token, private key or password. Candidate values are deliberately not repeated here.

| Historical path | Commit | Rule / original line | Classification |
| --- | --- | --- | --- |
| `docs/PHASE-15C-hosting-validation.md` | `cb7482a7f4310537e17464e26e0330b66cbcc3a3` | `generic-api-key`, 76 | PostgreSQL TLS/certificate validation policy prose; false positive |
| `docs/PHASE-15B-free-hosting.md` | `231df8213028a3999c36afb9a848ddf2bb775939` | `generic-api-key`, 136 | HTTPS/cookie/header verification policy prose; false positive |

Added root `.gitleaksignore` entries containing only the exact two historical commit/file/rule/line fingerprints. No whole-file/path/rule exclusion, global allowlist, scanner severity change or history rewrite was introduced. Future/new matches in those files remain blocking. No real-secret finding was established by these two records; **rotation/revocation is not required for them**. This is not a claim that unrelated credentials outside the scan have been audited.

Remote redacted logs confirm **43 commits scanned / two findings**. The local `--all` ref set has **41 reachable commits**, where the same two historical findings were reproduced before exclusions and zero remained afterward. The count/coverage difference was not resolved in this pass; no extra remote refs were fetched, and the local scan is not represented as inspection of all 43 CI commits. The unchanged CI command still scans all reachable refs with full checkout history and `--redact=100 --exit-code=1`.

Post-fix local history scan exit **0**, zero findings. A generated, non-provider-issued high-entropy test value placed in a disposable copy of the same documentation path produced **one `generic-api-key` finding / exit 1**, demonstrating that the exact exclusions do not suppress future findings or disable the rule. The temporary fixture and redacted reports were erased; no raw finding value was printed or retained. An initial conventional example-pattern fixture was not detected and was replaced with the generated rule-specific enforcement fixture rather than claiming that example exercised the gate.

### Native workflow: invalid expression context

GitHub recorded failure before jobs executed: the native run's check suite had **zero check runs/jobs**, and `gh run view` identified a likely workflow-file issue. Its event is recorded as `push` for validation of the new file; this is not evidence that a normal native job ran on a push. The read-only run/check-suite APIs did **not** expose the detailed parser annotation. No remote parser message is invented here.

The configuration defect is independently confirmed: `runner.temp` was referenced in `jobs.native-memory.env` (original lines 25–26), where `runner` is not an allowed context. The [official context-availability table](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability) permits it in steps but not job-level `env`. Checksum-verified **actionlint 1.7.12** reproduced both references as expression errors before the fix, explicitly reporting that the `runner` context is not allowed there. Structural YAML parsing alone had missed this semantic defect.

Minimal fix: remove those two job-level values and initialize the same diagnostic/ownership paths from shell `$RUNNER_TEMP` in the first bounded runner step, exporting them through `$GITHUB_ENV`. Create the allowlisted diagnostic directory with a fixed UNVERIFIED initialization record so early failures have safe evidence. Step-level `${{ runner.temp }}` artifact paths remain valid. No permission/action-version, trigger, source-provenance, memory/JWT/API, 15% gate or cleanup-policy change was needed. All four pinned action commit IDs were confirmed to exist through read-only GitHub API calls.

### Focused remediation verification

- Before fix: actionlint exit **1**, exactly two illegal context references. After fix: **exit 0**, with no ignored expression errors. The local binary's official release SHA-256 was verified before execution; only optional external shellcheck/pyflakes integrations were disabled, with shell/Python syntax checked separately.
- Complete workflow YAML, extracted Bash syntax, all step bounds, read-only permissions, manual-only/main-only behavior and always-run cleanup/upload policies: **PASS**.
- Existing **16** provenance/memory/secret-safe-error/cleanup unit tests: **PASS**. Python syntax checks pass. No Docker, app process, browser or database was started.
- Gitleaks exact history exclusions and new-match enforcement: **PASS** as scoped above. Existing `security-ci.yml` and all application/harness behavior remain unchanged.
- `git diff --check`, changed-file secret checks and documentation link/fence checks: **PASS**.

Files changed for this repair: `.gitleaksignore`, `.github/workflows/native-amd64-memory.yml`, and this report. No hosted resource, credential, GitHub setting or existing container was changed; no staging, commit, push or Actions trigger occurred.

**Human next steps:** review the two exact false-positive exemptions and workflow diff, publish through normal approved Git operations, allow the existing main CI to finish successfully, then manually invoke native validation using that new same-commit run's unexpired artifact. Do not reuse failed run 43716279035 as provenance or dispatch against an older commit. No rotation/revocation or history rewrite is indicated by these false positives.

**Historical repair status:** it was safe to commit with remote recovery then unverified. The successful main/native runs recorded above now supersede that pending status; the original investigation remains historical evidence.
