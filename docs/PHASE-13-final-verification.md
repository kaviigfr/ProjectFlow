# Phase 13 — consolidated local security verification

**2026-11-14, Asia/Colombo · baseline `main` / `a709732`, initially clean.**
Local verification is complete. Restricted-role operation and security gate behavior
**PASS**. Java vulnerability analysis remains **UNVERIFIED** because both required
Trivy database downloads timed out. This is **not production deployment clearance**.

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

## Failed and UNVERIFIED items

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

## Java scan and moderate findings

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
| Java advisory gate | **UNVERIFIED / RELEASE BLOCKER**: obtain current vulnerability and Java index DBs, complete rootfs scan, confirm real package coverage, triage HIGH/CRITICAL and separately record lower findings |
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

**Remaining blockers:** real Java advisory verification and hosted deployment checks
above. Local privileges are demonstrated, not asserted for Supabase. Restore scanner
registry connectivity or provision authenticated/trusted DB mirrors in the authorized
CI environment, rerun the existing fail-closed scan and inspect actual Java results.
Review scanner warnings and compare detected packages against the packaged inventory;
the two sentinel checks alone cannot prove coverage of all 92 nested libraries.
Then obtain a separately authorized hosted metadata review and nonproduction
key/provider/monitoring rollout check. No hosted action is part of this task.

Git remains `main` / `a709732`: one new test, this new report and a cross-reference in
the existing Phase 13 report, all unstaged/uncommitted. No production deployment is
recommended until the release blocker and deployment prerequisites are resolved.
