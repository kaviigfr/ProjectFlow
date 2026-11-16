# Phase 15G — hosted Supabase security verification

2026-11-16 (Asia/Colombo), repository baseline `2938bb4`. **Hosted verdict: UNVERIFIED; deployment readiness is not established.** No separate hosted read-only authorization or designated connection profiles were supplied. No Supabase/hosted connection, credential discovery, environment-value inspection, SQL execution, app startup, Docker action, provisioning, CI trigger, commit or push occurred. Only repository inspection and focused document/source checks were performed.

## Evidence boundaries and security matrix

PASS means the evidence in the stated scope supports the claim; FAIL identifies a confirmed mismatch in that scope; UNVERIFIED means evidence/access is absent; NOT APPLICABLE is scope-specific, never an implicit hosted pass.

| ID / requirement | Local repository evidence | Native CI evidence | Actual hosted evidence |
| --- | --- | --- | --- |
| G1 PostgreSQL version/database identity | PASS — PostgreSQL 17 is the intended fixture/platform target; no configured hosted identity was inspected | PASS — supplied disposable PostgreSQL 17 results | UNVERIFIED — actual major version, intended database/project and effective login |
| G2 Restricted runtime permissions | PASS — free launcher/guard and fixture model support restricted DML, Hibernate validation and runtime Flyway-off | PASS — restricted fixture role checks supplied | UNVERIFIED — effective grants, ownership, memberships, escalation, PUBLIC/default ACLs |
| G3 Migrator ownership/credentials | PASS — separate migration process is documented; no runtime migration credentials in templates | PASS — V1–V7 applied with a separate fixture migrator | UNVERIFIED — real migration/schema/history owner and secret custody |
| G4 Browser schema/API/RPC exposure | PASS — architecture routes business requests through authorized backend services, not browser database access | UNVERIFIED — native probe is not a complete browser-role/Data API audit | UNVERIFIED — exposed schemas and effective anon/authenticated/PUBLIC privileges |
| G5 RLS model | PASS — V1–V7 contain no tenant-specific application RLS; tenancy is service-enforced, not guaranteed by shared JDBC DML | PASS — synthetic Auth-table fixture retains RLS, narrowly scoped evidence | UNVERIFIED — managed Auth/app policies and effective row visibility |
| G6 Tenant/membership enforcement | PASS — services require membership/roles and organization-scoped resource access; composite FKs support parent/member consistency | PASS — supplied organization persistence; not a complete two-tenant negative suite | UNVERIFIED — deployed cross-organization read/write boundaries |
| G7 JWT checks | PASS — signature/JWKS, issuer, audience, expiration and UUID subject validation; container fixes ES256/expected audience | PASS — supplied ES256 positive/negative fixture results | UNVERIFIED — real issuer/JWKS/audience, signing configuration and sessions |
| G8 Service-role isolation | PASS — templates expose only a publishable client key; backend business flow has no service-role API-key requirement | NOT APPLICABLE — probe does not require a service-role credential | UNVERIFIED — deployed secret inventory, previews, bundle/log exposure |
| G9 Disabled invitation admission | **FAIL — local control-flow mismatch described below**; runtime behavior not newly executed | UNVERIFIED — native probe did not call invite creation | UNVERIFIED — real disabled endpoint behavior and Auth permissions |
| G10 Invitations/email | PASS — encrypted outbox, local-development link gating and disabled production defaults exist | NOT APPLICABLE — native workload explicitly disables delivery | UNVERIFIED — receiver, supported Auth lookup, SMTP/onboarding, key recovery; conditional if feature remains disabled |
| G11 TLS/pooler | PASS — guard requires certificate/hostname verification and explicit CA path | PASS — disposable database/JWKS TLS fixture, not Supavisor | UNVERIFIED — client trust, all hops, direct/session-pooler role/connection compatibility |
| G12 Native memory gate | PASS — supplied results recorded in Phase 15E/F; no rerun needed | PASS — 232.80 MiB peak / 512 MiB, 54.5303% headroom, 61.017s idle, zero OOM, cleanup PASS | NOT APPLICABLE — native CI does not measure Render or hosted Supabase |

