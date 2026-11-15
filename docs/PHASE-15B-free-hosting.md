# Phase 15B — $0 portfolio hosting preparation

2026-11-15; baseline `c8437c1` plus the existing [Phase 15A audit](PHASE-15A-deployment-plan.md). **Prepared for review, NOT approved to deploy. Hosted GO/NO-GO: NO-GO pending the checks below.** No cloud resources, databases, credentials, existing containers or GitHub settings were changed. No deployment, hosted migration, full suite or CI run occurred.

## Recommended architecture and feasibility

Use **Vercel Hobby / Next.js Node 24**, **Render Free / Java 25 Docker web service**, and **one Supabase Free project / PostgreSQL plus ES256 Auth**. Use provider HTTPS subdomains, no paid domain, disks, IPv4 add-on, backup add-on or email subscription. Keep invitations disabled. This is a personal, non-commercial, low-traffic demonstration with synthetic/non-sensitive data, accepted cold-start interruptions and no availability guarantee. It is not the production architecture recommended in Phase 15A.

The frontend remains SSR with Route Handlers, Server Actions, its existing proxy, headers and Auth cookies. No static export, JWT/CORS/CSP relaxation, direct-browser database access, tenant RLS workaround or architecture replacement is introduced. Vercel must reach Render's **public HTTPS** origin; Render private networking cannot serve this arrangement. Next server-to-server requests attach the user's Bearer token; browsers continue to use same-origin Next endpoints, so backend's localhost-only CORS need not be broadened. A public backend still verifies every protected request; CORS is not a firewall.

### Provider evidence and limits

Public official documentation reviewed on the audit date. This establishes published features/limits, not this account's eligibility or a working deployment. Check dashboards/terms before provisioning; limits can change.

| Service | Confirmed published constraints | Outstanding acceptance |
| --- | --- | --- |
| Vercel Hobby | Personal, non-commercial use; quota exhaustion can suspend functionality. Hobby cannot connect Git repositories owned by Git organizations. Node 24 is supported. | Confirm account/repository ownership eligibility and current build/function/transfer quotas; verify locked Next version and features in a real deployment |
| Render Free | 512 MB; sleeping after 15 minutes idle, roughly minute-scale wake-up; 750 workspace instance-hours/month; ephemeral filesystem. Outbound SMTP ports are blocked. | Actual Java image build, memory/startup capacity, public health response, port and external database connectivity |
| Supabase Free | 500 MB database, shared resources, two active free projects; inactivity can pause a project. No paid backup/PITR assumption. | Account quota, actual connection limits, role provisioning, Auth signing settings and tested recovery |

