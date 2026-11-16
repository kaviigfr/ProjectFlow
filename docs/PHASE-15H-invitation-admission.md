# Phase 15H — invitation admission security fix

2026-11-16 (Asia/Colombo), baseline `5b6c0ab`. **Local fix and focused regressions: PASS.** No hosted Supabase, database, Docker, frontend/backend server, migration, permission change, deployment, staging, commit or push occurred. MockMvc below is an in-process mock servlet, not a listening application server.

## Root cause and response/authorization order

The [Phase 15G finding](PHASE-15G-hosted-security-verification.md) is confirmed by source: `TeamController.invite` delegates to `TeamService.invite`; preliminary membership/manager/requested-role checks run, then `InvitationOutbox.prepare()` returns null for non-webhook modes. The old path entered the creation transaction, queried `auth.users` and did invitation work before disabled `ConfiguredInvitationDelivery.deliver` eventually rejected the request. A runtime without Auth SELECT could therefore encounter a database error instead of the intended unavailable response.

The intended response is unambiguous: HTTP **503**, code **`INVITATION_DELIVERY_UNAVAILABLE`**, message **“Invitation delivery is unavailable.”** The configured delivery class already provides it. Non-members must still receive tenant-concealing **404**, members without manager rights **403**, and ADMIN actors cannot invite another ADMIN. Controller input validation still returns **400** before service admission for malformed requests.

The new order is:

1. Existing request authentication/validation and service no-ambient-transaction guard.
2. Existing organization membership/manager and requested-role authorization.
3. **New side-effect-free `delivery.requireAvailable()` check.**
4. Existing outbox readiness/nonce preparation, creation transaction, locked authorization recheck, business checks, token generation/hash and development delivery or encrypted outbox publication.

Authorization membership reads are deliberately allowed before availability. A disabled authorized request now stops before organization locks, Auth lookup, invitation SQL, nonce reservation, token generation or creation-transaction entry. Availability takes precedence over disabled-feature business checks such as existing-member/pending-invitation checks; unauthorized callers do not gain access to feature or tenant information.

## Minimal implementation and files

| File | Change |
| --- | --- |
| `backend/src/main/java/com/projectflow/backend/team/InvitationDelivery.java` | Explicit `requireAvailable()` contract; it does not send a message or generate a token |
| `backend/src/main/java/com/projectflow/backend/team/ConfiguredInvitationDelivery.java` | Implement the check; share the existing development site/profile policy with actual link delivery, preventing separate policy drift |
| `backend/src/main/java/com/projectflow/backend/team/TeamService.java` | One admission call after existing authorization and before `outbox.prepare()` |
| `backend/src/test/java/com/projectflow/backend/InvitationAdmissionTests.java` | Eleven focused real-controller/service tests using mock JDBC, transaction manager and outbox |
| `backend/src/test/java/com/projectflow/backend/InvitationDeliveryTests.java` | Two additional availability/delivery policy tests; original test retained |
| `backend/src/test/java/com/projectflow/backend/TeamIntegrationTests.java` | Adapt its synthetic failing-provider lambda to the explicit interface contract, admitting that provider then failing at delivery; add an assertion that delivery actually occurred so the rollback test cannot pass merely from early rejection |
| `docs/PHASE-15H-invitation-admission.md` | This report |

Disabled/unknown modes reject admission. Development mode remains available only with the existing `dev & !prod & !production` profile rule, loopback site and allowed HTTP/HTTPS URI policy. Webhook admission passes to the **unchanged** outbox key/profile/readiness checks; direct webhook delivery through the development-link formatter remains forbidden. No new receiver, key, credential, permission or production feature activation is introduced.

Controller/API DTOs, security filters, tenant checks, production defaults, outbox/worker/lease/encryption code, token lifetime and transactional locked revalidation are unchanged. The interface is deliberately explicit rather than providing a permissive default; the one existing custom test provider now declares its admission behavior.

