# Phase 13 — consolidated local security verification

**2026-11-14, Asia/Colombo · baseline `main` / `a709732`, initially clean.**
Restricted-role operation and security gate behavior passed in the initial local pass.
**Latest Java result: PASS**, completed in the `7dfd94e` recovery follow-up below:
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