Sources: [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vercel limits](https://vercel.com/docs/limits), [Node 24 support](https://vercel.com/changelog/node-js-24-lts-is-now-generally-available-for-builds-and-functions), [Render Free](https://render.com/docs/free), [Render resource example](https://render.com/articles/from-side-project-to-production-scaling-your-first-app), [Supabase pricing](https://supabase.com/pricing).

**Cost target: $0/month within those plans/quotas, not a guarantee of unlimited operation.** Do not activate trials, paid instances, extra projects, add-ons or paid email to complete this plan. Paid upgrades, custom domains, extra bandwidth/build capacity, paid database compute/backups/IPv4 and external email providers can create charges. Review billing controls individually; do not assume every provider has a universal spend cap or that free overages automatically remain free. If a step requires payment, stop and revise the scope. Account identity/card verification may still be required by a provider; no accounts were inspected here.

If Render cannot pass memory/latency acceptance, **do not claim this backend fits free hosting**. A realistic alternative is an available OCI Always Free Ampere VM with enough RAM, the same Java container and a reviewed HTTPS reverse proxy, retaining Vercel and Supabase. This requires account eligibility, available regional capacity, ARM image validation, firewall/OS patching, TLS and backup ownership; idle instances may be reclaimed. Use only the account's Always Free allocation, never trial credits or paid fallback. [Oracle Free Tier](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm) and [Always Free constraints](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). No universal, always-on, zero-cost replacement is guaranteed. If neither option passes, keep the demonstration local rather than weakening security or silently spending money.

## Prepared artifacts

- `backend/Dockerfile`: official multi-platform Temurin Java 25 JDK/JRE image indexes pinned by digest, multi-stage Maven packaging, fixed default archive timestamp, runtime UID/GID 10001, no build tool/source in final image.
- `backend/.dockerignore`: allowlisted build inputs; no local environment files, credentials, target artifacts or Git history sent as build context.
- `backend/deploy/entrypoint.sh`: host port binding, fixed bounded JVM settings, non-development profile, Flyway disabled, Hibernate validation, ES256/expected audience, invitations/worker disabled. It accepts no extra launch arguments.
- `backend/deploy/DeploymentGuard.java`: standalone preflight compiled in the build stage; rejects missing configuration, privileged default DB username, insecure/ambiguous JDBC TLS options, URL credentials, mismatched HTTPS issuer/JWKS, migration credentials/config overrides and invitation activation. Errors never echo inputs. This checks configuration shape, **not effective database privileges**.
- `application-free.properties`: opt-in small connection/thread pools, bounded connection acquisition, graceful shutdown and safe error detail settings. Existing local/default/QA profiles are unchanged.
- `frontend/vercel.json`: existing Next framework build plus a deployment-only environment preflight; normal local/CI build commands are unchanged. No header overrides, rewrites or production secrets.
- Frontend/backend `.env.production.example`: empty sensitive fields and explicit disabled delivery, never runnable credentials. Frontend preflight supports modern Supabase publishable keys only; legacy JWT client keys need deliberate review, never a service-role workaround.
- Focused Java/Node guard tests and [read-only runtime metadata SQL](deployment/verify-free-hosting.sql).

Packaging pins base image contents and application dependencies to current project declarations/lockfiles; Maven distribution version is fixed by the existing wrapper. It is **not a hermetic or independently reproduced binary build**: Maven still downloads dependencies over TLS and the wrapper currently has no distribution checksum configured. A wrapper checksum/release provenance review is a supply-chain follow-up; no dependencies were upgraded. Refresh pinned image digests through a reviewed security update, not mutable runtime tags.

## Accounts and environment placement

Future human setup: personal Vercel Hobby project with repository root **frontend**, Render **Free Docker web service** with root **backend** / Dockerfile `Dockerfile`, and Supabase Free project in a nearby region. Select Node 24 in Vercel. Review automatic deployment behavior before connecting repositories; disable/delay auto-deploy until the permission/acceptance gates close. This session did not connect accounts or trigger imports.

| Placement | Names | Rules |
| --- | --- | --- |
| Vercel build + runtime | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL` | Public HTTPS origins and public publishable key only; no credentials in URLs; site is canonical Vercel origin; API is Render HTTPS origin |
| Vercel platform | `NODE_ENV` | Platform production behavior; Secure cookies must be observed, not assumed |
| Render runtime secrets | `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWKS_URI` | Restricted custom runtime role, verified TLS, matching project's issuer/JWKS; never build arguments |
| Render platform | `PORT` | Injected by host; container binds all interfaces at that port, unprivileged range |
| Render feature policy | `INVITATION_DELIVERY_MODE`, `INVITATION_OUTBOX_WORKER_ENABLED` | Disabled; launcher enforces this portfolio policy |
| Render optional operations | `JAVA_TOOL_OPTIONS` | Reviewed non-secret JVM diagnostics only; can affect memory/security, do not paste untrusted options |
| Separate human migration environment ONLY | `FLYWAY_URL`, `FLYWAY_USER`, `FLYWAY_PASSWORD`, `FLYWAY_SCHEMAS`, `FLYWAY_DEFAULT_SCHEMA`, `FLYWAY_CREATE_SCHEMAS` | Dedicated migration principal/tool process; never set in Render/Vercel |

Source inventory, future invitation variables and key/profile rotation details remain in Phase 15A. Container forces ES256 and the expected Auth audience, runtime Flyway off and invitations off even if ordinary environment defaults differ. It rejects alternate datasource/JWT/config-file/JSON overrides and Flyway environment inputs. It is not a defense against a malicious platform operator/JVM option or compromised deployment account. Keep such accounts and secret-manager permissions restricted/MFA protected.

Never store frontend deployment environment values in Git. `NEXT_PUBLIC_*` inputs can be inlined at build time; rebuild when changing them, and separate preview/production projects or remove preview access to production configuration. The build preflight uses injected environment variables, not dotenv loading. Provider URLs are public but must never contain credentials. No DB/Auth-admin/webhook/encryption secret belongs in a browser bundle.

## Database setup and migrations — PREPARED, NOT EXECUTED

**Same database is mandatory:** V1's `projectflow.app_users` foreign key references real `auth.users`; a second unrelated database is incompatible. No RLS/grants are provisioned by V1–V7. Supabase Free supporting PostgreSQL connections is not proof that this account can provision the required roles/Auth access model.

### Connection and privilege procedure

1. Have the authorized database owner review [Phase 13 hosted verification A–D](PHASE-13-hosted-verification.md). Record current owners, memberships, default ACLs, exposed schemas and managed Auth policies before considering changes. Do not run a global `REVOKE` against Supabase-managed schemas/databases by copying local-fixture setup.
2. Prepare distinct custom principals: `pf_migrator` and `pf_runtime`, both non-superuser/non-bypass-RLS, without role/database creation, replication or membership/escalation paths. Owner provisions credentials separately via a secure method; no password SQL is supplied here. Runtime must never own the application schema or tables. A role name check is not proof of this.
3. Owner prepares `projectflow` owned by the migrator. Give migrator only necessary application DDL plus Auth schema usage/`REFERENCES(id)` for V1. Do not transfer ownership of managed `auth` objects. Validate the provider permits this model before proceeding.
4. After migrations, grant runtime application schema usage and DML on the reviewed application table set. The following is a **future owner-reviewed scope example**, not an executed provisioning script:

```sql
GRANT USAGE ON SCHEMA projectflow TO pf_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  projectflow.app_users, projectflow.organizations, projectflow.organization_memberships,
  projectflow.projects, projectflow.tasks, projectflow.organization_invitations,
  projectflow.task_comments, projectflow.task_activity, projectflow.comment_mentions,
  projectflow.notifications, projectflow.sprints, projectflow.sprint_history,
  projectflow.invitation_delivery_outbox, projectflow.invitation_outbox_nonces
TO pf_runtime;
```

Review inherited/`PUBLIC` rights and default ACLs separately. Do not grant all schemas/tables, runtime Flyway history access, `TRUNCATE`, grant options or migration-role membership. No application sequences require a blanket sequence grant in V1–V7. Future migrations need explicit ACL review. Protected application objects must deny browser `anon`/`authenticated` access; application schema must not be exposed for client API/RPC access. A shared-database `PUBLIC` privilege problem requires a provider-supported remedy, not a dangerous blanket revoke that could break Auth.

5. Runtime needs no Auth lookup grant merely to make **disabled invitation creation** work: creation fails closed before its Auth query. Before invitations are enabled, current code needs narrowly scoped reads of `id`, `email`, `email_confirmed_at` and appropriate **row visibility** under managed Auth RLS. A full-table SELECT, bypass-RLS, disabled RLS, JWT email substitution or service-role key is forbidden. `GRANT SELECT(column...)` alone may still return no rows. Obtain a supported model or design an explicit restricted lookup interface/application change; otherwise leave invitations unavailable. Independently verify profile provisioning's real Auth foreign key.
6. Run the new read-only SQL as the actual runtime login and the full hosted guide with separately authorized metadata access. Check no schema/database CREATE/TEMP, ownership/escalation, function or inherited grants; history inaccessible; runtime DML on V7; browser-role denial. The new short SQL is a convenience inventory, not a complete acceptance test.
7. Tenant isolation is application-enforced membership/role/author/recipient scoping, **not tenant-specific SQL RLS for the shared JDBC principal**. Test two real synthetic organizations and mixed-parent paths on the deployed API. Do not claim catalog metadata or local E2E proves hosted tenant behavior.

Use Supavisor **session mode** for IPv4 if Render cannot reach direct IPv6. Use provider-prescribed custom-role login naming and verify actual `current_user`; do not use `postgres` as a shortcut. Direct IPv4 can require a paid add-on and is outside this plan. Transaction pooling is not the default: prepared statements/session/Flyway locks need explicit compatibility proof. Render's two-connection Hikari pool is a proposed application budget; confirm current database/pooler limits and leave Auth/admin headroom. See [Supabase connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres).

Require JDBC hostname/certificate verification, not encryption alone. Guard accepts `sslmode=verify-full`; provision the provider CA as a Render secret file and reference its absolute path using `sslrootcert`. Do not put credentials in the JDBC URL. Allowed URL options are narrowly limited to TLS root/mode, connect/socket timeouts and application label. Certificate file trust/permissions and pooler TLS behavior remain hosted acceptance checks.

### Migration command procedure

Do this only in a later approved deployment, from a trusted operator machine/job, on an empty intended database or a previously validated installation with a recoverable backup. Install a Flyway CLI version compatible with the current Spring Boot-managed Flyway and PostgreSQL driver; no CLI is installed by this change. Determine/pin those versions from the resolved Maven dependency graph. Use a verified direct connection or validated session pooler; never concurrent migrators.

Set the `FLYWAY_*` variables privately: migrator credentials, application schema/default schema and schema creation disabled because ownership was explicitly provisioned. Do not print/export them into shared logs. From repository root:

```sh
flyway -locations=filesystem:backend/src/main/resources/db/migration info
flyway -locations=filesystem:backend/src/main/resources/db/migration validate
flyway -locations=filesystem:backend/src/main/resources/db/migration migrate
flyway -locations=filesystem:backend/src/main/resources/db/migration validate
```

Retain redacted V1–V7/checksum/result evidence. No baseline-on-migrate, `clean`, `repair`, SQL edits to applied migrations or Hibernate DDL. Runtime starts only after V7 with Hibernate validate and forced Flyway disabled. Never give the runtime owner credentials just to fix startup. The migration process is not the long-running application.

## Build and future deployment commands

Commands below describe later authorized actions; **none deployed anything in this session**.

```sh
# Repository root: pinned Java build; no secrets/build-time database required.
docker build --pull -t projectflow-api:reviewed backend
# Use an immutable digest/tag tied to the reviewed commit for any release.
# Root frontend/: equivalent to configured Vercel build with private host injection.
cd frontend
npm ci
node scripts/validate-hosting-env.mjs
npm run build
```

Do not run a local production container against developer/hosted databases as a packaging check. Future constrained-memory startup tests require their own disposable Auth/PostgreSQL infrastructure and generated credentials, never the existing developer or BossOwner containers.

Later, select Render's Docker web-service deployment with the checked-in entrypoint (no custom start command) and **HTTP health path `/actuator/health`**; configure sufficient startup grace. Backend's only public actuator endpoint is health without details. Vercel uses its Next framework runtime and existing headers; no static output directory, SPA rewrites or new cookie domain is required. Select Node 24 in settings rather than changing the app dependency graph. Vercel's locked Next cache/streaming features and actual response headers remain deployment tests, not facts established by a JSON manifest.

## Memory and cold-start acceptance

**Render 512 MB feasibility: UNVERIFIED, not PASS or proven impossible.** Java 25 Linux runtime is pinned, but its image has not been built/launched here. Proposed caps: 192 MB heap, 128 MB metaspace, 32 MB code cache, 24 MB direct memory, 512 KB thread stacks, Serial GC, one active processor and 16 Tomcat threads. Native libraries, JVM overhead, stacks and page cache still consume cgroup memory; those caps do not sum to a memory guarantee. No native compilation, lazy-security initialization or authentication downgrade is introduced.

Before public release, run a separate disposable **512 MB Linux cgroup** test using the exact image, restricted database credentials and real ES256 Auth: startup, login, representative dashboard/projects/tasks/sprints/authorization negatives and bounded concurrent requests. Record peak cgroup memory/RSS, startup duration, thread count, restart/OOM events and health. Proposed gate: zero OOM/restarts, no stack/metaspace failures, at least 15% headroom under expected low portfolio load, warm requests within existing proxy limits and startup within host grace. Tune only after measured evidence. Failure means NO-GO for Render Free; do not hide OOM with restart loops.

A minute-scale wake-up **cannot fit the current 10–12 second Next upstream bounds**. Preserve those timeouts: first requests may show existing retry/error states. The visitor must be able to wait and explicitly retry safely; warm responses must then succeed. Do not automatically replay writes, invent persisted success, increase all timeouts or run artificial keep-alive pings. Hosted acceptance must verify the actual cold-start error/retry UX and that no duplicate mutation occurs. If first-visit seamless operation is a release requirement, this architecture is NO-GO even if memory fits. Vercel's function duration limit alone cannot fix the application's shorter timeout.

## Auth, HTTPS and invitation gates

- Configure real Supabase ES256 signing keys, exact HTTPS issuer/JWKS and expected audience. Backend rejects anonymous/invalid claims; frontend verifies Auth user before session forwarding. Keep Auth private signing keys provider-managed.
- Configure canonical site and exact `/auth/callback` redirects in Auth. Avoid wildcard previews using live data. Verify confirmation/login/logout, refresh/expiry, callback external host/scheme and protected deep links through Vercel. Do not disable confirmation to evade SMTP requirements.
- Inspect actual HTTPS redirects/certificates, production Secure/HttpOnly/Lax cookies, no-store on personalized/auth responses, CSP/frame/nosniff/referrer/permissions headers and ingress HSTS. No cross-site cookie sharing with Render is needed; Java authenticates Bearer headers, not browser cookies.
- Default Supabase SMTP is team-recipient-only, two messages/hour and has no delivery SLA. Real public self-sign-up requires a compatible custom SMTP sender/domain and verified quotas, or the portfolio must explicitly remain owner-invited/approved-account-only with no public onboarding claim. Do not expose shared demo passwords. [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp).
- The organization email receiver is absent; the backend's shared-secret HTTPS JSON contract is not an email provider API. Free Render cannot run a dependable sleeping outbox worker and blocks SMTP ports. This container therefore **forces organization invitation delivery and worker off**. Existing UI may offer an invite action that returns its controlled unavailable error; do not advertise functioning invitations.
- Do not grant broad Auth access or add an unprivileged/public dispatch endpoint to make email work. A later invitation-enabled profile needs a reviewed authenticated receiver, durable job idempotency, HTTPS mail integration, narrow Auth row visibility, AES key/profile rotation/recovery and alerts. Preserve V7's leases, transaction boundaries, nonce ledger and terminal erasure. No outbox implementation changed here.

## Backup, recovery and rollback

Free is suitable only for data that the owner can afford to lose. Supabase Free does not supply the paid recoverability assumed in Phase 15A; schedule encrypted independent exports and restore drills using an authorized operator workflow, including Auth/application dependencies, roles and separately protected configuration. Do not upload backups to public Git or expose credentials on command lines. Check actual free disk/egress and account inactivity regularly without automated keep-alive abuse. [Supabase backups](https://supabase.com/docs/guides/platform/backups).

No hosted backup/restore was performed. Agree a realistic RPO/RTO before allowing valuable data; a manual backup without a restore test is not proof. Application schema-only exports do not reconstruct Auth users or all role settings. Provider-managed Auth recovery must follow provider guidance; private keys/passwords and Storage objects are not assumed included. A paused/deleted project or free-service filesystem loss can break the demo; keep no durable data in Render.

For rollback, stop new activity, preserve database evidence, restore a schema-compatible immutable backend/frontend release and matching public build configuration. Keep V7 and do not drop tables or repair history. Do not roll back to an older app that can synchronously send invitations or migrate as runtime. If a database restore is required, use a separate target first, revalidate roles/Auth/FKs, leave invitations/worker off and reconcile resurrected invitations/previous deliveries. Any future encryption-enabled restore needs a fresh active key after nonce-ledger rewind, with retained old decryption keys. No rollback procedure has been executed here.

## Exact future deployment order / GO–NO-GO

1. Confirm non-commercial/personal eligibility, repository integration permissions, all-Free selections, quota/billing controls and acceptable cold-start/data-loss constraints. **Pending.**
2. Approve a separate deployment task; provision only intended free resources and provider subdomains, with automatic deployments controlled. **Not authorized/executed here.**
3. Resolve hosted custom-role provisioning, application browser denial and supported Auth/FK requirements. Collect hosted guide evidence. **Pending; do not bypass.**
4. Establish independent backup/recovery and run reviewed V1–V7 with the separate migration tool/principal; grant only reviewed runtime ACLs. **Pending.**
5. Build exact container and run isolated Linux 512 MB acceptance before choosing Render Free definitively. **Pending.**
6. Configure Render runtime secrets/provider CA/health path; start without invitations or migrations. Verify actual restricted role, health, JWT and public HTTPS behavior. **Pending.**
7. Configure Vercel's four public variables and Node 24; configure Auth callback/site allowlist and approved-account or supported SMTP onboarding policy. Build/deploy only after separate authorization. **Pending.**
8. Verify public HTTPS/headers/cookies, two-tenant isolation, real Auth lifecycle, public-backend anonymous denial, warm/cold-start retry UX, logs and quota monitoring. **Pending.**
9. GO only when steps 1–8 have recorded evidence and invitation unavailability/data limitations are acceptable and disclosed. Otherwise **NO-GO**. No paid fallback or invitation enabling is implicit.

Phase 14D's hosted R1/R3 gates remain pending; R2 remains blocked for invitation-enabled releases. A deliberately invitation-disabled portfolio does not close R2 or certify production readiness. P2 gaps include strict CSP, actual expiry/revocation coverage, expanded combined/Linux QA and operational maturity; see the earlier reports. No full QA suites were rerun or assertions weakened.

## Focused verification evidence

- Official Java 25 image index digests were retrieved from Docker Hub over authenticated registry transport (public pull token never printed). Docker daemon availability was inspected read-only; no existing containers were touched. Both pinned images are absent locally. A full image build/memory run was **not performed**, avoiding new base-image/dependency downloads; Docker packaging/Render memory remain unverified.
- `javac -d <private-temp> backend/deploy/DeploymentGuard.java backend/deploy/DeploymentGuardTest.java` and `java -cp <private-temp> DeploymentGuardTest`: PASS, valid case plus 16 rejection cases; temporary classes removed.
- `node --test frontend/scripts/validate-hosting-env.test.mjs`: **4/4 PASS**, including CLI failure/no-value leakage.
- `node --check frontend/scripts/validate-hosting-env.mjs`, `sh -n backend/deploy/entrypoint.sh`, and from `frontend/`, `npx --no-install eslint scripts/validate-hosting-env.mjs scripts/validate-hosting-env.test.mjs`: PASS.
- JSON/profile/Dockerfile policy, documentation links, new-file secret-pattern checks and `git diff --check`: PASS across all 14 changed/new files; exact grant scope matches the 14 V1–V7 application tables. Secret checks were focused patterns plus manual review, not a broad/full-history scanner run. Backend CLI failure also passed a no-value-leakage check. No TypeScript source changed, so no route generation/typecheck or production build is needed for this preparation-only change.

**Safe to review/commit as preparation only, subject to the final focused checks; not safe to deploy until the pending GO gates pass.** Nothing was staged, committed, pushed, merged or deployed.
