# Registration and confirmation fixes

2026-11-18. Changes are limited to the existing password signup/login,
confirmation callback and profile-provisioning diagnostics. No new auth flow,
resend endpoint, account, database row or configuration is introduced.

## Confirmed application issues corrected

- Registration previously grouped most provider/configuration errors into an
  account-creation failure. Safe categories now distinguish confirmation-email
  throttling, service/configuration unavailability, general throttling and weak
  passwords. Provider messages, addresses, tokens and raw exceptions are never
  returned or logged. Known duplicate-account responses share the same neutral
  notice as confirmation-required signup; no account-existence result is exposed.
- A no-session signup is not proof that mail was sent. The UI now uses conditional
  confirmation guidance and same-browser PKCE instructions instead of asserting
  delivery or suggesting that confirmation be disabled.
- Signup now validates the configured frontend origin before contacting Auth:
  no credentials/path/query/fragment or remote HTTP; production requires explicit
  HTTPS configuration. Local development retains the existing localhost default.
  Only the existing fixed invitation continuation is accepted.
- The callback previously redirected on error-free exchange alone, including a
  missing session result. It now requires an exchanged session and a matching
  Supabase getUser result; missing/duplicate codes, provider denials, failed code
  exchange and failed identity verification return the safe login failure page.
  Unexpected request origins are rejected before code exchange. Callback redirects
  use the validated frontend origin, private/no-store and no-referrer headers.
- Login/signup provider-session behavior is otherwise preserved. Supabase remains
  authoritative for confirmation policy and authentication. No auto-confirm,
  admin signup, metadata-based authorization or fabricated identity was added.
- The profile INSERT's FK failure (SQLSTATE 23503) now returns HTTP 409 with
  PROFILE_IDENTITY_CONFLICT. Other integrity failures retain generic handling.
  The proxy recognizes only that exact code and replaces its message with fixed
  actionable text. No upstream SQL, constraints, UUIDs or provider detail escapes.
  The failed INSERT still throws and rolls back; no Auth row is inserted, FK
  removed, profile fabricated or automatic retry attempted. Existing profile
  provisioning remains ON CONFLICT(id) DO NOTHING and never overwrites a name.

Server Actions retain framework origin protection. The existing writable Supabase
SSR client and HttpOnly/Lax cookies remain unchanged; production cookies remain
Secure. PKCE remains the SDK's flow. Recovery code/configuration was not activated
or modified. Existing chat/team/dashboard changes were preserved.

## Dashboard / provider actions — not performed

1. Keep email confirmation enabled in Supabase Auth. Verify signup/password
   authentication is enabled as intended; do not relax verification to work
   around delivery errors.
2. Verify NEXT_PUBLIC_SITE_URL matches the actual frontend origin. Allow its exact
   /auth/callback redirect (and existing invitation continuation as required by
   the project's redirect configuration). Review the shared project's Site URL
   before changing it; do not break another environment or use broad wildcards.
3. Preserve the supported Supabase confirmation link/PKCE template. Do not replace
   it with an unsupported token_hash callback. Open confirmation in the browser
   that initiated signup; otherwise, if confirmation completed, sign in manually.
4. Inspect sanitized Auth logs for throttling, recipient authorization, disabled
   signup/email provider or SMTP errors. An Auth user row is not delivery evidence.
5. Supabase's built-in sender has restricted recipients and low sending limits;
   for general recipients, configure a supported custom SMTP sender and verify
   sender/domain configuration and provider delivery/bounce logs. Do not place
   SMTP or service-role secrets in NEXT_PUBLIC variables.
6. After separate approval, perform one controlled real signup/confirmation test
   with a user-controlled account: observe successful signup, actual inbox delivery,
   same-browser callback, confirmed Auth state and sign-in. Sanitize evidence and
   redact callback query strings from access logs. Avoid repeated resend attempts.

Official references: [SMTP](https://supabase.com/docs/guides/auth/auth-smtp),
[rate limits](https://supabase.com/docs/guides/auth/rate-limits),
[redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).

**Email delivery remains UNVERIFIED.** No provider request, account creation,
confirmation email or SMTP configuration change was made in this task.

## Validation

- 80 frontend tests passed, zero failures/skips:
  `node --test tests/auth-flow.test.mjs tests/auth-errors.test.mjs tests/profile-provisioning.test.mjs tests/organization-creation.test.mjs tests/team.test.mjs tests/password-recovery.test.mjs tests/chat.test.mjs tests/security-headers.test.mjs`.
- Five database-free backend tests passed:
  `./mvnw -o -B -ntp -Dtest=ProfileIdentityDiagnosticsTests test`.
  These test JDBC exception translation, idempotent SQL, unchanged generic
  errors and safe MVC HTTP 409. No Spring Boot server or database was started.
- Targeted ESLint passed for the changed frontend TypeScript/TSX files.
- Next route type generation, TypeScript and production webpack build passed.
- Backend tests and frontend build/type generation ran in an ignored temporary
  validation copy under backend/target, not the live target/classes or .next.
  The copy contained no .env files and used empty Auth configuration, loopback
  dummy API configuration and password recovery disabled for build verification.
- The existing real-DB FK regression expectation was updated to the new specific
  code, but that integration suite was not executed: no database writes were
  authorized. Real SDK/cookie/email end-to-end behavior remains a manual test gate.

The backend source fix is not installed into the running JVM. An approved rebuild
and restart is needed to activate it; no running process was restarted here.
The old backend's generic 409 remains supported by the updated frontend proxy.

## Database cutover remains separate

See [REGISTRATION-DATABASE-CUTOVER.md](REGISTRATION-DATABASE-CUTOVER.md).
The new diagnostic does not solve or hide the hosted-Auth/local-database mismatch.

## Exact files changed in this task

- `frontend/src/app/auth/actions.ts`
- `frontend/src/app/auth/callback/route.ts`
- `frontend/src/components/auth-form.tsx` (existing recovery props preserved)
- `frontend/src/lib/auth-flow.ts` (new testable existing-flow orchestration)
- `frontend/src/lib/auth-errors.ts`
- `frontend/src/lib/profile-provisioning.ts`
- `frontend/tests/auth-flow.test.mjs`
- `frontend/tests/profile-provisioning.test.mjs`
- `backend/src/main/java/com/projectflow/backend/user/UserRepository.java`
- `backend/src/test/java/com/projectflow/backend/ProfileIdentityDiagnosticsTests.java`
- `backend/src/test/java/com/projectflow/backend/ProfileOrganizationTests.java`
- `docs/REGISTRATION-FIXES.md`
- `docs/REGISTRATION-DATABASE-CUTOVER.md`

Final diff whitespace checks and registration-file Gitleaks scan passed (exit 0).
All other pre-existing working-tree changes remain outside this task.
