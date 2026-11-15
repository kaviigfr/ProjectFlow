# Phase 15C — free-hosting compatibility validation

2026-11-15 (Asia/Colombo). Final verification baseline `cb7482a`; original attempt baseline `cd2c826`. Local Linux-container investigation only. No hosted Supabase access/SQL, deployment, paid resource, browser, full Maven suite, frontend build, security scan, commit or push. Existing developer PostgreSQL and BossOwner resources are outside this test's ownership.

## Final artifact-based verification — PASS for tested local conditions

The separately authorized final attempt reused the freshly packaged local executable JAR, avoiding another Maven dependency-resolution build. Manifest checks confirmed JarLauncher, the intended Start-Class, exactly one packaged `com/projectflow/backend/BackendApplication.class`, an embedded POM matching current source, and the exact current free-profile configuration.

- JAR size: **61,492,963 bytes** (58.64 MiB).
- JAR SHA-256: `b9b7d3555e0328e5556df00af541212065cc7895fe410494d5f977b1c58bf875`.
- Image: `projectflow-15c:final`, ID `sha256:56a36116179b25638553c2820914c5a99825bc1b322cc29d9a3fd597ac7aba78`.
- Actual platform: **Linux arm64**, in the local Docker Desktop Linux VM. No amd64 or hosted Render run is claimed.

### Smallest packaging change and exact command

Added `backend/Dockerfile.artifact`: it copies only the verified executable JAR, compiles the existing configuration guard with the pinned JDK, and uses a **byte-identical final runtime stage** from `backend/Dockerfile`. The normal source-building Dockerfile remains unchanged. The build-context allowlist now permits only the specifically named JAR under `target`; other target artifacts remain excluded. No application, entrypoint, JWT, CORS, database migration or profile behavior changed.

```sh
docker build --network=none --progress=plain   -f backend/Dockerfile.artifact -t projectflow-15c:final backend
```

This was **one** build with a 180-second supervisor limit: **PASS, exit 0 in 6.965 seconds**. It used cached pinned base images and no Maven/dependency download. The network restriction applies to build steps, not a general promise about registry metadata resolution. No second build or startup was attempted.

The artifact path requires a freshly packaged, trusted, reviewed JAR. A deployment pipeline must verify its commit provenance/checksum and existing CI security gates before staging it; the local checks above are not a CI attestation. The ignored JAR was not committed. A repository-only Render checkout does not magically receive this artifact: future delivery requires an approved artifact/image pipeline or the original source build. This session did not configure one or deploy anything.

### Measured results

| Check | Actual result |
| --- | --- |
| Container memory | **536,870,912 bytes (512 MiB)**, cgroup `memory.max` verified |
| Swap / CPU / process limits | Swap **0**; `cpu.max` **100000 100000** (one CPU); PID limit **128** |
| Startup to HTTP health UP | **11.083 seconds**, including container start and bounded polling |
| `/actuator/health` | **HTTP 200**, status UP; PostgreSQL dependency available |
| ES256 identity | **HTTP 200**, returned the synthetic JWT subject |
| Negative authentication | Anonymous, expired and wrong-audience requests each **HTTP 401** |
| Restricted persistence | Profile **HTTP 200**, organization creation **HTTP 201**, organization list **HTTP 200**; organization independently present in PostgreSQL |
| Migration/runtime boundaries | V1–V7 applied by a separate non-superuser migrator; runtime had no ownership/escalation/schema CREATE and **no Auth SELECT grant** |
| Idle observation | **62.349 seconds**, health-only polling and no further business traffic |
| Idle cgroup memory | **304.11–309.27 MiB**; final sample **309.14 MiB** |
| Peak accounted memory | **309.61 MiB**, from cgroup `memory.peak`, including native allocations/cache |
| Maximum sampled process RSS | **238.11 MiB**; maximum sampled process threads **27** |
| OOM/resource events | `oom`, `oom_kill`, `max` and `high` event counters all **0** |
| Process state before cleanup | Running, `OOMKilled=false`; no unexpected exit or application exception observed |
| Whole fixture/check/cleanup run | **80.594 seconds**, supervisor exit 0 |

Twenty-six memory/thread samples were collected across startup and idle. The cgroup peak leaves **202.39 MiB (~39.5%)** headroom under the test's 512 MiB ceiling, exceeding the proposed 15% small-demo target for this limited workload. It does **not** establish that untested concurrency, larger data, prolonged uptime, a different CPU allocation or amd64 will fit. Process RSS and cgroup memory use different accounting; neither is substituted for the other.

