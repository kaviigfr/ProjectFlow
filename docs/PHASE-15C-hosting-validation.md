# Phase 15C — free-hosting compatibility validation

2026-11-15 (Asia/Colombo), baseline `cd2c826`. Local Linux-container investigation only. No hosted Supabase access/SQL, deployment, paid resource, browser, full Maven suite, frontend build, security scan, commit or push. Existing developer PostgreSQL and BossOwner resources are outside this test's ownership.

## Test contract and exact deployment configuration

One build attempt, with a **600-second wall-clock limit**, uses the unchanged backend Dockerfile:

```sh
docker build --progress=plain -t projectflow-15c:cd2c826 backend
```

Pinned official multi-platform base indexes:

- Builder: `eclipse-temurin:25-jdk-noble@sha256:80f67fb3d6f76e2d817d98a4cc2a9cf05f054d4e6adc5e2144bde671d722e63f`.
- Runtime: `eclipse-temurin:25-jre-noble@sha256:e3b6f7887a50f20d8f07abf279d8a81a5953fb398a9555bd9edd56b9bd15968c`.

The Docker daemon reports `aarch64`; default image resolution targets **Linux arm64**, not an amd64 Render host. A successful native run would establish only the tested platform/resource conditions, not Render's CPU/network behavior. No second/emulated build is authorized by this one-attempt plan.

The image runs UID/GID 10001, Java 25 and profile `free`, with host-controlled unprivileged port binding. JVM arguments: initial heap 64 MiB, max heap 192 MiB, metaspace cap 128 MiB, code cache 32 MiB, direct memory 24 MiB, stack 512 KiB, Serial GC, one active processor and exit on OOM. Tomcat max 16/min-spare 2 threads, 64 connections/32 accept backlog; Hikari maximum 2/minimum-idle 0 and acquisition timeout 5 seconds. Shutdown budget is 20 seconds. Flyway and invitations/HTTP worker are forced off; Hibernate validates the existing schema. ES256 and the expected audience remain enforced.

Prepared one-run container restrictions: `--memory 512m --memory-swap 512m --cpus 1 --pids-limit 128 --read-only`, a 64 MiB ephemeral `/tmp`, an ownership-labelled disposable network, and loopback-only API publication. The 512 MiB limit includes heap, native overhead, stacks and accounted cache; heap caps alone cannot prove feasibility. A short one-CPU test cannot reproduce Render's published fractional-CPU scheduling or a sleeping instance.

Prepared fixtures use cached PostgreSQL 17, generated test-only credentials, separate migration/runtime roles, V1–V7 and a minimal local Auth foreign-key table. PostgreSQL TLS requires hostname/certificate verification. A local HTTPS JWKS fixture signs ES256 JWTs for synthetic identities, with a trusted disposable CA; no token is passed in command arguments or printed. This is a cryptographic API fixture, **not a real Supabase Auth login/session or managed Auth RLS proof**. No runtime Auth SELECT grant is necessary for the invitation-disabled test.

The bounded runtime plan, conditional on a successful build, measures time from container start to HTTP health UP, cgroup current/peak/events, process RSS/thread count, anonymous rejection, valid identity, invalid audience/expired-token rejection, profile and organization persistence, and 60 seconds of idle health/stability. It is one focused startup/API check, not a load or soak test. No system Chrome or Playwright is involved.

## Observed result

**Verdict: UNVERIFIED memory compatibility; NO-GO for hosting release.** The single exact-image build timed out. No substitute artifact, second build, download retry or runtime launch was attempted.

| Measurement / check | Observed evidence |
| --- | --- |
| Build result | Wrapper exit **124**, timeout **600.025 seconds (10m 0.025s)** |
| Base image fetch | Both pinned indexes resolved; runtime layers finished downloading/extracting at BuildKit elapsed **424.6s** |
| Last active stage | `[build 8/8] RUN ./mvnw -B -ntp -DskipTests -Dproject.build.outputTimestamp="2026-11-15T00:00:00Z" package && javac -d /guard deploy/DeploymentGuard.java` |
| Packaging evidence | No Maven application/build progress or successful packaging output before deadline; stage canceled by the bounded supervisor |
| Cancellation | BuildKit reported `#14 CANCELED` and `failed to solve: Canceled: context canceled` |
| Deployment image | `projectflow-15c:cd2c826` **does not exist**; no final image ID or executable artifact from this build |
| Linux architecture actually run | **None**; daemon/default build target Linux arm64 only, no application runtime executed |
| Startup time | **UNVERIFIED — no startup attempted** |
| Peak/idle memory | **UNVERIFIED — no samples**, not zero |
| Health / authenticated API | **NOT RUN**, no HTTP results or persistence claim |
| JVM/thread/cgroup effective limits | Intended configuration reviewed; **runtime enforcement UNVERIFIED** |
| Idle stability / OOM / unexpected exits | **UNVERIFIED — no application process existed**; no no-OOM claim |

Slow initial layer transfer is directly visible. The underlying cause of the silent packaging step is **not established**: the log does not distinguish Maven-wrapper distribution fetching, repository/DNS/TLS access or subsequent Maven work. Cancellation is the timeout mechanism, not proof of a broken application or insufficient RAM. Do not infer 512 MiB failure from a build that never produced an image. A separately authorized future attempt should first diagnose build-container Maven/repository connectivity; do not change trust/security checks to make downloads work.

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

- Obtain an actual successful exact-image build and bounded Linux 512 MiB health/authenticated-persistence/idle measurement before declaring memory suitability. If only arm64 passes, document the separate amd64/Render platform gap.
- Retain the Phase 15B 15% memory-headroom target and zero OOM/restart criterion; a minute of idle stability cannot establish concurrency/long-lived memory behavior.
- Complete actual hosted role/login and browser-role denial metadata, tenant/API checks, session/issuer/JWKS and verified TLS/session-pooler evidence under a separately authorized task.
- Verify real Vercel/Render HTTPS/cookies/headers and cold-start error/retry behavior. The current 10–12 second proxy bounds cannot cover minute-scale wake-up; do not weaken them or silently replay writes.
- Keep invitations disabled and resolve SMTP/onboarding policy, independent backup/restore, monitoring and account/free-tier eligibility before exposing valuable data or promising public registration.

No local result in this phase can certify production security or authorize deployment. The next execution must be separately authorized; no automatic retry, hosted migration or paid fallback is implied.

## Focused checks and change scope

- Existing standalone deployment guard: compiled with local Java 25; **valid case plus 16 rejection cases PASS**. This is configuration checking, not the deployment image's build/runtime result.
- Runtime fixture script: Python AST syntax checked; generated outside the repository and not deployed.
- Final document/local-link/fence checks, read-only SQL/forced security-policy assertions and `git diff --check`: **PASS**.
- Repository change is this report only; application, image definition, environment templates, migrations, credentials and QA suites remain unchanged.

**Safe to commit this documentation-only milestone: YES. Deployment/memory GO: NO — build and runtime evidence remain incomplete.** Existing Phase 15A/15B and hosted verification instructions are preserved. No application or deployment artifact was changed to bypass the blocker.