Native evidence is the previously supplied [main run 43830992668](https://github.com/kaviigfr/ProjectFlow/actions/runs/43830992668) and [native run 43833735624](https://github.com/kaviigfr/ProjectFlow/actions/runs/43833735624), commit `1daba143e25ff91b99713b43fb019c2dfb74410c`, recorded in [Phase 15E](PHASE-15E-native-amd64-validation.md) and [15F](PHASE-15F-hosting-readiness.md). No run/artifact was queried here. Synthetic Auth tables and signed fixture tokens do not prove hosted Supabase settings.

## Confirmed findings and smallest recommended remediation

**G9 — FAIL, source-level disabled-feature admission mismatch.** `TeamService.invite` performs permission/role checks, calls `InvitationOutbox.prepare`, then enters `createInvitation`. For non-webhook mode, `prepare` returns null; `createInvitation` queries `auth.users` before eventually calling `ConfiguredInvitationDelivery.deliver`, which rejects disabled mode. With the intended runtime lacking Auth SELECT, an otherwise authorized request can encounter a database-permission failure before the intended unavailable response. If Auth access exists, intermediate transaction work can occur before the delivery exception; normal transaction rollback is expected from source, not newly verified here. This is not evidence of delivered email, a bypass or a committed invitation.

This corrects the earlier Phase 15B/15C statement that disabled creation rejects **before** the Auth lookup. Native CI PASS remains valid for its tested endpoints; it did not exercise this path. Minimum proposed fix, **not applied**: check disabled/unavailable admission after existing organization/role authorization but before Auth queries, nonce reservation or the creation transaction. Preserve authorized development-link gating and webhook/outbox behavior. Add one focused disabled-mode test under a role with no Auth SELECT and assert the controlled 503/no persisted invitation; preserve unauthorized-user permission assertions. Do not grant extra Auth privileges to conceal this behavior. This blocks claiming the intended disabled endpoint behavior is proven; it is not a confirmed hosted exposure.

**G2/G3 — UNVERIFIED hosted, confirmed source deployment assumption.** Default `application.properties` enables Flyway on the runtime datasource; the reviewed free entrypoint overrides it off. No grants/provisioning/RLS are shipped in V1–V7. Minimum future remedy if hosted checks fail: use the existing reviewed launcher, separate migrator custody and an owner-approved narrowly scoped privilege/provisioning proposal. Do not make runtime an owner or apply changes under this audit.

**G4/G5/G6 — UNVERIFIED hosted, confirmed architectural tradeoff.** Shared runtime DML spans tenants; application services implement membership/role/author/recipient scoping. It is inaccurate to describe this as tenant-specific database RLS. Minimum remedy for a bad hosted browser grant/policy is an object-specific, provider-supported proposal after metadata review; no blanket managed-schema revocation, RLS disabling or bypass-RLS workaround. A database-enforced tenant model would be a separate design.

**G8/G10/G11 — UNVERIFIED hosted.** No hosted secret inventory, delivery receiver, Auth lookup policy or connection profile was inspected. Do not infer failure or grant convenience permissions. Keep invitations disabled pending both admission remediation and explicit feature approval. Retain the existing supported-lookup/TLS/SMTP/receiver gates; do not invent credentials or a receiver.

## Access/authorization needed — no connection now

An operator must separately authorize the named project/database, read-only purpose, allowed principal(s), query scope and evidence handling. Supply references to **existing privately configured** runtime and migration PostgreSQL service profiles, plus an existing metadata/settings reader where needed; do not paste values into chat or Git. The operator must know the intended role/database labels to compare. No service-role API key or database-owner password is required in this report. If an account/profile/schema does not exist or a reader lacks visibility, mark the relevant check UNVERIFIED and stop that block; do not provision or elevate access.

The exact commands below are **future human-run commands**, not executed in this phase. Existing service profiles must enable hostname/certificate verification with the provider CA. Do not substitute a connection URI, print profile contents or pass passwords on a command line. Each separate connection uses only its own credentials; admin plus role switching is not actual runtime-login evidence.

```sh
# Only after separately authorized access; use existing private service aliases.
PGSERVICE=projectflow-runtime PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=1000' psql -X -v ON_ERROR_STOP=1
PGSERVICE=projectflow-migration PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=1000' psql -X -v ON_ERROR_STOP=1
# Existing authorized metadata reader, when runtime cannot read history/catalogs.
PGSERVICE=projectflow-metadata PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=1000' psql -X -v ON_ERROR_STOP=1
```

Use the following blocks independently in the indicated session. Replace only non-secret expectation labels privately. Keep outputs in approved private custody and publish only classified booleans/counts. `psql -X` avoids startup-file execution. No DDL/DML probes, privileged function calls, Auth user creation, mail or Flyway commands are part of this procedure.

### A — version, identity, runtime restrictions (actual runtime login)

```sql
\prompt 'Expected database label (not a URL): ' expected_database
\prompt 'Expected current runtime role label: ' expected_role
\prompt 'Expected separate migration role label: ' migration_role
BEGIN READ ONLY;
SELECT current_setting('server_version_num')::integer / 10000 AS major_version,
       current_database() = :'expected_database' AS database_matches,
       current_user = :'expected_role' AS runtime_matches,
       session_user = current_user AS direct_login;
SELECT ssl AS server_leg_tls FROM pg_stat_ssl WHERE pid = pg_backend_pid();
SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
FROM pg_roles WHERE rolname = current_user;
SELECT has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
       has_database_privilege(current_user,current_database(),'TEMPORARY') AS temporary_objects,
       pg_has_role(current_user,:'migration_role','MEMBER') AS can_assume_migrator;
SELECT n.nspname,
       has_schema_privilege(current_user,n.oid,'CREATE') AS schema_create,
       pg_has_role(current_user,n.nspowner,'MEMBER') AS can_assume_schema_owner
FROM pg_namespace n
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema';
SELECT count(*) AS application_objects_owned_or_assumable
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='projectflow' AND pg_has_role(current_user,c.relowner,'MEMBER');
ROLLBACK;
```

Expected major 17, identity booleans true and role/DDL/escalation booleans false, with zero application ownership paths. Review any differing major for compatibility instead of silently relabelling it PostgreSQL 17. Server-leg TLS does not prove client `verify-full` or every pooler hop. Missing expected roles/permission errors do not pass. This is a compact inventory; run the **full existing** [Phase 13 hosted guide blocks A–D](PHASE-13-hosted-verification.md) to cover inherited/admin-option memberships, other owner paths, functions and default ACLs. The [smaller inventory](deployment/verify-free-hosting.sql) can be run using the authorized runtime profile, but alone is not a complete security proof.

### B — browser grants, RLS and Auth scope (authorized catalog reader)

```sql
BEGIN READ ONLY;
SELECT count(*) = 2 AS both_browser_roles_present
FROM pg_roles WHERE rolname IN ('anon','authenticated');
SELECT r.rolname,n.nspname,c.relname,
       has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS any_table_right,
       has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') AS any_column_right,
       c.relrowsecurity,c.relforcerowsecurity
FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE r.rolname IN ('anon','authenticated') AND n.nspname='projectflow'
  AND c.relkind IN ('r','p','v','m','f');
SELECT r.rolname,p.oid::regprocedure AS routine,
       p.prosecdef AS security_definer,
       has_function_privilege(r.oid,p.oid,'EXECUTE') AS executable
FROM pg_roles r CROSS JOIN pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE r.rolname IN ('anon','authenticated') AND n.nspname='projectflow';
SELECT schemaname,tablename,policyname,permissive,roles,cmd
FROM pg_policies WHERE schemaname IN ('projectflow','auth');
SELECT n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname='projectflow' OR n.nspname='auth' AND c.relname='users')
  AND c.relkind IN ('r','p');
ROLLBACK;
```

Browser table/column/routine rights must be absent, including latent rights when schema usage blocks access. Missing roles/objects, empty output or unexposed schema alone is not proof. Inspect Data API exposed schemas and PUBLIC/default/sequence/function grants using the full guide plus existing settings-reader access. Policy listings intentionally omit expressions that could contain sensitive literals; authorized reviewers must privately assess semantics without calling privileged routines or changing policies. App RLS absence is an explicit architecture assumption, not automatically a hosted misconfiguration; service-enforced tenancy still needs deployed evidence.

For exact runtime Auth-column and migration foreign-key rights, use the full guide's block B under the existing metadata reader with privately entered runtime/migrator labels. No Auth rows/password fields are selected. For an invitation-disabled portfolio, do **not** grant the three-column lookup merely to satisfy an invitation-enabled expectation; record the G9 remediation requirement separately. A positive row-visibility check is conditional on an approved invitation-enabled scope and an **already existing confirmed synthetic canary** using the full guide's count-only query. If no canary/access exists, leave UNVERIFIED; never create one here.

### C — migration ownership and history (migrator / metadata sessions)

```sql
\prompt 'Expected migration role label: ' migration_role
BEGIN READ ONLY;
SELECT current_user = :'migration_role' AS actual_migrator_login,
       session_user = current_user AS direct_login;
SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
FROM pg_roles WHERE rolname=current_user;
SELECT nspowner = (SELECT oid FROM pg_roles WHERE rolname=:'migration_role') AS intended_schema_owner
FROM pg_namespace WHERE nspname='projectflow';
SELECT to_regclass('projectflow.flyway_schema_history') IS NOT NULL AS history_exists,
       to_regclass('auth.users') IS NOT NULL AS real_auth_table_exists;
ROLLBACK;
```

Run the next block only if history exists and the already authorized metadata reader can read it. Do not grant runtime history access or baseline an unknown database to make it pass.

```sql
BEGIN READ ONLY;
SELECT c.relowner = (SELECT oid FROM pg_roles WHERE rolname=:'migration_role') AS intended_history_owner
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='projectflow' AND c.relname='flyway_schema_history';
SELECT version,success,checksum FROM projectflow.flyway_schema_history
WHERE version IS NOT NULL ORDER BY installed_rank;
ROLLBACK;
```

Expect successful V1–V7 and reviewed checksums/owners. Compare with trusted local/CI Flyway metadata; PostgreSQL catalog values alone do not calculate expected Flyway checksums. A migration identity check run as a different reader should be marked not performed as that identity, not failed ownership. Missing schema/history blocks deployment but does not authorize provisioning. No migrate, repair, baseline or DDL command is provided or executed here.

### D — settings, credential isolation, JWT and invitation metadata

These checks use existing settings-reader access only; do not print configuration values or initiate login, sign-up, email or acceptance flows:

1. Compare intended project/database, issuer and public JWKS configuration against backend deployment metadata. Confirm names `SUPABASE_JWT_ISSUER`, `SUPABASE_JWKS_URI`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_ALGORITHM`; ES256, the expected authenticated audience and same-project issuer/JWKS must agree. Review public signing-key algorithm metadata without exporting keys. If no deployment/settings exist, UNVERIFIED; local source is not a substitute.
2. Inspect only secret **names, classification and access controls**: runtime has only its DML connection secret; migrator credential is confined to a separate tool/process. Frontend has only its intended public Supabase URL/publishable-key configuration. No service-role/admin, database, webhook or invitation encryption material belongs in `NEXT_PUBLIC_*`, client bundles, preview configuration or logs. Do not dump environments, open secret values for this report or export tokens for decoding.
3. Inspect existing exposed-schema, Auth signing/redirect and SMTP/onboarding settings read-only. Verify production callback/origin expectations and preview isolation, without edits or test email. Record the invitation-disabled scope and G9 defect; HTTP dispatch off does not stop all outbox maintenance.
4. If app tables exist, use the full guide's block C aggregate queue/terminal-erasure checks, never invitation/token rows. Empty queue evidence does not fix G9's new-request path. Receiver authentication, durable idempotency, key recovery and supported narrow Auth lookup remain conditional invitation release gates.
5. Inspect existing TLS profile mode/CA custody, direct IPv6 or supported session-pooler route, effective custom role and pool limits. Never purchase IPv4, bypass certificate verification, assume transaction-pooler support or use a privileged login to make connectivity work.

## Tenant-isolation verification limit

Source membership checks and composite foreign keys are locally inspectable, but read-only catalog SQL cannot prove deployed per-user API authorization. In a later separately authorized read-only API test, use **existing** synthetic users/organizations/sessions and only documented GET endpoints to compare own/foreign/mixed-parent resources, with tokens handled privately by the operator. Do not start services, create fixtures, mint production tokens, expose private rows or send mutation requests in this phase. If those existing fixtures/access do not exist, keep G6 hosted UNVERIFIED. Mutation isolation/role-removal concurrency and session lifecycle testing require a separate scoped acceptance task.

## Focused checks, blockers and next stage

Source review covered V1–V7, SecurityConfig, application/default/free configuration, entrypoint/guard, empty production examples, organization/project/team checks, disabled delivery and outbox admission/maintenance. No credentials were searched for or read. Native CI was not repeated. Focused checks **PASS**: four SQL blocks contain read-only transactions and no write/DDL statement verbs; source-order assertions confirm G9; local links, Markdown fences and whitespace are valid; Gitleaks 8.30.1 on this new document returned **exit 0 / zero findings**; `git diff --check` passed. SQL validation was static, not execution or server/parser validation. No SQL block was executed, and no full application/security suite was run.

**Blockers:** missing separate hosted authorization/access/evidence; actual runtime/migrator/browser/RLS/TLS/JWT/custody results; G9's confirmed disabled-admission mismatch; unresolved invitation/email feature requirements and broader hosted acceptance/operations gaps from Phase 15F. No hosted misconfiguration or exploitable tenant bypass was asserted without evidence.

**Recommended next stage:** (1) review the proposed G9 admission-only remediation as a separate authorized implementation with a focused restricted-role regression; (2) authorize a named existing hosted project and narrowly scoped read-only profiles/settings-reader session to execute A–D; (3) classify/redact results before proposing any object-specific remediation or deployment. If access/resources are absent, prepare a concrete provisioning proposal for later approval. No automatic remediation, policy change, history rewrite or paid fallback is authorized.

**Documentation safe to commit: YES. Hosted security verdict remains UNVERIFIED; hosted deployment readiness is not declared.**