PID 1's actual command line confirmed the original heap/metaspace/direct-memory/code-cache/stack/GC/CPU flags and forced free profile, Flyway-off, Hibernate validate, ES256/audience and invitation-off settings listed below. The observed 27 total JVM threads include non-Tomcat JVM/scheduler threads; the configured Tomcat request-thread ceiling remains 16. No JVM limit was relaxed to pass the test. The test also applied a read-only root filesystem and a 64 MiB ephemeral `/tmp`.

Fixtures were entirely local: cached PostgreSQL 17, generated credentials, a synthetic minimal Auth table with RLS retained, a separately privileged migrator and an ES256 HTTPS JWKS issuer. JDBC used `verify-full` with a disposable CA, and Java trusted only the fixture CA added through a test truststore for the issuer. Only public certificate/trust material was mounted into the application. Test signing keys, tokens and database passwords were never printed. These signed test tokens verify the actual backend decoder; they are **not hosted Supabase login/session evidence**. No browser was used.

### Final cleanup — PASS

Ownership labels were checked before removing the three test-owned containers and their anonymous database volume/network. Cleanup reported **zero errors**, **zero remaining owned containers/networks**, **zero new running containers**, and **zero new volumes/networks**. All baseline networks/volumes were preserved, and all **10** baseline running containers—including developer PostgreSQL and BossOwner resources—remained running. No global prune or unowned removal occurred. The private fixture directory and its credentials/certificates/tokens were erased. Forced removal was used after measurement; graceful shutdown under load was not tested.

The built image and ordinary build cache are retained intentionally, not running infrastructure. Non-secret result records remain at `/tmp/projectflow-15c-final/build-result.json`, `runtime-result.json` and `harness-result.json`; samples and effective limits are in the runtime result. The temporary local harness is not committed and does not contain generated secret values after fixture erasure.

**Local 512 MiB result: PASS for this Linux arm64 startup/small authenticated workload. Hosted release: still NO-GO pending the independent Supabase, amd64/Render and HTTPS/operational gates below.**

## Original attempt: test contract and exact deployment configuration

The original build attempt, with a **600-second wall-clock limit**, used the source-building backend Dockerfile:

```sh
docker build --progress=plain -t projectflow-15c:cd2c826 backend
```

Pinned official multi-platform base indexes:

- Builder: `eclipse-temurin:25-jdk-noble@sha256:80f67fb3d6f76e2d817d98a4cc2a9cf05f054d4e6adc5e2144bde671d722e63f`.
- Runtime: `eclipse-temurin:25-jre-noble@sha256:e3b6f7887a50f20d8f07abf279d8a81a5953fb398a9555bd9edd56b9bd15968c`.

The Docker daemon reports `aarch64`; default image resolution targets **Linux arm64**, not an amd64 Render host. A successful native run would establish only the tested platform/resource conditions, not Render's CPU/network behavior. No second/emulated build was performed in that original session; the final artifact attempt above was separately authorized.

The image runs UID/GID 10001, Java 25 and profile `free`, with host-controlled unprivileged port binding. JVM arguments: initial heap 64 MiB, max heap 192 MiB, metaspace cap 128 MiB, code cache 32 MiB, direct memory 24 MiB, stack 512 KiB, Serial GC, one active processor and exit on OOM. Tomcat max 16/min-spare 2 threads, 64 connections/32 accept backlog; Hikari maximum 2/minimum-idle 0 and acquisition timeout 5 seconds. Shutdown budget is 20 seconds. Flyway and invitations/HTTP worker are forced off; Hibernate validates the existing schema. ES256 and the expected audience remain enforced.

Prepared one-run container restrictions: `--memory 512m --memory-swap 512m --cpus 1 --pids-limit 128 --read-only`, a 64 MiB ephemeral `/tmp`, an ownership-labelled disposable network, and loopback-only API publication. The 512 MiB limit includes heap, native overhead, stacks and accounted cache; heap caps alone cannot prove feasibility. A short one-CPU test cannot reproduce Render's published fractional-CPU scheduling or a sleeping instance.

Prepared fixtures use cached PostgreSQL 17, generated test-only credentials, separate migration/runtime roles, V1–V7 and a minimal local Auth foreign-key table. PostgreSQL TLS requires hostname/certificate verification. A local HTTPS JWKS fixture signs ES256 JWTs for synthetic identities, with a trusted disposable CA; no token is passed in command arguments or printed. This is a cryptographic API fixture, **not a real Supabase Auth login/session or managed Auth RLS proof**. No runtime Auth SELECT grant is necessary for the invitation-disabled test.

The bounded runtime plan, conditional on a successful build, measures time from container start to HTTP health UP, cgroup current/peak/events, process RSS/thread count, anonymous rejection, valid identity, invalid audience/expired-token rejection, profile and organization persistence, and 60 seconds of idle health/stability. It is one focused startup/API check, not a load or soak test. No system Chrome or Playwright is involved.

