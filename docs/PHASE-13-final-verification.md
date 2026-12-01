# Phase 13 — security verification and CI evidence

## Completion summary — local implementation and CI COMPLETE

**Phase 13 local security verification milestone: COMPLETE**, supported by the
existing implementation, disposable PostgreSQL regressions, local macOS/Linux
verification and successful three-job CI run
[43608201898](https://github.com/kaviigfr/ProjectFlow/actions/runs/43608201898)
for main commit `41d473c08f94e0ef686fce61c02107e5219780a7`.
This completion records existing evidence; no tests or CI were rerun for it.
**Hosted/production security verification: PENDING.** Local completion does not
establish production security or deployment readiness.

Workspace context supplied for this finalization: `projectflow-postgres-dev` is
running on port 55432, no Spring Boot backend is running, and no datasource URL is
set in the current terminal. These facts were not independently probed in this
documentation-only pass. Container availability does not prove an active backend
connection, role separation, deployed migrations or hosted tenant isolation.
The datasource is environment-controlled and Flyway defaults to enabled; no backend
startup, database connection, configuration change or migration was attempted.

### Deployment security checklist — all PENDING

- [ ] Verify the actual hosted database identity, V1–V7 migration state and
      certificate-verified connection/pooler configuration.
- [ ] Verify separate runtime/migration principals and secret custody, runtime
      Flyway disabled, and runtime DDL, ownership and escalation restrictions.
- [ ] Verify current browser-role ACLs, Data API exposure, Auth column visibility
      and hosted cross-tenant authorization/RLS assumptions.
- [ ] Verify real HTTPS application/CDN headers, redirects, static assets and HSTS.
- [ ] Verify production invitation keys, rotation/restore evidence, worker settings
      and receiver idempotency without inferring them from local fixtures.
- [ ] Verify operational monitoring, erasure/retention, protected metrics and
      repository protection requirements; retain separate moderate-advisory triage.

The [hosted verification guide](PHASE-13-hosted-verification.md) is preserved for
future deployment review. Its SQL and header commands remain **unexecuted/pending**;
the previously recorded public JWKS discovery is limited evidence, not a hosted
security approval. No production security claim or Phase 14 work is included.

## Current Phase 13 status — verified main CI

**Latest focused read-only review (2026-11-14):** current main HEAD
`41d473c08f94e0ef686fce61c02107e5219780a7` already passed all three jobs in
[run 43608201898](https://github.com/kaviigfr/ProjectFlow/actions/runs/43608201898)
(completed 15:08:04 UTC). No local suite or Actions run was repeated. The first-green
milestone below remains valid historical evidence.

| Final checklist | Status / remaining evidence |
| --- | --- |
| SEC-002 bounded authorized collections | **VERIFIED source/local/CI**; hosted foreign-tenant GET behavior pending |
| SEC-003 encrypted transactional outbox | **VERIFIED source/local/CI**; hosted V7/ACLs, worker configuration, key/restore custody, receiver idempotency and monitoring pending |
| SEC-004 lock ordering/concurrency | **VERIFIED source/local/CI**; no claim of a hosted concurrency exercise |
| SEC-005 browser headers | **VERIFIED source/production-preview CI**; real HTTPS app/CDN headers and HSTS pending |
| SEC-006 scanning | **VERIFIED existing remote CI**, pinned tools, Java package sentinels, severity/error gates and history scan; moderate advisories remain separate |
| SEC-001 role separation/DDL denial | **VERIFIED disposable fixture only; HOSTED PENDING**. Flyway defaults ON with the datasource; dedicated runtime/migration deployment separation is not enforced by source |
| Supabase Auth public key discovery | **VERIFIED read-only now**: HTTP 200, one ES256 public key; actual backend issuer/audience and least-privilege Auth reads pending |
| Browser DB isolation / Data API | **PENDING fresh hosted evidence**: profile metadata probes returned 401, which proves neither grants nor schema exclusion; earlier evidence predates V7 |
| Hosted access and endpoint discovery | Supabase management listing failed; no DB access profile or remote app origin available. GitHub has zero deployment records; local app origins are loopback. Headers/ACLs not claimed passed |

See [exact pending human queries and header commands](PHASE-13-hosted-verification.md).
This run fetched public JWKS and Data API metadata only; it read no application
rows and changed no hosted state. Role/ACL/RLS, Auth visibility, default grants,
secret-process separation and deployment checks must use actual operator evidence.
Tenant isolation remains application-enforced: no tenant RLS is provisioned by
V1–V7, and a trusted runtime DML principal spans tenants. No connection strings,
keys, tokens or sensitive environment values are included. Hosted deployment
clearance remains **PENDING**, independently of successful main CI.


**Verification date: 2026-11-14 (UTC and Asia/Colombo). Overall CI conclusion:
SUCCESS.** Authenticated read-only GitHub metadata and job logs independently
confirm [Actions run **43594153419**](https://github.com/kaviigfr/ProjectFlow/actions/runs/43594153419)
for main commit **`8d650182e58e96999bb241e2e2df5085e43d5794`**. The push run started
at **12:18:24 UTC** and completed at **12:21:18 UTC** (17:51:18 Asia/Colombo).
Every recorded step in all three jobs concluded success:

| Job | Conclusion | Evidence |
| --- | --- | --- |
| Backend tests, build and dependency scan | **SUCCESS** | 196 tests, zero failures/errors/skips; package build; fresh vulnerability and Java DB downloads; completed Trivy scan and actual Java sentinel coverage guard |
| Frontend tests, lint, types, build and dependency scan | **SUCCESS** | 154/154 tests, zero skips; lint, route type generation, tsc, production build, eight production-header responses and HIGH/CRITICAL npm audit all completed |
| Redacted Git history secret scan | **SUCCESS** | Gitleaks scanned 30 reachable commits in the remote checkout; no leaks found |

The npm audit still reports seven moderate tooling findings; success refers to the
unchanged HIGH/CRITICAL gate, not zero advisories. Java analysis and required DB
initialization completed on the real hosted runner. Earlier local 21-commit scans,
download failures and READY TO RETEST/UNVERIFIED CI statements below are historical;
this exact main commit now has independent remote success evidence.

**Phase 13 implementation and main CI verification are complete.** Outstanding
Dependabot changes are separate dependency-maintenance decisions; they do not
invalidate the verified baseline. Successful isolated CI is **not hosted deployment
clearance**: Supabase ACLs/RLS and runtime/migration credentials, real webhook
idempotency, production encryption-key rotation/recovery, monitoring, ingress/TLS
and repository protection settings remain unverified as documented below.
No Phase 14 work is included. The Dependabot review at the end is the latest PR
snapshot; earlier PR matrices are retained as dated investigation history.

**2026-11-14, Asia/Colombo · baseline `main` / `a709732`, initially clean.**
Restricted-role operation and security gate behavior passed in the initial local pass.
**Local Java recovery result: PASS**, completed in the `7dfd94e` recovery follow-up below:
95 detected Java packages, zero HIGH/CRITICAL findings, scanner exit 0. The original
download failures are retained as historical evidence. This is **not production deployment clearance**.

No hosted Supabase/database access, existing credential/role changes, existing process
restart, staging, commit, push or deployment. All database writes, role creation and
denied-DDL probes used new disposable PostgreSQL 17 containers. Test credentials/keys
were generated ephemerally. Builds/previews used fresh temporary source copies.

## Confirmed PASS items

| Check | Actual evidence |
| --- | --- |
| Full backend verification | Maven `verify`: **196 tests, 0 failures/errors/skips**, executable JAR built; includes 8 new privilege tests |
| Non-owner runtime works | Actual Spring datasource `current_user=pf_runtime`; profile provisioning, organization/project/task/audit operations, invitation enqueue/accept/revoke and worker operations passed |
| Runtime cannot administer DB | No superuser/CREATEDB/CREATEROLE/replication/BYPASSRLS, role memberships, application table ownership, schema CREATE, grant option, TRUNCATE, REFERENCES or TRIGGER privileges |
| Runtime DDL/elevation denied | CREATE/ALTER/DROP application tables, CREATE schema/temp table/role, SET ROLE migration and ALTER ROLE SUPERUSER all rejected with SQLSTATE **42501** |
| Separate migrations work | V1–V7 applied with `pf_migration`, a non-superuser owner of the pre-created projectflow schema; its own CREATE/ALTER/DROP canary succeeded; runtime Flyway execution failed as expected |
| Browser table/column isolation | `anon` / `authenticated` have no projectflow schema USAGE/CREATE, table or column privileges; actual outbox/nonce-table SELECT probes denied |
| Function permissions | V1–V7 define no custom application functions. A fixture-only future-function canary had no browser EXECUTE privilege and could not be called; migration-role global function defaults revoke PUBLIC EXECUTE |
| Narrow Auth lookups | Runtime has schema USAGE plus column SELECT on exactly `id,email,email_confirmed_at`; verified-email acceptance and member-email checks work; SELECT *, password/metadata reads and Auth INSERT/UPDATE/DELETE denied |
| Migration Auth permission | Only Auth schema USAGE and REFERENCES(id) were needed for V1's FK; migration account could not read the Auth password column |
| Restricted outbox | Persistent nonce insert, atomic encrypted enqueue, SKIP LOCKED claims, retry/recovery, stale acknowledgment rejection, delivery and terminal erasure passed under runtime credentials |
| Application tenant checks | Foreign organization/project/invitation routes rejected under restricted credentials; existing Auth, tenant, pagination, lock-order and outbox regressions also passed |
| Scanner provenance | Repository installer downloaded **Trivy 0.76.2**, verified its pinned macOS ARM64 archive SHA-256 before execution; no floating release or insecure transport |
| Packaged Java inventory | Fresh JAR contains **92 nested library JARs**, including **spring-core 7.0.10** and **PostgreSQL JDBC 42.7.14**; inventory is not a Trivy detection result |
| Severity/error gate behavior | Actual pinned `trivy convert` on synthetic reports: clean/MEDIUM exit 0, HIGH/CRITICAL exit 1, malformed JSON exit 1; synthetic records are not real advisory evidence |
| Exact CI shell fails closed | Actual workflow shell with fixture scanner: complete Java report 0; empty/wrong-type/partial report 1; scanner error 2; finding exit 1 propagated |
| Existing security regressions | **8 frontend security tests passed**, 0 failures/skips, including actual CI coverage guard and browser CSP behavior |
| Production headers | Fresh isolated production build passed; preview verified **8 actual page/redirect/error/API/static responses** |
| Current npm high/critical gate | Public npm audit: **0 HIGH/CRITICAL, 7 moderate**, no audit error; moderate tooling findings remain separate from Java |
| Source hygiene | Installer shell syntax, changed-file whitespace and `git diff --check` passed |

The new [DatabasePrivilegeIntegrationTests](../backend/src/test/java/com/projectflow/backend/DatabasePrivilegeIntegrationTests.java)
never accepts an external database override. Bootstrap creates the schema/Auth stub
with container-admin credentials, applies real migrations through a distinct migration
connection, then binds Spring solely to the restricted runtime account with Flyway
OFF. The same test JVM necessarily holds fixture bootstrap credentials; this is a
connection/ACL proof, not proof of production secret-process isolation.

## Failed and UNVERIFIED items — initial pass

The Java download/analysis rows below are historical and are superseded by the
completed recovery follow-up. Hosted verification limitations remain open.

**FAILED completed functional/security assertions: none.** Expected 42501/Flyway
permission denials and synthetic severity failures are passing negative tests.
Database-download/scan errors below are blockers to advisory verification, not passes
or proof of zero vulnerabilities.

| Item | Status and evidence |
| --- | --- |
| Fresh vulnerability DB | **UNVERIFIED**: primary `mirror.gcr.io` download exceeded 3 minutes; official `ghcr.io/aquasecurity/trivy-db:2` retry hit external 180-second deadline, exit 124 |
| Java index DB | **UNVERIFIED**: mirror Java-only downloader exceeded its intended CLI timeout and was stopped after verifying its exact PID/command belonged to this run; official `ghcr.io/aquasecurity/trivy-java-db:1` retry also exited 124 at 180 seconds |
| Real packaged-JAR Trivy detection | **UNVERIFIED**: correct `rootfs` command failed at database initialization, exit **1**; no completed Java report was produced. Sentinel packages in a JAR or synthetic report do not establish successful analysis |
| Java HIGH/CRITICAL or lower findings | **UNVERIFIED**: neither advisory counts nor absence of findings can be claimed; Java DB/report availability is still a release blocker |
| Hosted Supabase ACLs/owners/defaults/RLS | **UNVERIFIED**: no hosted inspection. Local role names, grant behavior and Auth stub do not establish actual deployed privileges or RLS visibility |
| Hosted runtime/migration secrets | **UNVERIFIED**: actual DB_URL/account flags/role inheritance, TLS, pooler behavior, secret separation and startup overrides not inspected |
| Real webhook receiver | **UNVERIFIED**: durable acceptance, stable UUID/body deduplication for at least seven days, real credentials and email outcomes need an authorized nonproduction receiver check |
| Production keys/rotation/recovery | **UNVERIFIED**: no real keys provisioned/read; process configuration, custody, restore drills and retired-key/nonce-ledger procedures remain operator prerequisites |
| Production monitoring/ingress | **UNVERIFIED**: protected metrics export, alerts, cleanup capacity, reverse-proxy/CDN/TLS/HSTS behavior and actual origins need deployment checks |
| GitHub settings/execution | **UNVERIFIED**: no Actions run, branch-protection/required-check or Dependabot account-setting verification was performed |

## Database configuration and privilege conclusions

`application.properties` uses DB_URL/DB_USERNAME/DB_PASSWORD, Hibernate **validate**,
OSIV off, projectflow Flyway schema/default schema, and **Flyway enabled by default**.
No separate migration credentials are configured in the source. A DML-only runtime
must therefore explicitly set **`SPRING_FLYWAY_ENABLED=false`**. Without that override,
ordinary startup still attempts migration/history operations; the restricted account
cannot do them. Do not solve this by handing the runtime process owner credentials.

The tested local permission boundary was:

- Migration: owns only the pre-created application schema/objects; Auth USAGE and
  REFERENCES(id), no runtime membership in that role. Flyway history remains private.
- Runtime: application schema USAGE and SELECT/INSERT/UPDATE/DELETE on application
  tables, including both V7 tables, excluding Flyway history; Auth USAGE plus the
  three column reads above. No application DDL/ownership or grant option.
- Browser roles: no protected schema/table/column/function rights, including PUBLIC
  or inherited grants. Per-schema default table revokes and a **global** default
  function EXECUTE revoke were exercised; a schema-level function revoke alone cannot
  remove PostgreSQL's global PUBLIC default. Required catalog helpers such as
  gen_random_uuid remain usable; no blanket pg_catalog revocation is proposed.

These are fixture grants, **not a hosted grant script**. Review real object owners,
role membership, PUBLIC/default privileges, column grants, functions/SECURITY DEFINER
and Auth/app RLS first. Do not grant BYPASSRLS to make an Auth lookup work by assumption.
V1–V7 contain no custom functions, sequences or tenant RLS policies. The trusted
backend role can read/write across tenants by SQL design; tenant isolation is enforced
by application authorization, not by a per-request DB principal. Browser isolation
and confidential runtime credentials are therefore essential. The full service suite
and new cross-tenant routes verify that application boundary locally.

## Java scan and moderate findings — initial pass

CI correctly scans a dedicated directory containing the executable JAR with **rootfs**,
`--scanners vuln --pkg-types library --severity HIGH,CRITICAL --exit-code 1`, all package
metadata and a JSON guard requiring Spring Core and PostgreSQL entries of type jar.
GitHub's bash step uses fail-on-error behavior; scanner failures stop the step before
the guard. The full shell was tested with errors, not just regex-inspected. No
continue-on-error, ignore-unfixed, ignore finding, offline flag or scan suppression
was added. Required DB/network failures still fail CI. Sentinel checks are a minimum
coverage guard, not proof that every nested JAR was fully analyzed.

Both required databases were absent from this run's fresh cache after the bounded
attempts. An old vulnerability-only cache (updated 2026-11-13) exists in ignored build
artifacts; it was **not substituted for fresh verification**, and it has no Java index.
No additional retries, fabricated DBs, skipped updates or synthetic advisory reports
were used to turn the real scan into a pass.

npm's separate seven moderate findings remain in minimatch, typescript-eslint and
five @typescript-eslint packages. The audit identifies minimatch globparts amplification
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), range
`>=7.0.0 <11.0.1`, with dependent tooling affected transitively. npm reports fixes
available. No dependencies/lockfiles were changed, and no ignore was added. Plan a
separate lint-tool upgrade and rerun frontend checks. **Java moderate findings remain
unknown**, not zero.

## Actual commands and evidence

Evidence root: `/tmp/projectflow-final-verification-oxffiqy5`. It contains ephemeral
logs/reports/builds, not commit candidates. The backend copy excludes old target
artifacts; the frontend copy contains tracked files only, no env files, and reuses
installed node_modules by symlink. Test bootstrap explicitly supplies container URLs;
no test.database.url override was used.

```sh
# In the fresh temporary backend source copy:
./mvnw -B -ntp -Dtest=DatabasePrivilegeIntegrationTests test  # 8 passed
./mvnw -B -ntp verify                                      # 196 passed, JAR built
# From the repository frontend:
node --test --test-concurrency=1 tests/security-ci.test.mjs tests/security-headers.test.mjs tests/security-headers-interaction.test.mjs
npm audit --json --audit-level=high --fetch-retries=0 --fetch-timeout=30000
# In the fresh temporary frontend copy, with blank Supabase public values:
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_API_URL=http://127.0.0.1:9 NEXT_PUBLIC_SUPABASE_URL='' NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='' npm run build
# From repository frontend; starts/stops only its own preview:
PROJECTFLOW_PREVIEW_DIR=/tmp/projectflow-final-verification-oxffiqy5/frontend node scripts/verify-production-headers.mjs
# Repository root:
bash scripts/security/install-scanner.sh trivy /tmp/projectflow-final-verification-oxffiqy5/tools
bash -n scripts/security/install-scanner.sh
git diff --check
```

Pinned scanner commands (absolute executable below is the newly verified binary;
initial mirror DB attempts used the existing same-version pinned binary):

```sh
E=/tmp/projectflow-final-verification-oxffiqy5
TRIVY="$E/tools/trivy"
"$TRIVY" --cache-dir "$E/trivy-cache" rootfs --download-db-only --no-progress --timeout 3m
"$TRIVY" --cache-dir "$E/trivy-cache" rootfs --download-java-db-only --no-progress --timeout 3m
# Each official retry additionally had a Python subprocess timeout of 180 seconds:
"$TRIVY" --cache-dir "$E/trivy-cache" rootfs --download-db-only --db-repository ghcr.io/aquasecurity/trivy-db:2 --no-progress --timeout 3m
"$TRIVY" --cache-dir "$E/trivy-cache" rootfs --download-java-db-only --java-db-repository ghcr.io/aquasecurity/trivy-java-db:1 --no-progress --timeout 3m
# Actual scan, external timeout 20 seconds; fatal DB error, exit 1:
"$TRIVY" --cache-dir "$E/trivy-cache" rootfs "$E/java-scan" --scanners vuln --pkg-types library --severity HIGH,CRITICAL --exit-code 1 --no-progress --timeout 5s --list-all-pkgs --format json --output "$E/security-trivy.json"
# Actual CLI policy tests only; synthetic JSON inputs, not dependency analysis:
"$TRIVY" --cache-dir "$E/convert-cache" convert --format json --severity HIGH,CRITICAL --exit-code 1 "$E/gate-HIGH.json"
```

The variables above point to the evidence directory and freshly checksum-verified executable.
`scanner-gate-results.json` records NONE/MEDIUM/HIGH/CRITICAL/MALFORMED exit codes
**0/0/1/1/1**. `ci-failclosed-results.json` records the exact workflow shell's fixture
cases complete/empty/wrong-type/partial/scanner-error/finding-exit as **0/1/1/1/2/1**.
The fixture scanner is temporary test machinery, never installed into CI or production.

Other evidence: `privilege-tests.log`, `backend-verify.log`, backend
`target/surefire-reports/TEST-DatabasePrivilegeIntegrationTests.xml`,
`packaged-java-evidence.json`, `trivy-install.log`, `trivy-{java,vuln}-ghcr.log` and
`.exit` (both 124), `trivy-scan.log`/`.exit` (1), `npm-audit.json`,
`frontend-security-tests.log`, `frontend-build.log` and `production-headers.log`.

## Deployment-readiness checklist

| Prerequisite | Verification status / required action |
| --- | --- |
| V1–V7 forward ordering and compatibility | **LOCAL PASS**: all real migrations run with migration owner; existing tests pass; V7 is additive, no token/history backfill |
| Pre-created schema and migration owner privileges | **LOCAL PASS / HOSTED UNVERIFIED**: verify owners, Auth REFERENCES(id), runtime exclusion and migration endpoint/pooler compatibility |
| Runtime non-owner DML and Auth column grants | **LOCAL PASS / HOSTED UNVERIFIED**: inspect effective/inherited/PUBLIC/table/column/function rights, RLS visibility and no BYPASSRLS/ownership/role administration |
| Credential/startup separation | **LOCAL PATTERN PASS / DEPLOYMENT REQUIRED**: separate migration job holds DDL secret; runtime receives only DML credential and SPRING_FLYWAY_ENABLED=false; never put migration secret in runtime to avoid failure |
| Browser isolation / Data API exposure | **LOCAL ACL PASS / HOSTED UNVERIFIED**: protect V7 as well as older tables, review actual default grants and schema exposure; local PostgreSQL does not emulate Supabase Data API settings |
| Database transport / network | **UNVERIFIED**: validate production certificate-verified TLS, intended connection endpoints and network restrictions |
| Java advisory gate | **LOCAL PASS, recovery follow-up**: 95 Java packages, all 92 library JARs covered, zero HIGH/CRITICAL; rerun with current DBs in CI. Hosted Actions execution remains unverified |
| npm moderate tooling triage | **OPEN, NOT HIGH GATE BLOCKER**: seven moderate findings; perform separate tested toolchain upgrade |
| Dedicated encryption keys / rotation / restore | **LOCAL CRYPTO PASS / OPERATIONS UNVERIFIED**: provision 32-byte secret keys and fingerprint IDs, distribute old read keys, test rotation/recovery; fresh active key after registry loss or point-in-time restore |
| Immutable destination profiles / provider | **LOCAL TRANSPORT PASS / RECEIVER UNVERIFIED**: validate HTTPS origins/secret version/profile digest and durable UUID/body deduplication for >=7 days |
| Queue rollout sequencing | **REQUIRED**: pause creation, drain old synchronous binaries, apply V7, start enqueue/cancellation code with workers OFF, verify config/queue, enable workers and then traffic |
| Monitoring and retention | **LOCAL LOGIC PASS / OPERATIONS UNVERIFIED**: protected export and alerts for queue age >300s, DEAD/crypto/config failures, polling/lease recovery, overdue erasure/cleanup and nonce growth; 30-day metadata retention, no automatic live-key nonce purge |
| Outbox limits | **LOCAL PASS**: eight claims, <=24-hour/expiry scheduling, 90-second fenced leases, bounded jitter/HTTP timeout, terminal erasure and crash/duplicate behavior |
| Browser security baseline | **LOCAL PASS / INGRESS UNVERIFIED**: production headers/browser tests pass; confirm actual TLS/CDN/origins, no duplicate headers; CSP still permits documented unsafe-inline and is not strict nonce/hash XSS protection |
| CI execution and required checks | **LOCAL CONFIG/GATE PASS / HOSTED UNVERIFIED**: pinned actions/tools, read-only permissions, bounded jobs, disposable tests, full-history redacted secret scan; enable Actions/Dependabot and required checks in repository settings |
| Rollback plan | **REQUIRED**: prefer forward fix; disable claiming/creation, settle in-flight work, keep V7/keys, explicitly cancel/revoke as appropriate before downgrade; do not drop/reverse V7 or blindly replay restored jobs |

## Corrections, remaining blockers and next actions

Added one regression class; no production code, datasource defaults, credentials,
migrations, dependency versions, lockfiles or CI checks changed. Updated the existing
Phase 13 report only to link this newer evidence. A temporary CI test harness initially
used the wrong fixture tool directory; corrected to the workflow's projectflow-tools
path before recording the six passing cases. This was not a workflow defect.

**Initial blockers:** Java verification and hosted deployment checks above. The Java
item is resolved by the recovery follow-up below; hosted checks remain open. Local
privileges are demonstrated, not asserted for Supabase. Restore scanner
registry connectivity or provision authenticated/trusted DB mirrors in the authorized
CI environment, rerun the existing fail-closed scan and inspect actual Java results.
Review scanner warnings and compare detected packages against the packaged inventory;
the two sentinel checks alone cannot prove coverage of all 92 nested libraries.
Then obtain a separately authorized hosted metadata review and nonproduction
key/provider/monitoring rollout check. No hosted action is part of this task.

Git at the initial verification was `main` / `a709732`: one new test, this new report and a cross-reference in
the existing Phase 13 report, all unstaged/uncommitted. No production deployment is
recommended until the release blocker and deployment prerequisites are resolved.


## Trivy Java recovery follow-up — 2026-11-14, baseline `7dfd94e`

**Verdict: PASS.** Both official databases are available and verified. Complete
rootfs analysis returned **exit 0**, with **95 unique Java packages** and **zero
HIGH/CRITICAL findings**. A separate all-severity scan also returned exit 0 with no
known findings. No application database, credential, dependency or CI gate changed.
This supersedes only the historical Java UNVERIFIED status, not hosted prerequisites.

### Established download failure mechanism

The pinned scanner remains **Trivy 0.76.2**, macOS ARM64. Its executable SHA-256
`7a15c426f963473a485a4f315e21f8e2c881269d500bf0de35da13a4421fa108`
matches the prior checksum-verified installation; the repository's archive pin remains
`ae7ea358326960406b703c77b2ac490190797d80b306b5b50c2a27221da0a5b8`.

Controlled HTTPS probes reached GHCR, Google's pull-through mirror and Aqua's public
ECR authentication/manifests in roughly 0.5–1.3 seconds. GHCR/GCR advertised the same
Java index digest; ECR's manifest agreed. The Java layer is **999,527,167 compressed
bytes**, and the vulnerability layer is **140,338,451 bytes**. Initial 1 MiB range
requests transferred around **173–178 KB/s**, with comparable HTTP/1.1 and HTTP/2
results. A 3-minute single-stream budget is inadequate for those observed rates.
Short native GHCR and ECR download reproductions also ended in deadline errors.
No proxy environment variables were set. There is no evidence of a missing artifact,
scanner schema incompatibility or an HTTP/2-specific failure. The physical reason for
low/intermittent throughput is not established.

A second issue explains the earlier over-deadline Java-only process: the pinned
[Java updater uses context.Background()](https://raw.githubusercontent.com/aquasecurity/trivy/v0.76.2/pkg/javadb/client.go)
in its Update path. Do not rely solely on the CLI timeout for Java DB initialization;
use an external process/CI deadline as well. Normal vulnerability downloads do honor
the request/operation deadline. Repeated full attempts discard incomplete temporary
payloads and cannot warm the missing cache.

### Supported sources and recovery controls

The version-matched [database configuration documentation](https://raw.githubusercontent.com/aquasecurity/trivy/v0.76.2/docs/guide/configuration/db.md)
lists GHCR, Docker Hub and public ECR plus Google's pull-through mirror. An ECR
vulnerability-only attempt was bounded at 45 seconds and failed; it did not justify
changing the workflow's default source order. No untrusted mirror, insecure TLS,
credential/token workaround, engine downgrade or database substitution was used.

The local recovery pins each official mirror OCI manifest/layer, retains completed
HTTPS byte ranges, retries only missing bytes and verifies the **entire compressed
layer SHA-256** before safe extraction into a new temporary cache. The archive must
contain only metadata.json and the expected regular database file; symlinks/path
traversal are rejected. Schema versions and upstream freshness metadata are checked.
Upstream Version, UpdatedAt and NextUpdate remain unchanged, and provisioning refuses
expired/future-dated metadata. After digest/freshness verification, only DownloadedAt
records the actual completed download, matching Trivy's native
[post-download bookkeeping](https://raw.githubusercontent.com/aquasecurity/trivy/v0.76.2/pkg/db/db.go).
Without that local timestamp, this version treats an imported vulnerability DB as
potentially incomplete and tries to download it again. No advisory date was forged.
Both actual scans used normal freshness checks, with **no offline/skip-update flags,
ignore-unfixed, ignore files, VEX filtering or vulnerability suppressions**. Logs confirm
the databases were accepted as current; no full re-download occurred during scanning.

Evidence directory: `/tmp/projectflow-trivy-recovery-eiy9la4i`. Local recovery helper:
`fetch-verified-db.py`; completed chunks are content-addressed there to avoid repeated
large downloads. This helper is investigation machinery, not a CI replacement.
The [version-matched connectivity guide](https://raw.githubusercontent.com/aquasecurity/trivy/v0.76.2/docs/guide/advanced/air-gap.md)
documents OCI database provisioning and required Java/Maven connectivity.


### Verified databases and actual detection

| Database | Official source and SHA-256 of compressed OCI layer | Upstream metadata (UTC) |
| --- | --- | --- |
| Vulnerabilities, schema 2 | `mirror.gcr.io/aquasec/trivy-db:2`; `7415fd94de4b1e4173145f693c671156d6fd93c645c35e76c4af4e080fe8a361` | Updated **2026-11-14 07:01:20Z**; next update **2026-11-15 07:01:20Z** |
| Java index, schema 1 | `mirror.gcr.io/aquasec/trivy-java-db:1`; `7fd2ba5c26dc70e021bc57f9bd478227549e5e566c6515477a9f8e9dd9e4ef51` | Updated **2026-11-14 00:57:38Z**; next update **2026-11-17 00:57:38Z** |

Both archives passed complete-byte digest verification, safe extraction and schema/
freshness checks. Interrupted byte-range attempts resumed without discarding completed
chunks. The actual cache is `/tmp/projectflow-trivy-recovery-eiy9la4i/cache`.
No engine upgrade or schema compatibility workaround was required for Java 25 /
Spring Boot 4: version 0.76.2 successfully analyzed the built artifact.

The current backend was built in a fresh source copy with `-DskipTests package`,
without starting the app or running any application-database tests. JAR SHA-256:
`a2a3e5e2674d4e85b0ace1b4c84eb34e6807e1ca2a2016dfe4a7c47f6941ef33`.
Trivy produced **one jar analysis result containing 95 distinct name/version pairs**:
**92 packaged library identities + 2 embedded/shaded identities + the application**.
Thus there are **94 dependency identities**, plus `com.projectflow:backend` itself.
All 92 BOOT-INF/lib filenames reconcile with detected artifact names/versions; none
are missing. Nimbus JOSE also exposes embedded gson 2.13.1 and jcip-annotations 1.0-1.

| Representative actual detection | Installed version |
| --- | --- |
| org.springframework:spring-core | 7.0.10 |
| org.postgresql:postgresql | 42.7.14 |
| org.springframework.security:spring-security-core | 7.1.2 |
| org.apache.tomcat.embed:tomcat-embed-core | 11.0.27 |
| tools.jackson.core:jackson-databind | 3.1.7 |
| org.flywaydb:flyway-core | 12.4.0 |
| Hibernate core (Trivy identity org.hibernate:hibernate-core) | 7.4.13.Final |

The exact workflow Python coverage guard was also executed against the real report:
**exit 0**, “Java dependency scan coverage verified.” This is actual Java analysis,
not a package inventory or a synthetic advisory result.

### Findings and enforcement results

| Validation | Actual exit/result |
| --- | --- |
| Complete HIGH/CRITICAL scan, --exit-code 1 | **0; no HIGH/CRITICAL findings** |
| Separate UNKNOWN/LOW/MEDIUM/HIGH/CRITICAL scan, --exit-code 1 | **0; no known findings at any severity** |
| Real report coverage guard | **0; Spring Core and PostgreSQL JDBC detected** |
| Pinned Trivy conversion fixtures: clean / MEDIUM / HIGH / CRITICAL / malformed | **0 / 0 / 1 / 1 / 1**, all expected |
| Intentionally absent DB fixtures: empty cache / Java index missing | **1 / 1**, both expected; incomplete scans never count as PASS |
| Exact CI shell fixtures: complete / zero-Java / partial-Java / wrong-type / scanner-error / finding-error | **0 / 1 / 1 / 1 / 2 / 1**, all expected |
| Existing frontend security-ci.test.mjs regressions | **2 passed, 0 failed/skipped** |
| Backend package build / shell syntax / whitespace | Passed; no application runtime or database test started |

There are **13 controlled enforcement cases** above. HIGH/CRITICAL synthetic records
were never installed as application dependencies. Converted output retained package,
installed version, advisory ID and fixed version; the fixture uses `fixture:uninstalled`,
`1.0.0`, `SYNTHETIC-ONLY-HIGH` or `SYNTHETIC-ONLY-CRITICAL`, and `1.0.1`. The missing-DB
negative cases alone use offline/skip-update flags to force a predictable failure
without more network downloads; neither real scan nor CI received those flags.

There are no actual Java advisory rows to list or compatible security updates to
apply. No dependency/BOM/major-version changes were made. The seven moderate npm
lint-tool findings from the initial pass remain separate; npm was not re-audited in
this Java-only follow-up. No known-advisory scan proves absence of unknown defects
or custom-code vulnerabilities. Unbundled build/test dependencies are outside this
packaged-runtime-artifact scan.

### Recovery commands, evidence and next action

Investigation root below is new temporary storage, not an application database or a
tracked artifact. The executable is the prior checksum-verified pinned binary; its
file digest was rechecked before use. Exact argument arrays are also saved in
`actual-scan-command.json` and `all-scan-command.json`.

```sh
R=/tmp/projectflow-trivy-recovery-eiy9la4i
TRIVY=/tmp/projectflow-final-verification-oxffiqy5/tools/trivy
# Small auth/manifest/HEAD probes; no complete blobs fetched:
python3 "$R/registry-probe.py"
# Digest-pinned recovery; rerunning resumes only missing ranges:
python3 "$R/fetch-verified-db.py" vuln
python3 "$R/fetch-verified-db.py" java
# Actual runs also recorded as vuln-resume.log / java-resume.log after interruptions.
# From the isolated backend source copy:
./mvnw -B -ntp -DskipTests package
# Real analysis, no inherited TRIVY_* overrides or local ignore/config files:
"$TRIVY" --debug --cache-dir "$R/cache" rootfs "$R/scan" \
  --scanners vuln --pkg-types library --severity HIGH,CRITICAL --exit-code 1 \
  --no-progress --timeout 10m --list-all-pkgs --format json --output "$R/security-trivy.json"
"$TRIVY" --cache-dir "$R/cache" rootfs "$R/scan" \
  --scanners vuln --pkg-types library --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --exit-code 1 \
  --no-progress --timeout 10m --list-all-pkgs --format json --output "$R/security-trivy-all.json"
# Controlled fixtures, then existing committed regression tests:
python3 "$R/enforcement-checks.py"
# From repository frontend:
node --test tests/security-ci.test.mjs
# Repository root:
bash -n scripts/security/install-scanner.sh
git diff --check
```

The real scan wrapper clears inherited TRIVY_* environment overrides and imposes an
additional 660-second deadline. The tested high/critical command retained the CI
rootfs/scanner/package-type/severity/exit/list-all-packages behavior. The only local
configuration difference is the explicit, freshly verified cache directory.

Machine evidence includes `registry-paths.json`, `range-follow-probes.json`, pinned
OCI manifests, `*-download-evidence.json`, `vuln-cache-registration.json`,
`actual-scan.log`/`.exit`, `security-trivy.json`, `security-trivy-all.json`,
`scan-summary.json`, `all-findings-summary.json`, `coverage-actual.log`,
`enforcement-results.json`, `ci-regression-tests.log` and `backend-package.log`.
Detailed findings, if present in future reports, must retain PkgName, InstalledVersion,
VulnerabilityID, Severity and FixedVersion when supplied; scanner errors or missing
coverage must remain UNVERIFIED/nonzero rather than being interpreted as zero findings.

**Changes:** only this document. No CI, installer, POM, lockfile, suppression or
application code change was necessary. The existing gates and pinned scanner remain.
The earlier 196 backend tests are historical validation, not claimed as rerun here.

**Recommended next action:** retain the verified cache in an approved persistent
scanner-cache location and rerun the unchanged CI scan with current databases. Cold
native downloads on this local route remain slow; reliable CI should use a trusted
pre-populated/mirrored cache with enough first-download time and a hard external
process/job deadline. Keep automatic freshness checks and the existing coverage and
HIGH/CRITICAL gates. This locally verified artifact is PASS, but remote Actions and
hosted deployment prerequisites remain unverified. Temporary caches/evidence can be
removed by the OS; do not rely on their indefinite retention or treat today's result
as a permanent advisory clearance. No push, commit, staging or deployment occurred.

## Frontend Actions reliability follow-up — 2026-11-14

Scope: local fixes against `main` / `f80f7bc`; no backend, production UI,
dependency, credential, security-threshold or lockfile changes. No hosted service,
PR modification, push, staging, commit, deployment or existing-process restart.

### Root causes and corrections

- **Collection pagination, team and theme ENOTEMPTY:** all use
  `frontend/tests/helpers/browser.mjs`. Teardown previously closed the CDP socket,
  signaled only Chromium's parent and waited for `exit`, then immediately deleted
  the profile. Parent exit does not establish child/stdio shutdown; subprocesses
  can still write `browser/Default`. A signal also leaves `exitCode` null, so a
  late exit listener could wait for an event already emitted. The new lifecycle
  helper registers `close`/error tracking at spawn, uses a dedicated owned POSIX
  process group, requests graceful `Browser.close`, waits for stdio and group
  termination, and escalates TERM/KILL with bounded deadlines if necessary.
  Cleanup is idempotent. A failed stop retains the profile and fails the test.
  Only after shutdown does removal allow five filesystem retries, 100ms linear
  backoff (at most 1.5s added). Persistent removal errors remain test failures.
- **Pending operations:** CDP commands previously had no timeout/disconnect
  rejection; HTTP handlers could still read the temporary bundle asynchronously.
  Commands now reject on disconnect, close, send failure or deadline; startup
  connection/probe waits are bounded. A supplementary stressed macOS run exposed
  a one-shot five-second target-probe timeout introduced during this fix; it was
  replaced with page-target readiness polling over a 20-second startup deadline,
  with bounded two-second probes and last-error diagnostics. Persistent startup
  failures remain failures. The bundle is read before serving, and
  fixture HTTP connections and server are closed before directory removal.
  Compiler-close errors are propagated. No arbitrary application waits added.
- **Sprint assertion (expected one, got zero):** selecting `all` invokes
  `TaskBoard.changeFilter`, sets loading, and asynchronously reloads tasks/members.
  The original test counted cards immediately after dispatching `change`.
  Production behavior is correct. The test now holds the mocked task response,
  asserts loading and zero cards, releases it, waits for ready/exactly one card,
  and retains the original count and task-dialog assertions. Another asynchronous
  race in the same file now waits for the actual planned-destination option and
  enabled confirmation button, retaining exact option count, payload, conflict
  and no-fake-success assertions.
- **Newly exposed clean-checkout TypeScript blocker:** the disposable Linux
  checkout reproduced `TS2304: Cannot find name 'LayoutProps'` (exit 2) before a
  first build. Existing local `.next` types had masked it. The workflow now runs
  `npx next typegen` before its unchanged `npx tsc --noEmit`; this is the installed
  Next.js CLI's documented sequence. A regression checks ordering before the
  production build and forbids error bypasses. Type generation also supplies the
  ignored `next-env.d.ts` in a fresh checkout.

### Regression coverage and reproducibility

`frontend/tests/browser-lifecycle.test.mjs` adds ten tests: parent exit preceding
child/stdio closure; already-signaled closure; persistent process failure and
TERM/KILL escalation; spawn failure; pending/future CDP rejection; deadlines/send
errors; response completion/explicit close; cleanup ordering and persistent
ENOTEMPTY; profile retention after failed stop; real browser shutdown with pending
evaluation, idempotent close and profile absence. The sprint fixture deliberately
controls response completion rather than relying on timing. Tests continue to
fail on incorrect application state or persistent cleanup failures.

Disposable evidence: `/tmp/projectflow-frontend-ci-2q9e41ar`. Linux uses a new
Docker image `projectflow-frontend-ci-local:phase13`, Node **24.22.3**, npm
**11.19.1**, Debian 12 ARM64, Chromium **156.0.8078.79**, `--init`, and 1GiB shared
memory. The isolated copy includes repository workflow metadata, no local env
files or credentials. Environment matches Actions except its browser path:
`NEXT_TELEMETRY_DISABLED=1`, `NEXT_PUBLIC_API_URL=http://127.0.0.1:9`, empty
`NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
`CHROME_PATH=/usr/bin/chromium`. Browser availability is explicitly required.
Supplementary macOS runs use Node **26.13.0**, Chrome **157.0.8103.51**.

Initial Docker `npm ci --no-fund --no-audit` failed with registry `ECONNRESET`
(exit 1, approximately 1397s); this was not reported as successful validation.
Recovery reused downloaded image layers and a disposable copy of the local npm
cache. `npm ci --offline --cache /cache --no-audit --no-fund` installed the locked
packages. Three missing Linux native optional packages were fetched with
`npm pack` at their exact locked versions (SWC 16.4.5, Tailwind oxide 4.3.5,
lightningcss 1.33.0); all tarball SHA-512 values match `package-lock.json`.
The final offline install added 373 packages. Installation's `--no-audit` only
avoids a duplicate audit; the separate unchanged audit gate runs below. An early
Linux fixture run omitted workflow metadata (one test-file failure); that fixture
was corrected to mirror repository paths and include Python, then rerun. These
setup failures are distinct from application failures. No dependency upgraded.

Commands, from `frontend` with the above environment (Linux executes in the
isolated `/workspace/frontend`):

```sh
test -x "$CHROME_PATH"
# Three complete repetitions on EACH platform after the final startup fix:
for run in 1 2 3; do
  node --test --test-concurrency=1 tests/browser-lifecycle.test.mjs \
    tests/collection-pagination-interaction.test.mjs tests/team-interaction.test.mjs \
    tests/theme-interaction.test.mjs tests/sprints-interaction.test.mjs || exit 1
done
node --test --test-concurrency=1 tests/*.test.mjs
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
node scripts/verify-production-headers.mjs
npm audit --audit-level=high --fetch-retries=1 --fetch-timeout=60000
# Repository root:
git diff --check
```

| Check | Linux Node 24 result | Supplementary macOS result |
| --- | --- | --- |
| Affected/lifecycle repetition | 3 × 24 passed; zero failed/skipped | 3 × 24 passed; zero failed/skipped |
| Full Node suite | 153 passed; zero failed/skipped; exit 0 | 153 passed; zero failed/skipped; exit 0 |
| ESLint | PASS, exit 0 | PASS, exit 0 |
| Next route type generation | PASS, exit 0 | PASS, exit 0 |
| TypeScript | PASS, exit 0, after generation | PASS, exit 0 |
| Production build | PASS, exit 0 | PASS, exit 0 |
| Actual production response headers | PASS, 8 responses; exit 0 | PASS, 8 responses; exit 0 |
| npm audit, HIGH/CRITICAL threshold | PASS, exit 0; 7 moderate, no HIGH/CRITICAL | Same result, exit 0 |
| Diff whitespace | PASS | PASS |

The audit's seven moderate package entries trace to the existing development
lint dependency chain's minimatch 10.2.6 advisory `GHSA-g3hv-75wg-m249` and its
TypeScript ESLint dependents. They were not suppressed or auto-fixed. This is a
passing HIGH/CRITICAL gate, not a claim of zero advisories.

Evidence includes `linux-versions.log`, `linux-final-repeat-{1,2,3}.log`,
`linux-all-tests.log`, `linux-final-checks.status`, individual `linux-*` check
logs, the corresponding `mac-final-*` logs/status, install/build logs and
`native-integrity.json`. All final Linux commands returned 0; the wrapper records
each status separately rather than treating its own completion as proof of pass.
The backend scanner's fail-closed coverage regression also passes within the full
suite; backend/application database tests were outside this frontend-only change.
**Local frontend verification: PASS. Sprint assertion and browser cleanup races:
fixed, with controlled regression coverage and repeat-run evidence.**

### Dependabot and remaining remote verification

The `pull_request` trigger runs the same frontend job for Dependabot PRs, with no
required hosted secrets. These harness and async assertion races, and the missing
route-type generation step, can therefore affect those PRs too. No individual PR
log was inspected, so this does not establish the cause of every Dependabot
failure. No PR or dependency version was changed.

**Remaining GitHub-only verification:** rerun Actions on Ubuntu 24.04 with its
Google Chrome and resolved Node 24 version, including all backend/scanner/history
jobs; confirm the first clean checkout and Dependabot PR runs pass. Linux ARM64
Debian/Chromium is meaningful local coverage, not an exact GitHub runner image.
Hosted behavior remains unverified. Temporary evidence/images are local artifacts,
not committed dependencies or deployment prerequisites. Moderate dependency
findings require separate triage; no suppressions or automatic fixes were used.

## Consolidated Actions recovery investigation — 2026-11-14, `ddc0da8`

> Historical access-limited pass. Superseded by the authenticated ten-run investigation below.

**Verdict: PARTIALLY VERIFIED.** The complete local baseline passes, but actual
GitHub failure diagnosis is blocked by unavailable run/PR evidence. **Zero remote
workflow runs were retrieved/inspected.** Nine requested targets were individually
attempted: main Actions metadata and PRs #1–#8. The reported failure of main run
#10 and eight PR workflows is user-provided context, not independently confirmed
logs. Run number 10 is not a known Actions database run ID.

### GitHub evidence and failure matrix

`gh auth status`, `gh run list` and `gh pr list` each failed because `gh` is not
installed (exit 127). Neither GH_TOKEN nor GITHUB_TOKEN is configured; only their
presence was checked, never values. Read-only, unauthenticated requests to
`https://api.github.com/repos/kaviigfr/ProjectFlow/actions/runs?branch=main&per_page=30`
and **each** `/pulls/1` through `/pulls/8` returned HTTP 404. The earlier unfiltered
run/PR listing endpoints also returned 404. Public Actions/PR browser retrieval
failed. This establishes lack of public evidence, not whether the repository is
private, renamed or absent. No credentials were requested or credential stores
read. Local refs contain main/origin/main only; no PR source trees or remote job
logs were available.

| Reported workflow target | Branch / SHA | Failed job | Failed step / error category | Root cause | Required action | Confidence |
| --- | --- | --- | --- | --- | --- | --- |
| Main run #10 | main / `ddc0da8` (supplied) | UNVERIFIED | UNVERIFIED; metadata 404 | Unknown | Obtain redacted run/jobs logs and runner versions | None for cause; high for access limitation |
| PR #1 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #1 logs, dependency diff and base; then decide rerun/change | None |
| PR #2 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #2 logs, dependency diff and base; then decide rerun/change | None |
| PR #3 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #3 logs, dependency diff and base; then decide rerun/change | None |
| PR #4 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #4 logs, dependency diff and base; then decide rerun/change | None |
| PR #5 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #5 logs, dependency diff and base; then decide rerun/change | None |
| PR #6 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #6 logs, dependency diff and base; then decide rerun/change | None |
| PR #7 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #7 logs, dependency diff and base; then decide rerun/change | None |
| PR #8 workflow(s) | PR head/base unavailable | UNVERIFIED | UNVERIFIED; PR API 404 | Unknown | Inspect #8 logs, dependency diff and base; then decide rerun/change | None |

No failure grouping is justified beyond the shared **evidence-access limitation**.
In particular, no evidence establishes a new browser, Chrome-version, Node-version,
permission, missing-secret, dependency-compatibility, Trivy-download, lint, types,
build, header or audit failure in these remote runs. Prior fixes cannot be declared
ineffective because a later run failed at an unknown step.

### Fresh local validation

Evidence root (`R` below):
`/private/var/folders/ry/nb1cxtvd1hsf82skx4s01bbh0000gn/T/projectflow-ci-recovery-58xbs6kb`
(`/var/folders/...` is the equivalent macOS path). Fixtures copy current tracked
source into `R/repo` and `R/mac`, with no local env files. Build artifacts and logs
are outside the repository. Existing services/containers were not restarted.

| Check | Actual result |
| --- | --- |
| Java 25 Maven verify/package | **PASS**, exit 0; 196 tests, zero failures/errors/skips; executable JAR with 92 nested libraries |
| PostgreSQL fixtures | New Testcontainers PostgreSQL 17 only; restricted privileges, migrations/runtime separation, Auth stub, tenant checks and invitation outbox regressions pass |
| Real Trivy Java scan | **PASS**, exit 0; Trivy **0.76.2**, **95 Java packages**; Spring Core **7.0.10**, PostgreSQL JDBC **42.7.14** detected; **zero HIGH/CRITICAL findings** |
| Database availability | Both previously digest-verified official Aqua databases remain current: vulnerability DB updated Nov 14 07:01 UTC / next update Nov 15 07:01; Java index updated Nov 14 00:57 / next update Nov 17 00:57. Normal real scan uses freshness checks; no offline/skip-update flags |
| Scanner failure enforcement | **PASS**; clean/MEDIUM synthetic reports exit 0, HIGH/CRITICAL and malformed reports exit 1; absent vulnerability DB and absent Java index each exit 1 |
| Actual workflow shell enforcement | **PASS**; complete sentinel report exit 0; zero/partial/wrong-type packages exit 1; scanner error exit 2 and finding exit 1 propagate |
| Linux frontend suite | **PASS**, 153/153, no failures/skips; Node **24.22.3**, npm **11.19.1**, Chromium **156.0.8078.79** |
| macOS Google Chrome suite | **PASS**, 153/153, no failures/skips; host Node **26.13.0**, Google Chrome **157.0.8103.51** |
| Interaction/lifecycle stability | **PASS**, three repetitions of 24 tests on **each** platform (144 total repeated test executions), no failures/skips |
| Linux lint, route type generation, tsc, production build | **PASS**, each exit 0, initially clean fixture has no `.next` or `next-env.d.ts` |
| Actual production headers | **PASS**, eight page/redirect/error/API/static responses, exit 0; new isolated preview, blank Supabase settings |
| Linux npm audit | **PASS**, exit 0 at existing HIGH/CRITICAL threshold; seven existing moderate lint-toolchain entries, no HIGH/CRITICAL; no suppression/update |
| Gitleaks | **PASS**, pinned **8.30.1**, all **21 reachable commits** (`git --log-opts=--all`), zero findings, exit 0; full redaction and report retained locally |
| Workflow semantic validation | **PASS**, official **actionlint 1.7.12**, exit 0; binary archive checked against official release SHA-256 before execution |
| YAML/security inspection | **PASS**, js-yaml parses workflow and Dependabot configuration; `contents: read`, no job permission escalation/error bypass/secret references, SHA-pinned actions, `persist-credentials: false`, full history checkout in secret job |
| Existing Actions regressions | **PASS** within both 153-test suites, including executable Java coverage guard and route-type generation ordering |
| Installer/whitespace | `bash -n scripts/security/install-scanner.sh` and `git diff --check`: **PASS** |

Linux reproduction uses the existing local image
`projectflow-frontend-ci-local:phase13`: Debian 12 ARM64 with Chromium, Docker
`--init --shm-size=1g`, not Ubuntu 24.04 x86_64/Google Chrome. The exact GitHub
runner image and remote resolved versions remain unavailable. A separate macOS
run covers Google Chrome but uses Node 26, not CI Node 24. Backend uses local Java
25.0.2 and Docker Desktop; no claim of exact GitHub Temurin/runner reproduction.

The Linux fixture runs a fresh `npm ci --offline --cache /cache --no-audit --no-fund`
from the previously verified disposable cache (373 locked packages). This differs
from network `npm ci` in Actions; cold registry/install connectivity is unverified.
The separate unchanged network audit command **did complete successfully**. No
packages, lockfiles or native versions were changed. The real Trivy scan likewise
proves current-cache analysis, not cold downloads on GitHub's network route. Its
binary SHA-256 was checked against the previously verified installation before use.

### Commands and machine evidence

```sh
# Attempted read-only GitHub CLI access: each returned command-not-found / 127.
gh auth status
gh run list --repo kaviigfr/ProjectFlow --limit 30 --json databaseId,headSha,headBranch,event,conclusion,displayTitle,number
gh pr list --repo kaviigfr/ProjectFlow --state open --json number,title,headRefName,headRefOid,statusCheckRollup
# Public API probes use Python urllib, no Authorization header; results in github-access.json.

# In R/repo/backend; only disposable local test databases:
DOCKER_HOST="unix://$HOME/.docker/run/docker.sock" \
TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock ./mvnw -B -ntp verify

# Built JAR copied into R/scan; sentinel coverage checked from actual JSON:
/tmp/projectflow-final-verification-oxffiqy5/tools/trivy \
  --cache-dir /tmp/projectflow-trivy-recovery-eiy9la4i/cache rootfs "$R/scan" \
  --scanners vuln --pkg-types library --severity HIGH,CRITICAL --exit-code 1 \
  --no-progress --timeout 10m --list-all-pkgs --format json --output "$R/java-scan.json"
python3 "$R/enforcement-checks.py"

# Linux install in /opt/projectflow, before tests in /workspace/frontend:
npm ci --offline --cache /cache --no-audit --no-fund
# Each platform: three repetitions, stopping on any failure:
for run in 1 2 3; do
  node --test --test-concurrency=1 tests/browser-lifecycle.test.mjs \
    tests/collection-pagination-interaction.test.mjs tests/team-interaction.test.mjs \
    tests/theme-interaction.test.mjs tests/sprints-interaction.test.mjs || exit 1
done
node --test --test-concurrency=1 tests/*.test.mjs
# Remaining frontend checks run on Linux:
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
node scripts/verify-production-headers.mjs
npm audit --audit-level=high --fetch-retries=1 --fetch-timeout=60000

# Repository root:
bash scripts/security/install-scanner.sh gitleaks "$R/tools"
"$R/tools/gitleaks" git . --log-opts=--all --redact=100 --no-banner --exit-code=1 \
  --report-format json --report-path "$R/gitleaks-redacted.json"
git rev-list --all --count
"$R/tools/actionlint" .github/workflows/security-ci.yml
bash -n scripts/security/install-scanner.sh
git diff --check
```

Frontend env remains `NEXT_TELEMETRY_DISABLED=1`,
`NEXT_PUBLIC_API_URL=http://127.0.0.1:9`, blank Supabase URL/key; Linux browser path
is `/usr/bin/chromium`. No real Auth or webhook credentials were supplied. The
real scan clears inherited TRIVY_* overrides and adds an external 660s deadline;
negative missing-DB fixtures alone use offline/skip-update flags to force failure.
Gitleaks installation uses the committed archive checksum. Actionlint's official
v1.7.12 macOS ARM64 archive SHA-256 is
`aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f`.

Evidence includes `github-access.json`, `backend-summary.json`, `java-command.json`,
`java-summary.json`, `java-scan.json`, `enforcement-results.json`,
`gitleaks-redacted.json`, `yaml-security.json`, `actionlint-release.json`,
`linux-verify.sh`, and `logs/` with backend/scanner exit files, individual Linux
check statuses and all repeated/full-suite outputs. Every recorded Linux check
exit is 0; scanner negative cases have the expected nonzero exits. Raw credential
values were never printed. Local test success is not remote workflow success.

### Remediation decisions, PR disposition and next actions

**Files changed/created in the repository: only this document; no new repository
files.** No new blocking application/workflow defect was reproduced or confirmed,
so no speculative code, dependency, permission, assertion or security-gate changes
were made. Existing lifecycle and sprint regressions remain meaningful and pass;
route types are generated before checking. The unchanged Java rootfs/sentinel,
HIGH/CRITICAL, full-history Gitleaks and production-header gates remain enforced.

- **Main:** obtain the actual run #10 ID, failed jobs/steps and redacted logs, plus
  runner/Chrome/Node versions. Compare the failed step with this fresh local evidence
  before deciding a fix. No remote workflow was rerun or declared passing.
- **PR #1:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #2:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #3:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #4:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #5:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #6:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #7:** pending individual logs/head/base/dependency review; rerun vs change undetermined.
- **PR #8:** pending individual logs/head/base/dependency review; rerun vs change undetermined.

All eight need separate evidence/retest decisions; none has established dependency
incompatibility or a justified upgrade. No PR was merged, closed, updated or rerun.
The baseline's three Dependabot ecosystems use the same `pull_request` workflow
and need no configured repository secrets; actual PR manifests, account approval
restrictions, merge refs, fork policies and error logs remain unverified.

One new push to main **would trigger** the main workflow because no path filter
excludes documentation. It cannot be called sufficient to resolve unknown failures,
and does not independently retest eight PR heads. Prefer collecting logs and,
where appropriate, rerunning the existing commit over an evidence-only push.
[GitHub documents that reruns retain the original SHA/ref and actor privileges](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs):
old PR runs may therefore need an authorized branch refresh/new event to include
new baseline fixes; blindly rerunning does not import main changes.

**Remaining blockers:** authenticated/readable remote evidence; exact Ubuntu/Google
Chrome reproduction; cold registry/DB downloads on the Actions network; actual
PR dependency compatibility. Moderate npm findings still need separate review.
No push, staging, commit, merge, settings change, deployment, hosted Supabase access,
production credential change or history rewrite occurred. Recommended commit title
for this evidence-only change: `docs: record consolidated CI verification and remote evidence blockers`.

## Authenticated ten-run diagnosis and repair — 2026-11-14

**Verdict: READY TO RETEST main.** Two remaining test synchronization defects are
fixed and the complete local baseline passes. **PR #6 (TypeScript 7) and PR #7
(unpaired React DOM) remain blocked pending separate dependency work.** No new
remote run was started or declared successful. This section supersedes the earlier
404/access-limited matrix: authenticated read-only GitHub CLI is now available.

### Confirmed remote failure matrix

All **ten** supplied `/tmp/projectflow-ci-logs/*.log` files were read in full.
Authenticated `gh run list`, `gh pr list`, `gh run view RUN_ID --json jobs,...` for
each run, each PR's file diff via `gh api`, and the full main frontend job log
confirm run/PR mapping and exact failing steps. Run number and PR number differ.
Below, **FE tests** means frontend job step
`Run node --test --test-concurrency=1 tests/*.test.mjs`; **BE verify** means backend
job step `Backend tests and executable JAR` (`./mvnw -B -ntp verify`). Every listed
failed step exited 1. Error counts are final failed-test diagnostics, not repeated
progress output. Confidence is high for recorded errors and source-mapped races;
the underlying reason for the one Maven download failure is unknown.

| Run # / database ID | Target / evaluated source | Failed job/step | Exact diagnostic / category | Resolution |
| --- | --- | --- | --- | --- |
| 1 / 43584701448 | main `f80f7bc` | FE tests | 3 × `ENOTEMPTY: directory not empty, rmdir .../browser/Default`; sprint `0 !== 1` at `sprints-interaction:57` | Already fixed in `ddc0da8` |
| 2 / 43584760064 | PR #1, setup-java 6.2.0 | FE tests | 3 × profile `ENOTEMPTY` | Already fixed in `ddc0da8`; refresh PR base/retest |
| 3 / 43584762645 | PR #2, setup-node 7.1.0 | FE tests **and BE verify** | 4 × profile `ENOTEMPTY`; `wget: Failed to fetch https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.10.0/apache-maven-3.10.0-bin.zip` | Lifecycle fixed; separate bootstrap/download incident, not a setup-node dependency failure; retest |
| 4 / 43584769586 | PR #3, checkout 7.0.1 | FE tests | 4 × profile `ENOTEMPTY`; sprint `0 !== 1` | Already fixed in `ddc0da8`; refresh/retest |
| 5 / 43584843833 | PR #4, eslint-config-next 16.4.6 | FE tests | 1 × profile `ENOTEMPTY`; `Error: Uncaught`, `collaboration-interaction:36` | Lifecycle already fixed; discussion click synchronization fixed in this batch |
| 6 / 43584867704 | PR #5, Next 16.4.6 | FE tests | 2 × profile `ENOTEMPTY`; sprint `0 !== 1` | Already fixed in `ddc0da8`; refresh/retest all downstream checks |
| 7 / 43584890140 | PR #6, TypeScript 7.0.2 | FE tests | 27 failures: `TypeError: Cannot read properties of undefined (reading 'ReactJSX')` in fixture `typescript.cjs` | Genuine major-version compiler-API incompatibility; separate toolchain migration required; keep blocked |
| 8 / 43584903734 | PR #7, react-dom 19.3.1 | Frontend `Run npm ci` | `ERESOLVE could not resolve`: react-dom 19.3.1 requires react `^19.3.1`, root pins react 19.3.0 | Genuine dependency mismatch; existing PR needs a paired compatible React update; keep blocked |
| 9 / 43584921650 | PR #8, ESLint 10.14.0 | FE tests | 2 × profile `ENOTEMPTY`; `Error: Uncaught`, `team-interaction:40` | Lifecycle already fixed; team reload synchronization fixed in this batch; ESLint 10 lint compatibility still needs its own complete PR run |
| 10 / 43589552323 | main `ddc0da8` | FE tests | Only `Error: Uncaught`, `team-interaction:37`; 152/153 tests pass | Remaining team reload race fixed in this batch; zero cleanup/sprint failures in this run |

PR merge logs show the old PR runs evaluated heads merged into **`f80f7bc`**, not
`ddc0da8`. Main run #10 therefore confirms that the previous cleanup and sprint
fixes worked for that run; its different failure does not invalidate them.
Backend jobs passed **9/10** runs (only run #3 failed before Maven started), and
history-secret jobs passed **10/10**. Frontend lint/types/build/headers/audit were
skipped after the first failure; those skipped checks are not passes. No log
establishes missing-secret, permission, Trivy-database or Java-coverage failure.

Runner evidence: Actions runner **2.338.2**, Ubuntu **24.04.5**, images
`20261111.370.1` / `20261111.127.1`; Node **24.22.2**, npm **11.19.1**. Main's full
frontend log confirms image `.127.1`. The backend download-failure log shows
Temurin **25.0.5+8**. Exact Google Chrome version was not emitted; it is not inferred
from a current runner-image page. Token/credential values were not printed.

### Source diagnosis and minimal fixes

1. **Team reload race (main and ESLint PR):** after role PATCH, the test waited for
   `window.writes.length===2` then immediately dereferenced a Revoke button. The
   write is recorded before response processing and `useCollectionPages` hides
   invitation data during the revision reload. After revocation, Remove can also
   temporarily disappear during member reload. The production behavior is correct.
   `Error: Uncaught` is the exact generic error emitted by the evaluation helper;
   stack locations, source and the controlled loading regression establish the
   missing-control cause. No more detailed remote exception text is invented.
2. **Discussion race (eslint-config-next PR):** the test clicked Delete then Cancel
   deletion back-to-back without waiting for the latter control to render. It also
   used whole-body text to detect an edit, which can match the edit form before
   the refreshed comment is ready. It now waits for the actual comment body and
   for ready controls. A held post-edit GET refresh verifies zero rendered comment
   rows until release; the delayed activity fixture now returns activity records,
   rather than incorrectly returning comments for both resources.
3. **Shared interaction helper:** `clickButton` polls for an existing, enabled
   target and clicks in the **same browser evaluation**, eliminating the separate
   lookup/click race. It clicks once, propagates evaluation errors, and fails after
   a bounded deadline for permanently missing controls. No exception retry/silence
   or arbitrary UI sleep was added. Existing payload/count, cancellation/no-write,
   permissions, tenant reset, script-injection and theme assertions remain intact.
4. **Deterministic regressions:** the team fixture holds its invitation reload,
   asserts loading/no Revoke, releases it, and requires the saved ADMIN role before
   continuing. The discussion fixture explicitly releases its refresh responses.
   A new real-browser helper regression starts without a button, then supplies a
   disabled button, verifies no clicks in either state, enables it and requires
   exactly one click. A permanently absent control must reject. Lifecycle cleanup
   tests and controlled sprint-response assertions remain unchanged and pass.
5. **React update prevention:** `.github/dependabot.yml` groups future React and
   React DOM **minor/patch version updates**, preserving their paired resolution.
   This uses the documented [Dependabot groups option](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#groups).
   It does not change installed versions, ignore advisories, automatically accept
   major upgrades, or repair/modify the existing PR #7 branch. Separate security
   updates retain their existing handling; no security gate was changed.

The TypeScript 7 PR supplies a different compiler surface from the installed
TypeScript 5.9.3 API required by the test loader (`JsxEmit.ReactJSX`, ModuleKind,
ScriptTarget and transpileModule). Fixing it is separate migration work, not grounds
for removing browser tests or automatically upgrading main. For React DOM, use a
separate reviewed pair such as React/React DOM 19.3.1, regenerate the lockfile and
run full gates; never use `--force` or `--legacy-peer-deps` to conceal this conflict.
No evidence currently warrants a main dependency update.

The Maven failure is classified as bootstrap infrastructure, with the precise
HTTP/TLS/network cause **unverified** because wrapper wget ran quietly. The same
unchanged official URL returned HEAD **200** during this investigation; nine other
backend runs succeeded. A fresh wrapper-cache bootstrap was additionally tested
locally (result below). No arbitrary Maven version change or broad test retry was
introduced to mask a failed build.

### Fresh complete verification

Evidence root: `/tmp/projectflow-ci-repair-y7xz8xgw` (`R` below). Both source copies
use current modified tracked files, with no local env files or hosted credentials.
Backend fixtures create disposable PostgreSQL 17 containers only. Local Linux is
Debian 12 ARM64/Chromium **156.0.8078.79**, Node **24.22.3**, npm **11.19.1**;
macOS additionally tests actual Google Chrome **157.0.8103.51** with Node **26.13.0**.
These differ from Ubuntu x86_64/Node 24.22.2/Temurin 25.0.5; the backend uses local
Java **25.0.2**. Exact hosted reproduction remains a remote retest prerequisite.

| Validation | Result |
| --- | --- |
| `./mvnw -B -ntp verify` | **PASS**, exit 0; 196 tests, no failures/errors/skips; executable JAR built |
| Linux full Node suite | **PASS**, 154/154; zero failures/skips, exit 0 |
| macOS full Node suite | **PASS**, 154/154; zero failures/skips, exit 0 |
| Linux repeated browser regressions | **PASS**, 3 × 29 tests (lifecycle, team, discussion, sprint, pagination, theme), no failures/skips |
| Linux ESLint / typegen / TypeScript / build | **PASS**, each exit 0 |
| Actual production response headers | **PASS**, eight route/redirect/error/API/static responses, exit 0 |
| Linux npm audit | **PASS** at unchanged HIGH/CRITICAL threshold; seven moderate tooling entries, zero HIGH/CRITICAL, exit 0 |
| Real Trivy 0.76.2 scan | **PASS**, 95 Java packages; actual Spring Core and PostgreSQL JDBC sentinels present; no HIGH/CRITICAL findings, exit 0 |
| Scanner enforcement fixtures | **PASS**; HIGH/CRITICAL, malformed reports, missing vulnerability/Java DBs, zero/partial/wrong-type coverage and scanner errors fail with expected nonzero exits |
| Full-history Gitleaks 8.30.1 | **PASS**, all 21 reachable commits, zero findings, exit 0; freshly checksum-verified installer binary and full redaction |
| actionlint 1.7.12 / YAML security inspection | **PASS**, exit 0; React group parses; least privilege, commit pins, no error bypasses, no workflow secret references, full history checkout preserved |
| Cold Maven wrapper bootstrap | **PASS**, fresh isolated wrapper cache downloads Maven 3.10.0 and runs `-v`, exit 0 (macOS curl; original runner used wget) |
| Installer syntax / diff whitespace | **PASS** |

Both verified official Trivy databases remain current (vulnerability next update
Nov 15; Java next update Nov 17). The real scan uses normal freshness checks,
no skip/offline flags, and a 660s outer deadline. The pinned executable digest is
rechecked. Controlled negative cases alone intentionally omit databases. Linux
installs 373 locked packages via a fresh offline npm-cache install, so cold Actions
registry connectivity is not claimed; its separate network audit did complete.
The existing seven moderate npm findings remain visible and were not suppressed.

Actual commands, in the indicated disposable source directories:

```sh
# Authenticated READ ONLY; repeated for all ten IDs and PR numbers 1..8:
gh run list --repo kaviigfr/ProjectFlow --limit 30 --json databaseId,headSha,headBranch,event,conclusion,number
gh pr list --repo kaviigfr/ProjectFlow --state all --json number,title,headRefName,headRefOid,baseRefName
gh run view RUN_ID --repo kaviigfr/ProjectFlow --json jobs,headSha,headBranch,event,number,conclusion
gh api repos/kaviigfr/ProjectFlow/pulls/PR_NUMBER/files
gh run view 43589552323 --repo kaviigfr/ProjectFlow --job FRONTEND_JOB_ID --log

# R/repo/backend:
DOCKER_HOST="unix://$HOME/.docker/run/docker.sock" \
TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock ./mvnw -B -ntp verify
# Cold wrapper check: isolated MAVEN_USER_HOME, cleared wrapper auth/repository overrides:
MAVEN_USER_HOME="$R/cold-maven" MVNW_VERBOSE=true ./mvnw -v

# New Linux container: --rm --init --shm-size=1g; npm install in /opt/projectflow:
npm ci --offline --cache /cache --no-audit --no-fund
# /workspace/frontend (Chrome path required); three repetitions:
for run in 1 2 3; do
  node --test --test-concurrency=1 tests/browser-lifecycle.test.mjs \
    tests/team-interaction.test.mjs tests/collaboration-interaction.test.mjs \
    tests/sprints-interaction.test.mjs tests/collection-pagination-interaction.test.mjs \
    tests/theme-interaction.test.mjs || exit 1
done
node --test --test-concurrency=1 tests/*.test.mjs
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
node scripts/verify-production-headers.mjs
npm audit --audit-level=high --fetch-retries=1 --fetch-timeout=60000
# Full Node suite also run in R/mac/frontend with Google Chrome.

# Fresh packaged JAR copied to R/scan; no inherited TRIVY_* overrides:
/tmp/projectflow-final-verification-oxffiqy5/tools/trivy \
  --cache-dir /tmp/projectflow-trivy-recovery-eiy9la4i/cache rootfs "$R/scan" \
  --scanners vuln --pkg-types library --severity HIGH,CRITICAL --exit-code 1 \
  --no-progress --timeout 10m --list-all-pkgs --format json --output "$R/java-scan.json"
python3 "$R/enforcement-checks.py"
# Repository root; installer verifies committed checksum before execution:
bash scripts/security/install-scanner.sh gitleaks "$R/tools"
"$R/tools/gitleaks" git . --log-opts=--all --redact=100 --no-banner --exit-code=1 \
  --report-format json --report-path "$R/gitleaks-redacted.json"
"$PRIOR_EVIDENCE/tools/actionlint" .github/workflows/security-ci.yml
bash -n scripts/security/install-scanner.sh
git diff --check
```

Frontend env is telemetry off, API `http://127.0.0.1:9`, empty public Supabase
URL/key; Linux CHROME_PATH `/usr/bin/chromium`. Source fixtures and evidence stay
outside Git. `run-summary.json`, `diagnostic-summary.json`, per-run metadata JSON,
`pr-N-files.json`, `runner-evidence.json`, `maven-distribution-probe.json`,
`java-summary.json`, `java-command.json`, `enforcement-results.json`,
`gitleaks-redacted.json`, `yaml-security.json` and individual `logs/*.exit` /
`linux.status` retain evidence. Remote raw logs are local only; no credential or
token values are included in this report.

### Changed files and remaining remote actions

Changes are limited to `.github/dependabot.yml`, `frontend/tests/helpers/browser.mjs`,
`frontend/tests/browser-lifecycle.test.mjs`, `frontend/tests/team-interaction.test.mjs`,
`frontend/tests/collaboration-interaction.test.mjs`, and this document (including
preserved evidence from the earlier access-limited pass). No application, Maven,
package manifest/lockfile, database, credential, security threshold or Actions
permission change; no new repository files. Nothing staged or committed.

- **Main:** after review and an authorized new push, require a new Ubuntu/Google
  Chrome run to pass **all three jobs and all steps**, including downstream frontend
  gates skipped in run #10. One push triggers main; no remote success is claimed.
- **PR #1 setup-java / #2 setup-node / #3 checkout:** refresh onto the repaired
  baseline and run every job. For #2, confirm cold Maven bootstrap and backend scan.
  Action major-version review is still separate; their setup actions did execute.
- **PR #4 eslint-config-next / #5 Next:** refresh/retest, including lint, typegen,
  build and security gates previously skipped. Current logs show test races, not
  established dependency incompatibility.
- **PR #6 TypeScript 7:** keep blocked; design/test a compatible transpilation and
  Next/TypeScript toolchain migration separately. Rerunning unchanged cannot fix it.
- **PR #7 react-dom:** keep blocked; a separate aligned React/React DOM update and
  regenerated lockfile must pass normal `npm ci` and all checks. New grouping only
  prevents future independent version-update PRs; it leaves this branch untouched.
- **PR #8 ESLint 10:** refresh/retest all gates; the recorded failure is the shared
  team race, but lint was skipped and compatibility cannot be declared from it.

An old workflow rerun retains its original SHA/ref; it does not import these fixes
or `ddc0da8`. PR checks need an authorized refresh/new event incorporating the fixed
base, not only a replay of old failed merge refs. No rerun, branch update, PR change,
merge, push, staging, commit, deployment, hosted Supabase access, credential change,
repository-settings change or history rewrite was performed. Recommended commit:
`fix(ci): synchronize team and discussion tests and pair React updates`.

## Dependabot finalization review — 2026-11-14

Authenticated read-only inspection finds **eight open Dependabot PRs: #1–#6, #8,
and #9**. PR #7 is closed/unmerged; no PR newer than #9 was returned by the all-state
100-result listing. Main remains the verified `8d650182e58e96999bb241e2e2df5085e43d5794`.
Current head checks, file diffs, lockfiles and comparison ancestry were inspected;
historical failed checks are not treated as results against the repaired baseline.

**Freshness:** open PRs #1–#6 and #8 have unchanged old heads, each **two main
commits behind**, with merge base `f80f7bc`. Their displayed frontend failures are
from the old run IDs in the ten-run matrix, so are **failed and outdated**. PR #2
also shows the old backend Maven-bootstrap failure. All their history scans passed.
A refresh must incorporate the repaired baseline before requesting new checks;
simply replaying the same old run does not test current main.

| PR / state | Dependency change | Current GitHub checks | Refresh? | Compatibility and recommended disposition |
| --- | --- | --- | --- | --- |
| [#1](https://github.com/kaviigfr/ProjectFlow/pull/1) OPEN | setup-java 5.0.0 → 6.2.0 | Old frontend FAIL; backend/history PASS; run 43584760064 | Yes, 2 behind | Inputs and Node 24 action runtime fit this workflow/runner. **Update branch, rerun, then consider merge** after action-change review; not currently approved as green |
| [#2](https://github.com/kaviigfr/ProjectFlow/pull/2) OPEN | setup-node 6.0.0 → 7.1.0 | Old frontend and backend FAIL; history PASS; run 43584762645 | Yes, 2 behind | No registry/auth inputs affected by v7 changes are used. **Update/rerun**, including cold Maven bootstrap; consider merge only with complete new success |
| [#3](https://github.com/kaviigfr/ProjectFlow/pull/3) OPEN | checkout 6.0.1 → 7.0.1 | Old frontend FAIL; backend/history PASS; run 43584769586 | Yes, 2 behind | Current triggers and credential opt-out fit v7. **Update/rerun**, then consider merge; retain commit pin, full-history depth and least privilege |
| [#4](https://github.com/kaviigfr/ProjectFlow/pull/4) OPEN | eslint-config-next 16.4.5 → 16.4.6 | Old frontend FAIL; backend/history PASS; run 43584843833 | Yes, 2 behind | Patch candidate; no demonstrated dependency incompatibility. **Update/retest**, reviewing with Next patch #5 so framework/lint tooling stay aligned; no passing fresh checks yet |
| [#5](https://github.com/kaviigfr/ProjectFlow/pull/5) OPEN | Next 16.4.5 → 16.4.6 | Old frontend FAIL; backend/history PASS; run 43584867704 | Yes, 2 behind | Patch candidate with current React 19 peer range. **Update/retest** runtime, browser tests, types, build, CSP/headers and audits; coordinate lint config #4 |
| [#6](https://github.com/kaviigfr/ProjectFlow/pull/6) OPEN | TypeScript 5.9.3 → 7.0.2 | Old frontend FAIL (27 ReactJSX/compiler-API failures); backend/history PASS; run 43584890140 | Behind, but refresh alone insufficient | **Defer**. Browser transpiler requires the missing JS compiler API; locked TypeScript ESLint parser also excludes TS 7. Keep stable TS 5 until a separate compatible toolchain migration is verified |
| [#7](https://github.com/kaviigfr/ProjectFlow/pull/7) CLOSED, unmerged | React DOM alone 19.3.0 → 19.3.1 | Historical npm ci ERESOLVE; run 43584903734 | No | Mismatched React 19.3.0. **Leave closed**, superseded by paired #9; no action taken in this review |
| [#8](https://github.com/kaviigfr/ProjectFlow/pull/8) OPEN | ESLint 9.39.5 → 10.14.0 | Old frontend FAIL before lint; backend/history PASS; run 43584921650 | Behind, but refresh alone does not prove compatibility | **Defer**. Direct Next config peer permits >=9, but its locked React plugin excludes ESLint 10; a supported complete plugin chain and fresh lint/full CI are prerequisites |
| [#9](https://github.com/kaviigfr/ProjectFlow/pull/9) OPEN | React **and** React DOM 19.3.0 → 19.3.1 | **All 3 jobs SUCCESS**, current run 43594250934 | No, 0 behind | Aligned patch pair, compatible with Next's React 19 range, full fresh CI passed. **Recommended merge candidate after human diff/lockfile review**; not merged by this agent |

### Compatibility findings

- **TypeScript 7 / Next:** the installed Next **16.4.5** documentation and
  [current official Next TypeScript documentation](https://nextjs.org/docs/app/api-reference/config/typescript#using-typescript-7)
  explicitly support the project-local TypeScript 7 **CLI**. It is therefore
  incorrect to label Next itself universally incompatible with TS 7. This project's
  test harness calls `require('typescript').transpileModule` and
  `JsxEmit.ReactJSX`, which TS 7 does not provide. PR #6's locked
  `@typescript-eslint/parser` **8.72.2** additionally declares TypeScript
  **`>=4.8.4 <6.1.0`**. These concrete project-tooling constraints justify deferral,
  independently of the stale-base test failures. No compiler-API shim, parser
  override, ignored type error or major upgrade is introduced.
- **ESLint 10 / Next config:** PR #8 locks ESLint **10.14.0**, whose Node engine
  accepts CI Node 24, and eslint-config-next **16.4.5**, whose direct ESLint peer is
  `>=9.0.0`. However, its nested `eslint-plugin-react` **7.37.5** declares
  **`^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9.7`**, excluding 10. A successful npm
  install or permissive parent range does not establish a supported plugin runtime.
  The historical run never reached lint, so a specific ESLint 10 lint exception is
  **not** claimed. Retain green ESLint 9; require compatible plugins and the
  [ESLint 10 migration review](https://eslint.org/docs/latest/use/migrate-to-10.0.0)
  before considering this major update. No peer-dependency bypass is appropriate.
- **React pair:** #9's manifest and lockfile both use React/React DOM **19.3.1**;
  React DOM's React peer `^19.3.1` is satisfied, and current Next allows `^19.0.0`.
  Its head **`db452502b57533b8739a17e29998db59841b913a`** includes the exact verified
  main commit (merge base equals `8d65018`, behind 0). Authenticated run
  [**43594250934**](https://github.com/kaviigfr/ProjectFlow/actions/runs/43594250934)
  matches that head, with **every step in all three jobs SUCCESS**. All jobs
  completed by **2026-11-14 12:22:18 UTC**; the run was updated at **12:22:19 UTC**. The grouping configured in the repaired main branch
  has produced the intended compatible pair. PR #7 was already closed unmerged at
  **12:19:34 UTC**; that state was observed, not changed here.
- **GitHub Actions majors:** inspected the proposed **exact pinned commits**'
  `action.yml` and README, not just mutable version labels:
  [setup-java 6.2.0](https://github.com/actions/setup-java/blob/77dd5b2ce225ea11469928ac317850245a74ae78/README.md),
  [setup-node 7.1.0](https://github.com/actions/setup-node/blob/949feb2413d6458794dcd2491c4babbbce0c15c1/README.md),
  [checkout 7.0.1](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/README.md).
  All use **node24**; the documented minimum runner **2.327.1** is below observed
  hosted runner **2.338.2** (also above checkout's container-auth threshold 2.329.0).
  ESM implementation changes require no input adaptation here. Setup-java retains
  Temurin/Java 25 inputs. Setup-node's removed dummy auth-token fallback is irrelevant
  because this workflow sets neither registry-url nor publishing credentials.
  Checkout v7's safer fork handling for `pull_request_target`/`workflow_run` does
  not affect the ordinary `pull_request` trigger used here. Never add its unsafe
  opt-in. Preserve `persist-credentials: false`, `contents: read`, SHA pins and
  history `fetch-depth: 0`. These are compatibility findings, **not fresh PR passes**.

### Evidence, validation and scope

Only **this documentation file** changes. No code/dependency fix is needed to
finalize the now-green baseline; package manifests, lockfiles, test assertions,
workflow/Dependabot configuration and security gates remain unchanged. Consequently
no new code/dependency change triggers the requested full local regression cycle.
The verified remote main run already executed backend verify/package, all frontend
checks and both security scanners; the preceding local macOS/Linux verification is
preserved above. **No local backend/frontend suite is claimed rerun in this
finalization pass.** `git diff --check` and a final diff/scope check pass.

Read-only commands used (with actual PR heads/main SHA for placeholders):

```sh
gh run view 43594153419 --repo kaviigfr/ProjectFlow \
  --json databaseId,url,headSha,conclusion,createdAt,updatedAt,event,jobs
gh run view 43594250934 --repo kaviigfr/ProjectFlow \
  --json databaseId,url,headSha,headBranch,conclusion,createdAt,updatedAt,event,jobs
gh pr list --repo kaviigfr/ProjectFlow --state open --limit 100 \
  --json number,title,headRefOid,headRefName,statusCheckRollup
gh api 'repos/kaviigfr/ProjectFlow/pulls?state=all&per_page=100'
gh api repos/kaviigfr/ProjectFlow/pulls/PR_NUMBER
gh api repos/kaviigfr/ProjectFlow/pulls/PR_NUMBER/files
gh api repos/kaviigfr/ProjectFlow/compare/MAIN_SHA...PR_HEAD_SHA
gh api 'repos/kaviigfr/ProjectFlow/contents/frontend/package-lock.json?ref=PR_HEAD_SHA'
gh api 'repos/actions/ACTION/contents/action.yml?ref=PINNED_SHA'
gh api 'repos/actions/ACTION/contents/README.md?ref=PINNED_SHA'
gh run view 43594153419 --repo kaviigfr/ProjectFlow --job JOB_ID --log
git diff --check
git status --short
```

API JSON, exact action source/README, selected lockfiles and restricted local job
logs are retained under `/tmp/projectflow-phase13-finalization-lwhst3fz`; no token
or credential values were printed. Machine assertions match the PR #9 run and main head SHAs,
all job/step conclusions and PR #9 ancestry. Open-check snapshots and all-state PR
inspection cover #1–#9, including the closed PR and absence of newer PRs.

### Safe execution order and outstanding limitations

1. Review this documentation-only diff. No additional main code/dependency repair
   is necessary to claim the recorded Phase 13 CI milestone.
2. A human may review and merge #9 if its exact head/checks remain current; then
   require the resulting **new main commit's** complete workflow to succeed. This
   review does not authorize or perform that merge and cannot predeclare its result.
3. Refresh/retest the compatible patch candidates #4/#5 and action candidates
   #1–#3 against the then-current main. Review Next/lint-config alignment and action
   major release changes. Merge only reviewed, fresh green updates, one controlled
   change at a time; recheck main and remaining PR ancestry after each change.
4. Leave #7 closed. Defer #6/#8 until their specific compiler/plugin constraints
   are resolved in separate reviewed maintenance work; do not force a major version
   just to remove a Dependabot notification. Keep existing security checks active.
5. Retain the outstanding hosted-environment prerequisites: real Supabase object
   ownership/ACLs/default privileges/RLS, least-privilege Auth lookups, separate
   runtime/migration secret custody and startup configuration; production invitation
   keys/rotation/restore, receiver deduplication, outbox monitoring, ingress/TLS and
   repository protection settings. CI uses disposable fixtures and proves none of
   those actual hosted properties. Moderate npm advisories still need separate triage.

No PR was modified, closed, merged or rerun; no branch refresh, settings change,
staging, commit, push, deployment, hosted Supabase access, credential change or Phase
14 development was performed. Current green CI is evidence for its exact commit,
not a permanent security guarantee or approval of stale PRs.
