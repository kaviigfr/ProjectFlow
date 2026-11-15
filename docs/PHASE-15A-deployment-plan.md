# Phase 15A — deployment readiness plan

Audited 2026-11-15 (Asia/Colombo), baseline `c8437c1`. **Production readiness: blocked pending the evidence and prerequisites below.** This was a read-only repository/public-documentation investigation; only this report was created. No hosted connection, deployment, migration, credential inspection/change, test suite or GitHub workflow execution occurred.

## Evidence and architecture

Local implementation/CI evidence is preserved in [Phase 13](PHASE-13-final-verification.md), the [hosted verification guide](PHASE-13-hosted-verification.md), [Phase 14B/14C](PHASE-14B-qa-guide.md) and [Phase 14D](PHASE-14D-release-readiness.md). Existing Linux pinned-Chromium smoke evidence is not hosted application evidence. Phase 14D has passing evidence for all five expanded cases across separate runs, not a successful final combined run or expanded Linux run. No successful tests were repeated here.

Sources reviewed include backend `application.properties`, `SecurityConfig`, Team/Project/Task/Sprint/Collaboration services, invitation configuration/cipher/outbox/worker/transport, Flyway V1–V7, frontend Auth clients/proxy/callback/API handlers/security headers, package manifests and `.github/workflows/security-ci.yml`. Current stack is Java 25/Spring Boot 4.1.2 and Next.js 16.4.6/React 19.3.1; CI uses Node 24. No production Dockerfile, hosting manifest or dedicated migration runner is committed.

**Recommended small-production architecture:** paid Render Node SSR frontend and paid private Java container service in the same region/workspace; Supabase Pro for PostgreSQL **and Auth in the same project**; a separately implemented compatible invitation receiver using a transactional email provider. Run the outbox worker inside the always-on Java service. Start with one application replica and modest database pools; test capacity before adding replicas.

```text
Browser --HTTPS--> Next.js --private network/Bearer token--> Spring Boot
                     |                                      |
                     +--HTTPS--> Supabase Auth               +--verified TLS--> Supabase PostgreSQL
                                    |                                          |
                                    +----------- same database/auth.users -----+
Spring outbox --HTTPS/shared webhook authentication--> receiver --> email provider
Supabase Auth --------------------------------------------------> custom SMTP
```

V1 references the real `auth.users` table, and invitation logic reads Auth user confirmation data. A separate Render/Neon database plus hosted Supabase Auth is **not compatible without an explicit architecture change**. Do not fabricate a shadow Auth table. PostgreSQL application data must remain outside browser-accessible APIs.

Next requires a running Node server: Server Actions, Route Handlers, SSR, cookies and its proxy rule out static export/GitHub Pages. Render requires a Java container rather than a native Java runtime. Pin Java/Node and locked dependencies; use a release JAR, not devtools/dev mode. The existing CI JAR is short-lived and commit-provenanced; a future release pipeline must retain an approved immutable artifact/image. Hosting packaging is future work, not supplied by this audit.

Only Next is public. Its server proxies call the private backend; no browser needs direct backend access. Render private networking provides reachability isolation, **not evidence here of end-to-end TLS**. If internal transport encryption is required, provision and verify it explicitly. Keep platform metadata endpoints and unrelated private services unreachable where platform controls allow. Region selection must account for database latency, residency and provider availability.

## Cost and free-tier limits

Published USD prices checked against official sources on the audit date; taxes, usage, regional differences and later pricing changes are excluded. Resource sizing and totals are planning estimates, not measured capacity or a quotation. Confirm checkout before purchase.

| Component | Published price / budget | Qualification |
| --- | --- | --- |
| Render frontend | $7/month, 512 MB compute | Initial sizing assumption; increase if production Node memory requires it |
| Render Java backend/worker | $25/month, 2 GB compute | Initial sizing assumption; no separate worker service required |
| Render workspace | Hobby $0; Pro $25/month plus compute | Check eligibility/team/governance needs; paid compute is separate |
| Supabase Pro | From $25/month, first project included | Additional projects/compute/usage can increase cost |
| Transactional email | Resend Free $0: 3,000/month, 100/day; Pro $20/month | Shared Auth/invitation traffic consumes provider limits; sender domain required |
| Receiver | Estimate $0–7/month incremental | Depends on reviewed on-demand function/service and durable idempotency storage; no implementation or guaranteed free capacity exists yet |
| Domain / independent backups | Estimates $10–25/year / $1–5/month | Provider/retention dependent; not verified vendor quotes |