## Original attempt result — historical evidence

**Original verdict: UNVERIFIED memory compatibility.** The source-image build timed out; the final artifact run above now provides the local runtime evidence. No substitute artifact, second build, download retry or runtime launch was attempted.

| Measurement / check | Observed evidence |
| --- | --- |
| Build result | Wrapper exit **124**, timeout **600.025 seconds (10m 0.025s)** |
| Base image fetch | Both pinned indexes resolved; runtime layers finished downloading/extracting at BuildKit elapsed **424.6s** |
| Last active stage | `[build 8/8] RUN ./mvnw -B -ntp -DskipTests -Dproject.build.outputTimestamp="2026-11-15T00:00:00Z" package && javac -d /guard deploy/DeploymentGuard.java` |
| Packaging evidence | Final buffered log contains project scanning at Maven-step 56.11s and repository metadata at 94.67s, followed by HTTP 401 metadata warnings at 101.6/102.9s; no successful packaging before supervisor cancellation |
| Cancellation | BuildKit reported `#14 CANCELED` and `failed to solve: Canceled: context canceled` |
| Deployment image | `projectflow-15c:cd2c826` **does not exist**; no final image ID or executable artifact from this build |
| Linux architecture actually run | **None**; daemon/default build target Linux arm64 only, no application runtime executed |
| Startup time | **UNVERIFIED — no startup attempted** |
| Peak/idle memory | **UNVERIFIED — no samples**, not zero |
| Health / authenticated API | **NOT RUN**, no HTTP results or persistence claim |
| JVM/thread/cgroup effective limits | Intended configuration reviewed; **runtime enforcement UNVERIFIED** |
| Idle stability / OOM / unexpected exits | **UNVERIFIED — no application process existed**; no no-OOM claim |

The final buffered log supersedes the original live-tail impression of a silent Maven step. Initial image transfer was slow, and cold Maven repository/dependency resolution was the likely remaining bottleneck, including inherited Flyway repository metadata HTTP 401 responses. No compiler/test-phase progress established a compilation or test bottleneck. Cancellation was the supervisor timeout, not evidence of application OOM. The final artifact path avoids repeating dependency resolution without changing runtime trust or security checks.

### Cleanup evidence

Final read-only Docker/process inspection confirmed:

- All **10** baseline running containers remain running, including the developer/BossOwner resources; none was stopped/restarted or modified.
- **Zero** new running containers and **zero** containers with the Phase 15C ownership label; the prepared database/JWKS/API fixtures were never created.
- All baseline network IDs and volume names remain; **zero** new networks or volumes.
- **Zero** remaining Docker/buildx processes for this tagged build; BuildKit cancellation completed.
- Only ordinary downloaded BuildKit layers/cache may remain. No global image/volume/cache pruning was performed, and no developer resource was removed.
- No test credentials, certificates, tokens or private fixture workspace were generated because the prepared runtime script was not executed. Its unused temporary source was removed. Non-secret build/result records remain under `/tmp/projectflow-15c/` for diagnosis.

Build evidence files: `/tmp/projectflow-15c/build.log`, `build-result.json`, `cleanup-result.json`. These are local audit artifacts, not application inputs or committed files.

## Supabase Free readiness audit — repository evidence only

Reviewed [Phase 15B](PHASE-15B-free-hosting.md), [verification SQL](deployment/verify-free-hosting.sql), [complete hosted guide](PHASE-13-hosted-verification.md), application/default/free properties, deployment guard/entrypoint, SecurityConfig, Auth-dependent services, outbox maintenance and migrations. No provider account, hosted endpoint or environment credential was inspected.

