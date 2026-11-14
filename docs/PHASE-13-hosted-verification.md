# Phase 13 — remaining hosted verification

2026-11-14. **All hosted checks below are PENDING unless explicitly marked verified.**
No hosted database connection or application deployment URL was available. No DDL,
DML, grants, role switches, migrations, Auth-setting changes or deployments were run.

## Evidence already obtained

- Current HEAD `41d473c08f94e0ef686fce61c02107e5219780a7` has existing successful
  [CI run 43608201898](https://github.com/kaviigfr/ProjectFlow/actions/runs/43608201898),
  completed 2026-11-14 15:08:04 UTC; all three jobs succeeded. No run was triggered.
  Earlier local/remote tests and scanner enforcement remain recorded in
  [the consolidated report](PHASE-13-final-verification.md).
- The locally configured Supabase **public** JWKS endpoint returned HTTP 200,
  one signing key with algorithm ES256. No key bytes, identifiers, origins or
  client credentials are recorded here. This verifies public key discovery only,
  not the deployed backend issuer/audience, real-session validation or DB role.
- Public Data API metadata requests selecting the `projectflow` profile returned
  **401**, including the normal client-header form. No data rows were requested.
  This is **inconclusive**, not proof that the schema is unexposed or browser
  privileges are absent. No PGRST106 schema-not-exposed evidence was obtained.
- Supabase CLI project listing failed (exit 1); no authenticated management evidence
  was obtained. No process DB connection settings, linked project, PostgreSQL
  service or password file was available. Local frontend site/API settings point
  to loopback. GitHub deployment metadata returned zero records; this does not
  establish that no deployment exists elsewhere.

## Repository conclusions and acceptance criteria

`application.properties` binds the datasource to external credentials, uses
Hibernate `validate`, and enables Flyway by default on that same datasource.
**Role separation is supported by the tested deployment pattern, not enforced by
repository defaults.** No dedicated Flyway credentials or provisioning grants/RLS
are shipped in V1–V7. Do not infer deployed separation from the test role names.

The restricted-runtime test proves DML/outbox/Auth lookup operation and DDL/
escalation denials in disposable PostgreSQL only. The deployment must use a
non-owner runtime principal, separate migration process/secret custody, and
**effective `spring.flyway.enabled=false` in the runtime**. Merely supplying a
migration password to the runtime does not provide process/secret separation.
Confirm effective Spring configuration, including profiles, command-line/system
property precedence; do not expose Actuator env/configprops or dump environments.

Runtime needs application DML (including both V7 tables), schema USAGE and exactly
Auth column reads `id,email,email_confirmed_at`. It must not own schema/tables,
create objects, administer roles/databases, bypass RLS, assume the migration role,
read Auth secrets, or access Flyway history. Migration needs application ownership/
DDL, Auth schema USAGE and REFERENCES(id) for V1; runtime must not inherit it.

**Tenant isolation is application-enforced:** services authorize membership/role
and scope object queries to organization/project; JWT checks validate signature,
issuer, audience, expiration and UUID subject. V1–V7 contain no application RLS
policies. A trusted shared runtime DB role can access multiple tenants by design;
DML-only is not per-tenant SQL isolation. Previously carried-forward browser-role
isolation evidence predates V7 and is not a fresh all-table hosted proof.

## Human DB checks — PENDING, read-only

Use existing secure, certificate-verified connection profiles. Never paste database
URLs, passwords, tokens or environment dumps into evidence. Examples use service
aliases only: configure them privately outside this repository if not already
available; do not put credentials on the command line. Keep role/object identity
outputs private; share only redacted findings/booleans.

```sh
# Opens the real runtime connection; no admin login followed by SET ROLE.
PGSERVICE=projectflow-runtime psql -X -v ON_ERROR_STOP=1
# Separately, when checking migration identity:
PGSERVICE=projectflow-migration psql -X -v ON_ERROR_STOP=1
```

Run block A in the actual runtime session. Replace role placeholders privately.
For migration identity, reconnect with the migration service and swap expected_role.
Neither session should contain the other service's secret. An SQL Editor admin
session cannot prove the backend's effective login or deployment secret custody.

```sql
-- A: identity, escalation and ownership. No application rows or secrets.
\set expected_role 'REPLACE_WITH_EXPECTED_ROLE'
\set migration_role 'REPLACE_WITH_MIGRATION_ROLE'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
SELECT current_user = :'expected_role' AS expected_identity,
       session_user = current_user AS no_session_role_impersonation;
SELECT ssl AS server_leg_tls FROM pg_stat_ssl WHERE pid=pg_backend_pid();
SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls
FROM pg_roles WHERE rolname = current_user;
SELECT has_database_privilege(current_user,current_database(),'CREATE') AS db_create,
       has_database_privilege(current_user,current_database(),'TEMPORARY') AS db_temp,
       pg_has_role(current_user,datdba,'MEMBER') AS can_assume_database_owner
FROM pg_database WHERE datname = current_database();
SELECT pg_has_role(current_user,:'migration_role','MEMBER') AS migration_membership;
SELECT r.rolname AS reachable_role,
       pg_has_role(current_user,r.oid,'USAGE') AS inherited_now,
       EXISTS (SELECT 1 FROM pg_auth_members m
               WHERE m.roleid=r.oid AND m.member IN
                 (SELECT oid FROM pg_roles WHERE pg_has_role(current_user,oid,'MEMBER'))
                 AND m.admin_option) AS reachable_admin_grant
FROM pg_roles r
WHERE r.rolname <> current_user AND pg_has_role(current_user,r.oid,'MEMBER');
SELECT n.nspname,
       pg_has_role(current_user,n.nspowner,'MEMBER') AS can_assume_schema_owner,
       has_schema_privilege(current_user,n.oid,'USAGE') AS usage,
       has_schema_privilege(current_user,n.oid,'CREATE') AS create_objects
FROM pg_namespace n
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema';
SELECT c.relname,
       pg_has_role(current_user,c.relowner,'MEMBER') AS can_assume_object_owner,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='projectflow' AND c.relkind IN ('r','p','v','m','f');
ROLLBACK;
```

The TLS row describes the server-side connection leg, not client certificate
verification or every pooler hop; privately verify client `sslmode=verify-full`.
Runtime expectation: no elevated flags/owner paths/migration membership/schema or
DB CREATE. The tested pattern also denies TEMP. Review any reachable roles/admin
options rather than relying on NOINHERIT alone. Ownership and executable privileged
functions matter: table DML ACLs alone do not prove ALTER/DROP/escalation denial.
A migration session should be a distinct expected identity with application DDL
ownership, not a superuser. A missing role/schema or permission error is a gap,
not a pass; stop and ask the database owner to supply metadata, without broadening
runtime privileges.

Run B under runtime, or an approved catalog reader with `runtime_role` set to the
actual role. It inspects effective rights, including column-only/PUBLIC/inherited
grants. Browser roles should have no protected schema/table/column/function access.
Review migration-owner default grants for future V7-or-later objects too.

```sql
-- B: effective ACLs, privileged entrypoints and future default grants.
\set runtime_role 'REPLACE_WITH_RUNTIME_ROLE'
\set migration_role 'REPLACE_WITH_MIGRATION_ROLE'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
SELECT r.rolname,n.nspname,
       has_schema_privilege(r.oid,n.oid,'USAGE') AS usage,
       has_schema_privilege(r.oid,n.oid,'CREATE') AS create_objects
FROM pg_roles r CROSS JOIN pg_namespace n
WHERE r.rolname IN (:'runtime_role','anon','authenticated')
  AND n.nspname IN ('projectflow','public','auth');
SELECT r.rolname,c.relname,p.privilege,
       has_table_privilege(r.oid,c.oid,p.privilege) AS table_right,
       has_table_privilege(r.oid,c.oid,p.privilege || ' WITH GRANT OPTION') AS grantable_table_right,
       CASE WHEN p.privilege IN ('SELECT','INSERT','UPDATE','REFERENCES')
         THEN has_any_column_privilege(r.oid,c.oid,p.privilege)
         ELSE false END AS any_column_right,
       CASE WHEN p.privilege IN ('SELECT','INSERT','UPDATE','REFERENCES')
         THEN has_any_column_privilege(r.oid,c.oid,p.privilege || ' WITH GRANT OPTION')
         ELSE false END AS grantable_column_right
FROM pg_roles r CROSS JOIN pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),
                   ('TRUNCATE'),('REFERENCES'),('TRIGGER')) p(privilege)
WHERE r.rolname IN (:'runtime_role','anon','authenticated')
  AND n.nspname='projectflow' AND c.relkind IN ('r','p','v','m','f')
ORDER BY r.rolname,c.relname,p.privilege;
SELECT a.attname AS readable_auth_column
FROM pg_attribute a
WHERE a.attrelid=to_regclass('auth.users') AND a.attnum>0 AND NOT a.attisdropped
  AND has_column_privilege(:'runtime_role',a.attrelid,a.attnum,'SELECT');
SELECT has_table_privilege(:'runtime_role','auth.users','SELECT') AS broad_auth_select,
       has_table_privilege(:'runtime_role','auth.users','INSERT') AS auth_insert,
       has_table_privilege(:'runtime_role','auth.users','UPDATE') AS auth_update,
       has_table_privilege(:'runtime_role','auth.users','DELETE') AS auth_delete,
       has_any_column_privilege(:'runtime_role','auth.users','INSERT') AS auth_column_insert,
       has_any_column_privilege(:'runtime_role','auth.users','UPDATE') AS auth_column_update,
       has_any_column_privilege(:'runtime_role','auth.users','REFERENCES') AS auth_references;
SELECT has_schema_privilege(:'migration_role','auth','USAGE') AS migration_auth_usage,
       has_column_privilege(:'migration_role','auth.users','id','REFERENCES') AS migration_auth_fk;
SELECT n.nspname,p.oid::regprocedure AS routine,p.prosecdef AS security_definer,
       has_function_privilege(:'runtime_role',p.oid,'EXECUTE') AS runtime_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS browser_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='projectflow'
   OR (p.prosecdef AND n.nspname NOT LIKE 'pg_%'
       AND n.nspname <> 'information_schema');
SELECT pg_get_userbyid(d.defaclrole) AS object_creator,
       coalesce(n.nspname,'GLOBAL') AS scope,d.defaclobjtype,
       CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
       x.privilege_type,x.is_grantable
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) x
WHERE d.defaclnamespace=0 OR n.nspname IN ('projectflow','public','auth');
ROLLBACK;
```

Runtime DML should cover application tables except Flyway history; Auth readable
columns should be exactly the three named above, broad SELECT/DML false and no
DML grant options; migration Auth USAGE/REFERENCES(id) should be true. Browser
rights on `projectflow` must be false even if schema USAGE currently blocks access
(latent grants still need review). Inspect any executable SECURITY DEFINER function
privately for escalation; do not call it. Absence of custom application functions
in source does not establish absence on the host. Empty default-ACL output is not
proof of safe defaults: new functions normally have PUBLIC EXECUTE. Confirm the
actual creator's global/per-schema default behavior, including extension/custom
routines, without executing DDL canaries. ACL functions are documented by
[PostgreSQL](https://www.postgresql.org/docs/current/functions-info.html#FUNCTIONS-INFO-ACCESS-TABLE).

Run C in an approved metadata-reading session, not by granting runtime extra access.
Then perform the last count using the real runtime session and an **existing**
confirmed test account. Never select password hashes, token material or user rows.

```sql
-- C: deployment migration/RLS metadata; aggregate nonce/token-erasure safety.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
SELECT version,success FROM projectflow.flyway_schema_history ORDER BY installed_rank;
SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname='projectflow';
SELECT tablename,cmd,permissive,roles FROM pg_policies WHERE schemaname='projectflow';
SELECT count(*) FILTER (WHERE state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED')
                          AND ciphertext IS NOT NULL) AS terminal_ciphertext_violations,
       count(*) FILTER (WHERE state IN ('PENDING','RETRY','LEASED')
                          AND delivery_deadline <= clock_timestamp()) AS overdue_erasure,
       count(*) FILTER (WHERE state='LEASED' AND lease_until <= clock_timestamp()) AS expired_leases
FROM projectflow.invitation_delivery_outbox;
ROLLBACK;
```

Require successful V1–V7 history with no failed entry; verify checksums separately
against the deployed release using existing approved migration evidence. Never run
Flyway migrate/repair/clean or application startup for this audit. Terminal ciphertext
violations must be zero; overdue/expired-lease counts are operational alerts, not
permission proof. No row values, ciphertext, hashes, key IDs or nonces are exported.

```sql
-- D: real runtime; known existing confirmed fixture, no user data returned.
\set fixture_user_id 'REPLACE_WITH_EXISTING_TEST_USER_UUID'
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SELECT count(*) AS visible_confirmed_fixture
FROM auth.users
WHERE id=:'fixture_user_id'::uuid AND email IS NOT NULL AND email_confirmed_at IS NOT NULL;
ROLLBACK;
```

Expected count 1. This verifies required reads under actual Auth RLS visibility,
not every invitation scenario. Host tenant behavior still needs read-only API GETs
using existing accounts and known different-tenant fixture IDs: own resource works,
foreign organization/project/task/invitation IDs fail with no data, each paginated
request reauthorizes. Keep tokens in an approved client/secret store; never paste
headers, user data or links into the report. Do not create accounts, memberships,
invitations or mutate records for this pass.

## Supabase settings / process custody — PENDING

A human with existing access should inspect, without saving changes:

1. Dashboard **Data API → exposed schemas**: `projectflow` absent, and current anon/
   authenticated ACLs cover all V1–V7 tables, columns and routines. A generic 401 is
   not this evidence. If direct API access is intentionally enabled, require a
   separately reviewed RLS model before considering it safe; do not enable/disable
   schemas or policies during verification. See [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api).
2. Deployment configuration: runtime and migration use distinct secret references/
   principals, migration credentials are absent from runtime, runtime Flyway is
   effectively disabled, TLS verifies the server certificate, and the approved
   connection/pooler mode is used. Do not export secret values or all rolconfig/
   process settings. Source defaults alone do not satisfy this check.
3. Auth signing algorithm/issuer/audience match effective backend settings; narrow
   Auth reads work without giving the runtime BYPASSRLS. The public ES256 key result
   does not prove actual token acceptance or secure redirect/email settings.
4. Existing provider evidence: durable outbox-ID deduplication for at least seven
   days, production worker enabled, bounded delivery timeouts/retries, secret custody,
   old read keys available during rotation and a fresh active key after restore/
   nonce-registry loss. Review existing key/backup/receiver evidence only; do not
   send webhook deliveries or generate/rotate keys to complete this read-only pass.
5. Queue/erasure/DEAD/config/key alerts, protected metrics export, cleanup retention
   and ingress/TLS/HSTS. A future recovery/deduplication exercise needs separate
   authorization if it mutates resources; mark it pending meanwhile.

## Hosted header check — PENDING, exact safe command

Obtain the real HTTPS application origin from its owner. Set
`PROJECTFLOW_PUBLIC_ORIGIN` privately (not a Supabase API address). Optionally set
`PROJECTFLOW_STATIC_PATH` to an existing `/_next/static/...js` asset path. This
command makes GETs only, follows no redirects, sends no credentials, verifies TLS,
and prints only fixed paths, status codes and boolean checks. It does not print
headers, cookies, locations, bodies, origin or environment contents.

```sh
python3 - <<'PY'
import os, urllib.request, urllib.error, urllib.parse, sys
origin=os.environ['PROJECTFLOW_PUBLIC_ORIGIN'].rstrip('/')
u=urllib.parse.urlsplit(origin)
if u.scheme!='https' or not u.hostname or u.username or u.password or u.query or u.fragment or u.path:
    raise SystemExit('Expected an HTTPS origin without credentials, path or query')
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
client=urllib.request.build_opener(NoRedirect)
paths=['/','/login','/register','/invitations/accept','/dashboard','/api/organizations','/does-not-exist']
asset=os.environ.get('PROJECTFLOW_STATIC_PATH')
if asset:
    if not asset.startswith('/_next/static/') or '?' in asset or '#' in asset or '..' in asset:
        raise SystemExit('Expected an existing static asset path')
    paths.append(asset)
fail=not bool(asset)
for path in paths:
    try:
        response=client.open(origin+path,timeout=10)
    except urllib.error.HTTPError as error:
        response=error
    except Exception as error:
        print(path, {'request_error':type(error).__name__}); fail=True; continue
    with response:
        h=response.headers; csp=h.get('Content-Security-Policy','')
        checks={'single_csp':len(h.get_all('Content-Security-Policy',[]))==1,
                'csp_baseline':all(v in csp for v in ["default-src 'self'","frame-ancestors 'none'","object-src 'none'","base-uri 'none'"]),
                'no_unsafe_eval':"'unsafe-eval'" not in csp,
                'frame_deny':h.get('X-Frame-Options')=='DENY',
                'nosniff':h.get('X-Content-Type-Options')=='nosniff',
                'no_referrer':h.get('Referrer-Policy')=='no-referrer',
                'capabilities':all(v in h.get('Permissions-Policy','') for v in ['camera=()','microphone=()','geolocation=()','payment=()','usb=()','browsing-topics=()']),
                'no_powered_by':h.get('X-Powered-By') is None}
        if path==asset:
            checks['static_javascript']=response.status==200 and 'javascript' in h.get('Content-Type','').lower()
        print(path,{'status':response.status,**checks,'hsts_present':bool(h.get('Strict-Transport-Security'))})
        fail |= not all(checks.values()) or response.status>=500
print('Static asset verified:',bool(asset))
sys.exit(1 if fail else 0)
PY
```

A passing header probe establishes sampled responses only: verify status/redirect
behavior and HSTS policy at the actual edge, and include a real static path before
closing that checklist item. HSTS presence alone is not a policy/certificate audit.
The application intentionally permits CSP unsafe-inline for Next/PPR/theme scripts;
it is not a strict nonce/hash XSS policy. CI verifies a temporary production preview,
not the deployed CDN/proxy responses. No hosted app header result is claimed here.

## Targeted local checks performed

Documentation-only changes: `git diff --check`, fenced-block/local-link checks,
Python AST syntax validation of the pending header command, and checks that all
four SQL blocks are read-only transactions with statement timeouts and ROLLBACK:
**PASS**. These are static checks, not PostgreSQL execution or hosted results.
No full tests, local CI, browser preview, GitHub Actions trigger or deployment was
run. Only this guide and the consolidated Phase 13 report changed.
