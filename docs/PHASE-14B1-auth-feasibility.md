# Phase 14B.1 — isolated authentication feasibility

Verified 2026-11-15 (Asia/Colombo), source baseline `fdfe63e`. **ES256 local Auth feasibility: PASS.** The complete browser login/identity/database path executed successfully. This is a development feasibility result, not production security certification or approval to add Playwright/CI.

## Executed evidence

Successful run `4e6689650806`, runner exit **0**; all cleanup checks passed. The runner prints a sanitized JSON result and its private temporary-file path, never credentials, cookies, connection strings or JWTs.

| Check | Actual result |
| --- | --- |
| Real Supabase Auth confirmed account | Created a unique synthetic user through the local admin API; password exchange and Auth `/user` succeeded |
| Signing/discovery | Actual access-token ES256 signature verified against public JWKS; issuer, `authenticated` audience, UUID subject and future expiration matched |
| Spring security | Unchanged application accepted that real Auth token at `GET /api/v1/users/me` with the expected UUID; anonymous request returned 401 |
| Actual browser login | Existing Chrome, real `/login` form and Server Action, redirected to `/dashboard`; no injected session or alternate login endpoint |
| Next session and API proxy | Browser `/api/users/me` returned the same UUID after Auth `getUser` verification and Spring validation; request without cookies returned 401 |
| Cookie protections | Auth cookies were HttpOnly and SameSite=Lax; **Secure=false**, as expected for the unchanged HTTP development configuration |
| Session persistence | Reloaded dashboard retained authenticated identity |
| Real database write | UI “Create My Profile” persisted the profile; SQL joined its UUID to the confirmed account in the same database's real `auth.users` |
| Migrations/privileges | Existing V1–V7 applied successfully as a separate migration role; runtime lacked schema CREATE and migration-role membership; runtime Flyway disabled |
| Isolation/cleanup | Owned datasource only, loopback bindings, Auth on internal Docker network; existing container IDs preserved; zero cleanup errors; private keys, credentials, raw logs and browser state erased |

`GET /api/v1/users/me` alone does not access PostgreSQL. The additional UI profile creation and SQL foreign-key join supply the database evidence.

## Architecture confirmed by source inspection

- `frontend/src/app/auth/actions.ts`: normal password sign-in through Supabase, then redirect; no test endpoint needed.
- `frontend/src/lib/supabase/{config,server}.ts`: environment configuration; server-owned HttpOnly/Lax cookies, Secure conditional on production mode.
- `frontend/src/lib/auth.ts`: `getUser` verifies identity before `getSession` supplies the token; identity mismatch fails closed.
- `frontend/src/app/api/users/me/route.ts`: proxies Bearer credentials to Spring and checks the returned UUID; explicit profile POST.
- `backend/src/main/java/com/projectflow/backend/security/SecurityConfig.java`: configured ES256 signature verification, issuer, audience, expiration and UUID-subject validation remain unchanged. Bearer API security remains enabled.
- `backend/src/main/java/com/projectflow/backend/user/{UserController,UserService}.java`: authenticated identity and explicit profile provisioning.
- `backend/src/main/resources/application.properties`: datasource entirely environment-controlled; Flyway normally enabled, explicitly disabled for this isolated runtime.
- `backend/src/main/resources/db/migration/V1__initial_schema.sql`: `app_users.id` references `auth.users(id)`; all seven existing migrations used unchanged.

These source observations are separate from the executed checks above. This spike did not rerun negative issuer/expiry/signature test matrices or comprehensive tenant-isolation tests.

## Local topology and configuration

Installed Supabase CLI **3.0.0** generated an isolated configuration exposing `auth.signing_keys_path` and `auth.jwt_issuer`. Execution used a **minimal official-container topology**, not `supabase start` or a linked project. Thus CLI option availability was inspected, while actual signing capability was proved using Auth **v2.197.0**.

- Cached images: `postgres:17-alpine`, `public.ecr.aws/supabase/gotrue:v2.197.0`, `public.ecr.aws/supabase/kong:2.8.1`. The runner resolves local image IDs and uses `--pull=never`.
- One newly owned PostgreSQL database/volume, an internal network, and a separate owned bridge for loopback-published DB/gateway ports. Auth itself is only on the internal network. Existing developer/BossOwner resources are not joined, stopped or changed.
- Auth owns `auth`; migration principal owns `projectflow`; application runtime is a distinct non-superuser/non-owner with application DML privileges. Migration role receives only the required Auth schema usage and `REFERENCES(id)` grant. Runtime cannot access Flyway history.
- A non-login, non-superuser `postgres` role exists only in the disposable database because an official Auth migration grants it SELECT. It is not a runtime membership.
- Generated P-256 private JWK is supplied through `GOTRUE_JWT_KEYS`; signing/discovery use ES256 and `GOTRUE_JWT_VALID_METHODS=ES256`. Auth's required legacy secret configuration is independently random; no HS256 session substitute is used. Generated anon/admin gateway credentials only bootstrap this owned fixture; user sessions come from the real Auth password endpoint.
- Issuer is the run-owned loopback gateway plus `/auth/v1`; JWKS is the issuer plus `/.well-known/jwks.json`; audience is `authenticated`. The same values configure the unchanged Spring validator.
- Frontend receives explicit local `NEXT_PUBLIC_SUPABASE_URL`, generated publishable/anon key, site URL and backend URL. Spring receives explicit owned datasource, issuer/JWKS/audience/ES256 settings. Invitation delivery and worker are disabled. No inherited application environment or `.env` files are copied.
- Private temporary parent directories are mode 0700; generated secret files are 0600. The Kong bind-mounted configuration is readable by its container user within the private parent. Raw subprocess output is captured privately and erased, not published.