| Requirement | Assessment / acceptance still needed |
| --- | --- |
| Migration/runtime separation | Instructions correctly require different non-owner runtime and migration principals, with no runtime DDL/escalation/history access. Container forces Flyway off; standalone migration tool must be pinned/provisioned separately. Default application properties still enable Flyway outside this launcher/profile: use only the reviewed launch path. Hosted role provisioning/ownership/inherited/PUBLIC/default ACLs remain **pending**. |
| Runtime grants | Phase 15B's explicit DML list covers V1–V7 application tables, including both V7 tables, without granting Flyway history or all Auth data. Schema usage is explicit. Actual table ownership, role memberships, grant options, callable security-definer functions and database/schema CREATE/TEMP privileges require the full hosted guide. A role name or startup guard is not proof of effective privilege. |
| Read-only verification SQL | Uses a read-only transaction and catalogs; no credential/data dumps or grant changes. It is an inventory, not self-asserting pass/fail or a comprehensive tenant/browser-role audit. The referenced full guide is required; do not interpret an empty result or run as an admin as runtime-login evidence. |
| Tenant isolation | Shared JDBC DML relies on service membership/role/author/recipient checks and organization-scoped resource queries. This is not tenant-specific database RLS. Hosted two-organization API negatives and browser `anon`/`authenticated` table/RPC denial remain **pending**. Preserve the separation between database privilege boundaries and application tenancy. |
| Auth foreign key / lookup | V1 references real `auth.users`; same Supabase project database/Auth is mandatory. Migration principal needs only provider-supported Auth schema usage and `REFERENCES(id)`. Invitation-enabled code reads `id`, `email`, `email_confirmed_at`; neither broad SELECT nor disabled/bypassed RLS is acceptable. Column grants alone do not prove row visibility. Supported hosted lookup remains **pending**. |
| Invitation-disabled scope | New creation fails closed before Auth lookup; worker polling skips dispatch. However maintenance still runs when workers are disabled and can consult Auth for existing live jobs. Use a genuinely new/verified empty portfolio queue, or reconcile imported jobs with authorized operators; disabling HTTP delivery does not disable all outbox database activity. Do not grant broad Auth access merely to suppress maintenance warnings. |
| ES256 | Decoder restricts configured algorithm, issuer, audience, UUID subject and expiration; container fixes ES256/audience. Guard requires matching HTTPS issuer/JWKS. Real hosted signing keys, HTTPS trust, session lifecycle and public-backend rejection still need evidence. No test-only issuer or private signing key belongs in a deployment. |
| IPv4 / pooler | Prefer direct connections only where IPv6 works without paid IPv4. Supavisor session mode is the documented fallback for persistent JDBC; verify custom-role login format/effective principal, prepared statements and migration locking. Do not substitute a default privileged account or assume transaction pooling works. No hosted network/DNS/session-pooler compatibility was measured. |
| PostgreSQL TLS | Guard requires `verify-full` and an explicit absolute CA file path; it rejects URL credentials, duplicate/unknown connection options and unsafe SSL factories. Host must provision a readable correct CA and verify certificate hostname/pooler routing. A server TLS status alone does not prove client trust verification. |
| Limits / recovery | Current project connection limits, reserved Auth/admin headroom, free quota/inactivity and independent encrypted backup/restore remain **pending**. A two-connection application budget does not establish provider capacity. No paid IPv4/PITR/resource assumption is allowed. |

**Instructions preserve the intended security model conditionally; they do not establish Supabase Free/account compatibility.** If managed Auth policy/role provisioning cannot support the model, stop rather than using service-role credentials, runtime ownership, disabled RLS or broad Auth grants. Invitations remain unavailable until lookup, authenticated/idempotent receiver, email, key recovery and operational gates are satisfied.

## Remaining release gates and recommendation

- **Local arm64 startup/small-workload gate closed by the final run above.** Actual amd64/Render behavior, fractional CPU/cold starts, sustained/concurrent load and long-lived memory remain unverified.
- Retain the Phase 15B 15% memory-headroom target and zero OOM/restart criterion; a minute of idle stability cannot establish concurrency/long-lived memory behavior.
- Complete actual hosted role/login and browser-role denial metadata, tenant/API checks, session/issuer/JWKS and verified TLS/session-pooler evidence under a separately authorized task.
- Verify real Vercel/Render HTTPS/cookies/headers and cold-start error/retry behavior. The current 10–12 second proxy bounds cannot cover minute-scale wake-up; do not weaken them or silently replay writes.
- Keep invitations disabled and resolve SMTP/onboarding policy, independent backup/restore, monitoring and account/free-tier eligibility before exposing valuable data or promising public registration.

No local result in this phase can certify production security or authorize deployment. The next execution must be separately authorized; no automatic retry, hosted migration or paid fallback is implied.

## Focused checks and change scope

- Existing standalone deployment guard: compiled with local Java 25; **valid case plus 16 rejection cases PASS**. This is configuration checking, not the deployment image's build/runtime result.
- Final runtime fixture script: Python AST syntax checked, generated outside the repository, executed once locally and not deployed.
- Final document/local-link/fence checks, read-only SQL/forced security-policy assertions and `git diff --check`: **PASS**.
- Final changes: this report, optional `backend/Dockerfile.artifact` and the narrow JAR exception in `backend/.dockerignore`. Original runtime Dockerfile, application/profile/entrypoint, migrations, environment templates and QA suites remain unchanged.

**Safe to commit the scoped packaging/report changes: YES, with the explicit platform/load/hosted gaps above. Local measured memory verification: PASS; production/hosted deployment approval is not granted.** Existing Phase 15A/15B and hosted verification instructions are preserved.