Compute prices: [Render official compute example](https://render.com/articles/set-up-self-hosted-github-actions-runners-on-render); workspace plans: [Render pricing](https://render.com/pricing). Database/Auth: [Supabase pricing](https://supabase.com/pricing). Email: [Resend pricing](https://resend.com/pricing).

Recommended fixed base is **$57/month** on an eligible $0 workspace, before receiver/email/domain/backup/usage extras. A rough small-pilot budget is $60–70/month if free email and low receiver costs suffice. Render Pro workspace adds $25; paid email adds $20: that combination has a $102 fixed base before extras. Both 512 MB app services would reduce the base to $39, but JVM/Node viability is unverified and this is not a production sizing recommendation.

An optional Vercel frontend costs $0 on Hobby **only for personal, non-commercial use**, or Pro starts at $20/month plus usage. With the proposed $25 backend and $25 database, these alternatives start at $50/$70; the backend would need appropriately secured public HTTPS because Vercel cannot use Render's private network. See [Vercel pricing](https://vercel.com/pricing). A self-managed VM might cost an estimated $8–15/month plus Supabase, but introduces OS patching, TLS, firewall, backup and single-host recovery work; it is not the default recommendation.

**A $0 demo is not a reliable production plan.** Render free services sleep after 15 minutes idle and can take about a minute to wake, incompatible with bounded application proxy calls and continuous outbox processing. Free Render PostgreSQL expires after 30 days and is not the proposed database. Supabase Free can pause after a week of inactivity and requires independent backup planning. Do not use keep-alive tricks to evade provider limits. See [Render free-service limits](https://render.com/docs/free) and [Supabase pricing](https://supabase.com/pricing).

## Environment inventory — names only

No values, sample connection strings or actual deployment hostnames are recorded. Inventory distinguishes existing application inputs from future deployment controls. Secret-manager injection is required; do not bake secrets into images, build logs, public variables or Git. Separate staging/production projects and credentials. Public Next inputs can be compiled into assets: build for the intended environment and keep build/runtime configuration consistent.

| Existing frontend input | Purpose / exposure |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Backend proxy destination; configuration is public, never embed credentials |
| `NEXT_PUBLIC_SITE_URL` | Canonical browser origin and Auth redirect construction |
| `NEXT_PUBLIC_SUPABASE_URL` | Intended Auth project's public endpoint |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public client key; not a service-role/admin secret |
| `NODE_ENV` | Production cookie/header/runtime behavior |

| Existing backend input | Purpose / handling |
| --- | --- |
| `DB_URL` | Runtime JDBC destination/TLS options; treat connection configuration as sensitive |
| `DB_USERNAME`, `DB_PASSWORD` | Restricted runtime principal only |
| `SUPABASE_JWT_ISSUER`, `SUPABASE_JWKS_URI` | Matching project's trusted issuer/public signing keys |
| `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_ALGORITHM` | Expected audience and ES256 algorithm policy |
| `INVITATION_DELIVERY_MODE` | Delivery feature selection; keep unavailable until its gates close |
| `INVITATION_SITE_URL` | Canonical invitation origin |
| `INVITATION_WEBHOOK_URL`, `INVITATION_WEBHOOK_SECRET` | HTTPS receiver and dedicated shared authentication secret |
| `INVITATION_DELIVERY_PROFILE_ID` | Current immutable delivery profile identifier |
| `INVITATION_DELIVERY_PREVIOUS_PROFILES_JSON` | Historical profile metadata/secret references needed by queued jobs |
| `INVITATION_OUTBOX_KEYS_JSON` | Secret encryption-key ring |
| `INVITATION_OUTBOX_ACTIVE_KEY_ID` | Current encryption key fingerprint |
| `INVITATION_OUTBOX_WORKER_ENABLED` | Explicit worker activation control |
| `INVITATION_OUTBOX_POLL_MS`, `INVITATION_OUTBOX_CONCURRENCY` | Bound polling and parallel HTTP work |

Historical profiles may reference additional secret environment names matching `INVITATION_WEBHOOK_SECRET[A-Z0-9_]*`; inventory each concrete name when provisioning profiles. These are independently retained secrets, not arbitrary environment-variable access.

| Proposed deployment/framework controls | Purpose; not additional custom source placeholders |
| --- | --- |
| `PORT`, `SERVER_PORT`, `SERVER_ADDRESS` | Host-assigned listener and Java binding; Next start must honor host port; Java's current fixed port does not automatically consume the host's port variable |
| `SPRING_FLYWAY_ENABLED` | Disable Flyway in normal runtime after separate migration provisioning |
| `SPRING_PROFILES_ACTIVE` | Explicit production profile; never activate development invitation links |
| `JAVA_TOOL_OPTIONS` | Reviewed memory/container options; never include secrets |
| `SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE`, `SPRING_DATASOURCE_HIKARI_MINIMUM_IDLE`, `SPRING_DATASOURCE_HIKARI_CONNECTION_TIMEOUT` | Connection budget and bounded connection acquisition |
| `SERVER_SHUTDOWN`, `SPRING_LIFECYCLE_TIMEOUT_PER_SHUTDOWN_PHASE` | Graceful platform termination budget |
| `SERVER_FORWARD_HEADERS_STRATEGY` | Only if required after trusted-proxy review; do not trust arbitrary client forwarding headers |
| `NEXT_TELEMETRY_DISABLED` | Optional build/runtime telemetry policy |

A **future isolated Flyway CLI job** can use `FLYWAY_URL`, `FLYWAY_USER`, `FLYWAY_PASSWORD`, `FLYWAY_SCHEMAS`, `FLYWAY_DEFAULT_SCHEMA`, `FLYWAY_CREATE_SCHEMAS`. These are tool inputs, **not current application configuration**. Pin a compatible Flyway/PostgreSQL driver and mount exactly the reviewed migrations. Never inject migration credentials into the long-lived application. Alternatively, design a dedicated migration launcher; do not run the whole application indefinitely as a migrator.

Supabase Auth's SMTP, redirect URLs, signing keys and rate limits are provider settings, not missing backend environment variables. Receiver/email-provider credentials require a separate reviewed component contract; this repository does not currently define their environment names. Do not invent an application email API-key variable or place a service-role key in Next. No Auth private signing key belongs in either application.

## Hosted database permission verification — pending

Use the existing [Phase 13 hosted guide, sections A–D](PHASE-13-hosted-verification.md) as the exact read-only query runbook. A human must connect using **actual runtime credentials**, then independently inspect migration/catalog metadata with an authorized principal. An administrator's `SET ROLE` or local fixture is not proof of hosted login behavior. Record booleans/counts and role labels in a private evidence record, never credentials or row contents. Do not change grants/policies while performing verification.

Acceptance requirements:

1. Runtime is a non-owner DML principal, with no superuser, role/database creation, replication, bypass-RLS or escalation path. Check inherited memberships, role ownership/administration, `PUBLIC` privileges and grant options, not just direct grants.
2. Runtime has only required application table DML, including both V7 outbox tables. It cannot create/alter/drop tables, create schemas/functions or temporary objects under the agreed restricted model, assume a migrator/owner role, or modify Flyway history. Inspect all schema privileges, table ownership, database permissions, callable security-definer functions and default ACLs. Do not attempt destructive DDL as a permission probe.
3. Separate migration principal owns/manages the application schema and migration history; narrow Auth schema usage/reference rights permit V1's foreign key. It must not own or alter Supabase's managed Auth schema or require a superuser runtime. Defaults must grant future application tables correctly without leaking history access.
4. Browser roles cannot read/write protected application tables or invoke privileged functions through Supabase Data API/RPC, including inherited/public access. Keep the application schema outside exposed API schemas where supported; catalog denial remains necessary. A public endpoint returning an error alone does not prove every table/function is protected.
5. Runtime Auth lookup has only required column access to `id`, `email`, `email_confirmed_at`, no Auth writes or access to sensitive Auth fields. Verify **row visibility** for an independently confirmed synthetic Auth canary, not just column grants. Auth RLS can yield no rows despite a grant.
6. Validate actual restricted-role worker claims/acknowledgments/cancellation and tenant isolation in approved staging. Metadata proves privileges, not business behavior. Use two unrelated organizations and mixed resource paths; assert no cross-tenant reads or mutations.

The current JDBC runtime does not install per-request PostgREST JWT claims. Do not assume `auth.uid()` policies express its users. The application deliberately enforces tenant membership/roles in services; its shared DML principal is **not tenant-specific database RLS**. A SQL injection or compromised runtime could therefore cross tenant boundaries. Preserve parameterization, narrow privileges and server-side authorization; database tenant RLS would be a separately designed change.

Supabase-managed Auth access must have a provider-supported least-privilege grant **and row-visibility** model. If that cannot be provisioned safely, invitations remain blocked. A limited lookup interface would require an explicit application change because current Java directly queries `auth.users`; do not silently substitute JWT email claims, service-role clients, disabled RLS or runtime bypass-RLS.

For persistent Java connections, prefer direct PostgreSQL if networking supports it; otherwise evaluate Supavisor **session** pooling with the actual custom role. Do not assume transaction pooling supports JDBC prepared statements, session settings or Flyway advisory locking. Use direct or explicitly validated session connections for migrations, certificate/hostname verification with the provider CA, and a pool budget across replicas that leaves Auth/platform headroom. Verify effective principal through the chosen endpoint. [Supabase connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres). TLS reported by the database/pooler does not alone prove client certificate verification or every network hop.

## Auth, invitation and HTTPS readiness

**Auth:** configure one intended Supabase project's ES256 signing configuration, issuer, public JWKS and expected audience consistently. Backend verifies signature, issuer, audience, expiration and UUID subject; never accept a publishable/service-role key as a user JWT. Test real login, confirmation callback, logout, expiry/refresh failure and protected routes in staging. Exercise old/new signing keys across provider/decoder caches before retiring keys; signing-key rotation is independent of invitation encryption. [Supabase signing-key guidance](https://supabase.com/docs/guides/auth/signing-keys).

Configure exact HTTPS site/callback allowlists, avoid broad production wildcards, and separate preview/staging Auth projects. Confirm callback redirects use the external origin/scheme through the chosen ingress. Next verifies the Auth user before using the session token; cookies are HttpOnly/Lax and Secure in production mode. Inspect actual login/refresh/logout responses and caches, not only source defaults. Lost-cookie E2E coverage does not establish real expiry or server-side revocation behavior.

**Email:** Supabase's default SMTP is restricted to project-team recipients, limited to two messages/hour and has no delivery SLA. Configure custom SMTP, verified sender/domain DNS and provider limits for real users. This covers Auth confirmations/reset independently of organization invitation delivery. [Supabase SMTP guidance](https://supabase.com/docs/guides/auth/auth-smtp).

**Invitation receiver is missing.** Existing transport sends JSON fields `to`, `subject`, `invitationUrl`, authenticates with its dedicated shared Bearer secret, and supplies a stable job-based `Idempotency-Key`. It requires HTTPS, rejects redirects, bounds connection/request/overall attempt time, retries transient errors and does not consume response bodies. An email provider's generic API is not this receiver contract. A default JWT-protected Edge Function will not necessarily accept that shared Bearer secret either: implement explicit compatible authentication, destination validation, durable deduplication and email-provider integration in a separately approved task.

Outbox delivery is **at least once**: a crash after HTTP success can resend. Receiver persistence must survive restarts and handle concurrent duplicates and crashes around provider calls; combine durable job records with provider-supported idempotency and reconcile uncertain outcomes. Document the provider's deduplication window; do not claim exactly-once email. Never log the invitation URL/token, request body or authentication headers. Auth SMTP alone does not implement this receiver.

AES-256-GCM uses random 96-bit nonces and a database uniqueness ledger, authenticated metadata and encryption before persistence. Configure independently generated 32-byte keys from a cryptographic generator through a secret manager; key IDs must match SHA-256 fingerprints of raw key bytes, not friendly labels. The configured ring supports up to eight keys. Retain old keys and historical delivery profiles/secrets while queued jobs and retained backups need them; switch new encryption to a fresh active key, drain/reconcile, then retire under a documented retention policy. Do not print generated key material as an operational demonstration.

Worker transactions are short; leased/fenced claims permit multiple instances and HTTP runs outside invitation transaction locks. Current policy bounds attempts at eight, uses 90-second leases and a delivery deadline no later than 24 hours or invitation expiry; invitations expire after seven days. Terminal states erase recoverable database token ciphertext; terminal jobs age out after 30 days. The nonce ledger is a separate key-lifetime safety record: do not purge it as ordinary job retention. JVM string copies, emails, receiver records and backups require their own minimization/retention; database erasure is not universal erasure.

Keep delivery and workers disabled until credentials, Auth visibility, receiver and observability are ready. Missing keys/profiles must alert and fail closed, never fall back to plaintext/development links. Verify delivery, duplicate retry, acceptance by the intended confirmed user, expiry, cancellation/deletion and terminal erasure using synthetic staging accounts. Successful creation means queued, not delivered. Failed delivery must have an operational response; never blindly requeue terminal jobs.

**HTTPS:** terminate public TLS, redirect HTTP, verify certificate renewal and add/verify HSTS at ingress after confirming all affected hosts support HTTPS. Existing application headers include CSP, frame protection, nosniff, no-referrer and permissions policy, but not HSTS. CSP intentionally allows inline script/style; do not claim a strict nonce/hash policy. Check actual HTML, static assets, API errors, redirects and auth callbacks after hosting/CDN processing. Never cache authenticated HTML/API/callback responses publicly.

Backend CORS is currently localhost-only, without credentialed browser access. Preserve the intended same-origin browser-to-Next/server-to-backend flow rather than broadening it. CORS is not authorization. Test cross-origin write rejection and forwarded-host handling; a future direct-browser backend architecture needs an explicit origin policy change. Invitation fragments/context cookies and auth redirects must not enter analytics, access logs, screenshots or referrers. Hosted headers and production Auth remain entirely pending.

## Ordered deployment and acceptance sequence

These are **future authorized actions**, not actions performed by this audit.

1. Approve budget, platform/region, service ownership, domain, data retention/residency, notification email sender and whether invitations are in the initial release. No invitations until their separate gate closes.
2. Create separate staging resources through an approved provisioning task. Complete the provider-supported role/Auth lookup design first; stop if least privilege cannot be achieved. Record read-only hosted metadata evidence using the existing guide.
3. Add reviewed production packaging/infrastructure and migration-job configuration in a later implementation task. Pin Java 25/Node 24, bind appropriate platform interfaces/ports, use immutable current-commit artifacts, health checks, resource/time limits and secret injection. Do not give Next database/migrator credentials. Check Next's locked runtime features and memory on the target host.
4. Provision verified TLS database connectivity, narrow runtime/migration roles, public-role denial and connection budgets. Disable runtime Flyway: its current default uses runtime credentials. Validate Hibernate schema checks without allowing DDL.
5. Establish provider backups plus encrypted independent backups and separately protected secrets/role recovery records. Rehearse restoration into a separate disposable/staging database before accepting real data. Capture a pre-migration backup and verify it is usable.
6. On staging, execute exactly V1–V7 in order once with the dedicated migration job. Existing installations must validate Flyway checksums/history before applying only pending migrations. Do not baseline over an unknown schema, edit applied SQL, use Hibernate DDL or run concurrent migration jobs. V1 requires the real Auth schema; V7 must exist before the outbox application starts.
7. Start backend with runtime-only credentials and worker disabled, then frontend with intended public build/runtime configuration. Check internal health, external canonical HTTPS, callback host/scheme, real ES256 identity and anonymous rejection. Health details must remain private; a green process is not dependency/readiness proof.
8. Perform hosted/staging permission, two-tenant authorization, session lifecycle, cookie/cache/CSP/HSTS and error-path acceptance. Retain redacted command/time/commit evidence. Existing local CI does not substitute for these checks.
9. Implement and verify the receiver/custom SMTP, key/profile retention and monitoring. Send only synthetic test invitations; test retry/idempotency and acceptance/cancellation/expiry. Enable the worker deliberately after evidence is accepted.
10. Exercise graceful shutdown and restart with leased work, database/email failure alerts and rollback/restore. Confirm only run-owned staging resources are affected. Check outbox nonce/job retention and provider delivery logs without tokens/PII.
11. Review all P1 acceptance evidence and security limitations. Run the existing approved release CI for the immutable candidate through normal publication processes; expanded Linux QA remains optional/manual pending its own evidence. Do not weaken existing security gates or infer remote success from this report.
12. Promote the reviewed artifact/configuration through an approved production release, using a separate production pre-migration backup and controlled migration. Start worker disabled until production configuration/readiness is verified; then enable deliberately, monitor closely and retain rollback capacity.

## Operations, rollback and recovery

Define owners and alerts before production: HTTP error/latency/health, JVM memory/restarts, database connection/disk/backup status, Auth/SMTP failures, outbox queue age, missing key/profile, exhausted/dead jobs and receiver delivery failures. Begin with a proposed five-minute oldest-ready-job alert, tune against an agreed delivery SLO. Do not put user IDs/emails/tokens into metric labels. Access/error logs must redact authorization, cookies, connection configuration and invitation/auth payloads; define access controls and retention with the host/email provider.

The application has Micrometer outbox instrumentation but exposes only actuator health over HTTP; no Prometheus exporter/production telemetry destination is shipped. Basic monitoring is a release prerequisite, not something a health URL proves. Choose an approved exporter/collector or private scheduled read-only aggregate checks and safe structured alerts. Do not expose actuator environment/configuration endpoints to solve observability.

Supabase Pro provides daily backups with seven-day retention; Free requires a manual/offsite export plan. Managed backups do not replace independent recovery verification: custom-role passwords are not included, Storage object contents are separate, and deletion can remove provider backups. See [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups). Protect role grants/configuration and encryption/profile secrets separately; test Auth and application data recovery together. Storage is not currently an application dependency, but do not assume future uploads are covered.

Proposed initial targets are RPO ≤24 hours and RTO ≤4 hours, **not verified guarantees**. If daily-loss exposure is unacceptable, budget PITR/additional backup frequency and test it. Retain encrypted backups off-provider with controlled access, expiry and restore drills; choose retention after agreeing data obligations and encryption-key retention.

Rollback first disables invitation processing and stops new writes if necessary, then restores the last compatible frontend/backend artifact and configuration. Keep V7 and its data: do not drop tables, rewrite migration history or run Flyway repair as an application rollback. A pre-outbox application may have incompatible delivery semantics; only roll back to a reviewed schema-compatible release. Test forward recovery rather than inventing destructive down migrations.

Restoring a database can resurrect accepted/revoked invitations, old ciphertext and already delivered jobs. Keep workers disabled, reconcile invitation validity and receiver deduplication records, and inspect deadlines before resuming. Because restoring rewinds the nonce ledger, use a **fresh active encryption key** for new writes after restore, retaining old keys only for required decryption. Never reuse an old encryption nonce domain after losing its ledger. Recover secret-manager versions and least-privilege roles explicitly, revalidate Auth/redirects and confirm a tested recovery owner before reopening traffic.

## Blockers and final acceptance checklist

P0 means critical confirmed exposure; P1 blocks the affected production release; P2 is follow-up/hardening. Pending evidence is not a claim of an observed hosted vulnerability. **No P0 was identified by this limited read-only review; this is not a penetration-test certification.**

| Priority / link | Current status | Acceptance evidence |
| --- | --- | --- |
| P1 / Phase 14D R1 | Hosted database roles, browser denial and tenant enforcement unverified | Actual runtime/migrator metadata, no escalation/DDL, narrow Auth visibility and two-tenant staging negatives |
| P1 / Phase 14D R2, invitation-enabled release | Receiver absent; real Auth lookup/delivery/acceptance unverified | Supported lookup with RLS retained, custom SMTP, authenticated durable-idempotent receiver, keys/profiles, end-to-end delivery/acceptance/expiry/cancellation/erasure evidence; otherwise invitations remain unavailable |
| P1 / Phase 14D R3 | Production HTTPS/Auth/headers unverified | Real deployment's issuer/JWKS/audience, callback/login/session/cookie/cache checks, TLS/HSTS/CSP and private backend exposure |
| P1 / deployment implementation | No production packaging, migration runner or approved hosted configuration | Reviewed Java/Node hosting, immutable artifacts, separate migration secret/job, runtime Flyway disabled, V1–V7 history valid, health/resource controls |
| P1 / operational minimum (concretizes R7) | Backup/restore, key recovery, alerts and rollback unverified | Successful separate restore drill, usable backup, independently recoverable keys/roles, monitored health/outbox, documented owner and compatible rollback |
| P2 / R4 | True expiry/refresh/revocation coverage incomplete | Auth-supported deterministic lifecycle evidence; no forged-token shortcut |
| P2 / R5 | Inline CSP tradeoff retained | Document acceptance or separately design/test nonce/hash integration |
| P2 / R6 | Combined expanded suite/Linux expanded evidence pending | One combined isolated run and optional manual Linux validation when authorized; smoke success alone is insufficient |
| P2 | Load/rate limits, upstream outages and sizing not established | Measured JVM/Node/database budgets, abuse limits and bounded failure recovery under realistic load |
| P2 / remaining R7 | Ongoing operations maturity | Scheduled rotation/restore drills, retention verification, SLO tuning and audited incident response |

Immediate next steps: **approve the hosting budget and staging scope; resolve supported hosted Auth lookup/role separation; implement deployment packaging, migration job and receiver in separately authorized work; then collect staging acceptance evidence before scheduling production.** Existing local/CI implementation milestones remain complete to their documented limits. No hosted production requirement was marked passed here.

## Audit validation

Only documentation validation is appropriate for this change: environment-name coverage against source, local Markdown link/fence checks, `git diff --check` and Git status. No application tests, builds, vulnerability scans, browser downloads or CI runs are required or were executed for this document.