The probe rejects non-loopback HTTP/redirects, binds services to loopback, obtains the database port from its owned container, rejects port **55432**, and never loads existing datasource configuration. Resource labels/run IDs fence cleanup. Baseline running container IDs are compared afterwards.

## Reproduction and scope

Requires Docker already running, the listed cached images, Java 25, Node with built-in WebSocket support, Python 3, existing frontend dependencies and an existing Chrome/Chromium. No browser or Playwright installation is performed. This run used Java **25.0.2**, Node **26.13.0**, Next **16.4.5**, React/React DOM **19.3.0** from existing local modules.

From the repository root:

```sh
python3 scripts/e2e/auth-feasibility.py --run
```

The runner copies tracked application sources, excluding environment files, into its private workspace. It performs only `./mvnw -o -q -DskipTests compile`, then starts freshly compiled classes. Dependency libraries come from the existing trusted `backend/target/backend-0.0.1-SNAPSHOT.jar`; its embedded POM must exactly match the current POM. `--dependency-jar PATH` selects another existing trusted matching artifact. No Maven package/verify or production build runs. `--frontend-modules PATH` can select an existing dependency installation without changing workspace modules.

A temporary Java launcher applies the existing Flyway migrations with migration credentials. Spring starts with runtime credentials and `SPRING_FLYWAY_ENABLED=false`. Next starts with `dev --webpack`; the Node helper uses existing Chrome DevTools primitives to interact with actual application pages. Finally, process groups stop, labeled containers/volume/networks are removed, and the secret workspace is erased. Any cleanup error prevents PASS.

Only these new files were created:

- `scripts/e2e/auth-feasibility.py`: explicit opt-in orchestration, safety guards and cleanup.
- `scripts/e2e/auth-feasibility.mjs`: ephemeral key generation, real-token verification and one browser feasibility probe.
- This document.

Production source, application dependencies/lockfiles, migrations, CI and existing tests were not modified.

## Investigation findings and limitations

1. **Browser readiness:** initial attempts interacted with visible server-rendered HTML before hydration, causing intermittent field/state failures and HTTP 500 on login submission. The successful probe waits for the actual hydrated React form action before entering credentials. No application-authentication change was necessary; the underlying framework exception behind the earlier 500 was not established. This readiness check uses a React DOM implementation detail and is suitable only for this disposable spike, not a proposed long-term Playwright locator contract.
2. **Local dependency drift:** manifest/lockfile specify Next 16.4.6 and React/React DOM 19.3.1; the executed local installation is older as recorded above. An isolated `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline --fetch-retries=1 --fetch-timeout=60000` attempt failed with **EIDLETIMEOUT** from the public npm registry. Its owned installation directory was removed. No dependency change was made. Exact-lockfile execution remains pending; this result does not certify that version set.
3. **Official Auth bootstrap:** the minimal database needed a non-login `postgres` role for Auth's own grant migration. Earlier startup/migration readiness and cached Maven plugin assumptions were corrected in the runner. Successful execution then applied all seven application migrations; no unsupported Auth downgrade was used.
4. **Auth RLS:** official Auth migrations retain their RLS configuration. Runtime receives a narrow column SELECT grant, but that grant alone does not establish RLS row visibility. Team/invitation/outbox queries that read `auth.users` were not exercised; their least-privilege fixture policy/role model must be resolved and tested before extending coverage. No RLS disabling or bypass grant was introduced for the application.
5. **HTTP development cookies:** HttpOnly/Lax and reload persistence passed. HTTPS transport, Secure cookies in production mode, hosted headers, production Auth/role separation, rotation, refresh/expiry, registration email delivery and comprehensive tenant isolation remain unverified by this spike. No production-security claim is made.
6. **Topology scope:** minimal Auth/PostgreSQL/gateway support is proved; full Supabase CLI startup and other Supabase services are not. Browser execution was macOS only; Linux remains pending.

No full backend/frontend suites, production builds, scanners, CI runs, hosted access, credential changes, commits or pushes were performed. Earlier unsuccessful attempts also removed their owned resources; the final verification found no remaining spike containers, volumes or networks. Existing developer and BossOwner containers remained running.

## Next decision

**Phase 14B.2 may be approved for initial login/identity Playwright work:** the real isolated ES256 integration has been demonstrated. First restore an exact lockfile installation when the registry is available and establish a repeatable dependency prerequisite. Resolve Auth row visibility before adding team/invitation coverage, retain strict validation and ownership guards, and verify Linux separately. Production Secure-cookie behavior needs a future HTTPS/production-mode check.

**Stopped here.** Playwright installation, CI changes and a smoke suite require the user's next approval; none are included in this spike.