## Focused regression evidence

Command from `backend/`, Maven offline, bounded to 180 seconds:

```sh
./mvnw -o -B -ntp \
  -Dtest=InvitationAdmissionTests,InvitationDeliveryTests,InvitationCryptographyTests test
```

**20 tests passed, zero failures/errors/skips**, final command exit 0; wrapper elapsed **5.639 seconds**, Maven reported **4.651 seconds**. All test sources compiled, but only the three selected classes executed:

| Selected tests | Count / result | Evidence |
| --- | --- | --- |
| `InvitationAdmissionTests` | **11 PASS** | OWNER/ADMIN disabled → intended 503; outsider → 404; MEMBER and ADMIN-to-ADMIN → 403; invalid requested role at controller → 400; production/non-loopback development → 503; existing webhook readiness failure → 503; enabled development/webhook → 201 |
| `InvitationDeliveryTests` | **3 PASS** | Original link restrictions retained; availability enforces disabled/unknown/development profile/site policy; webhook availability never permits synchronous formatter delivery |
| `InvitationCryptographyTests` | **6 PASS** | Existing AEAD/metadata/key/rotation/destination/backoff tests unchanged |

Disabled-path JDBC mocks permit **only the exact organization-scoped authorization query**, checking actor and organization arguments. Any Auth query, invitation SQL, write or organization lock fails the test immediately. Assertions also require **zero outbox and transaction-manager interactions**, proving admission precedes reservation/transaction work. Disabled OWNER/ADMIN tests assert no Auth reads; permission/error precedence is exercised through the real controller and existing exception advice.

Enabled-path mocks exercise the unchanged service flow through invitation creation: dev response retains the loopback fragment link, token format and matching stored hash; webhook response retains a null development link and delegates the token/reservation to the existing outbox. Existing transaction commit invocation and Auth lookup are verified in those admitted paths. No generated token is printed or intentionally included in test failure messages.

An initial sandbox attempt could not open Maven's existing cache lock files. The selected command was rerun with cache access while retaining offline mode. Compilation then identified the existing lambda provider's interface incompatibility; adapting that synthetic provider preserved and strengthened its late-failure rollback intent. The final selected run above passed. Existing Mockito dynamic-agent/unchecked-test/deprecation warnings were not suppressed and did not fail the build.

## Limits and release implications

- These are in-process MVC/service tests, not live HTTP authentication, PostgreSQL privilege or persistence tests. They supply a synthetic authenticated principal; ES256 signature validation/anonymous security-filter behavior was not rerun and remains unchanged in source.
- JDBC/outbox/transaction manager are mocked. Real SQL/locking, commit/rollback atomicity, nonce reservation and worker delivery are not newly certified. The amended Docker-backed `TeamIntegrationTests` compiled but **was not executed**, respecting the no-Docker/database restriction; normal future CI must run it.
- Phase 15G's local disabled-admission mismatch is corrected. Actual hosted restricted-role behavior, Supabase configuration/permissions, RLS exposure, email and deployment readiness remain UNVERIFIED. No Auth SELECT grant is needed merely to reach the disabled rejection after this fix.
- Outbox maintenance can still inspect existing live jobs even when HTTP dispatch is disabled. This independent existing behavior and its recovery/permission requirements are unchanged.
- Previously packaged local JARs/native CI evidence predate this application change. A release must use a freshly built, successful current-commit CI artifact; no stale JAR, Docker image rebuild or hosted/native rerun is claimed here.

Focused static verification: source-order/interface-implementation checks, unchanged controller/security/outbox/migration/default-policy checks, changed-file secret scanning, report links/fences and `git diff --check`. No full Maven verification, network test suite or frontend checks were needed.

**Safe to commit: YES, scoped fix and tests.** Hosted readiness is not declared; future CI/integration evidence and separately authorized hosted read-only verification remain necessary.
