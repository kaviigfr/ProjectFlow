# SEC-003 implementation report

Implemented locally on `main`, baseline and final HEAD `28eab01`, 2026-11-13
(Asia/Colombo). Nothing staged, committed, pushed or deployed. No hosted Supabase,
shared database, real key provisioning, existing process restart or role/credential
change. PostgreSQL migrations ran only in newly created disposable local containers.
A read-only process check found no existing Java process; no process was stopped.

## Functionality and schema

Webhook invitation creation now commits the invitation and encrypted outbox job
atomically, returning the existing HTTP 201 `{invitation,developmentLink:null}`.
That response means **queued**, not delivered. Local development retains its gated,
one-time fragment link and hash-only storage. Disabled mode fails closed. Tenant,
role, verified-email, seven-day invitation lifetime, acceptance, pagination and
SEC-004 lock ordering remain intact. The UI uses truthful queued wording.

V7 adds two tables only: `projectflow.invitation_outbox_nonces` (persistent per-key
12-byte nonce reservations), and `projectflow.invitation_delivery_outbox` (one job
per invitation, cascading parent FK, seven states, attempt/schedule/lease/deadline
metadata, versioned encrypted envelope and immutable delivery profile). CHECKs enforce
lease-state/nullability, payload erasure and terminal timestamps; conditional updates
enforce lease ownership, and unique constraints
prevent nonce/job reuse. Partial indexes cover pending work, lease expiry, deadlines,
retention and live key/profile lookups. No V1–V6 migration changed and no existing
invitation is backfilled. Exact SQL in the design matches the migration byte for byte.

Creation checks authorization before separately committing a nonce reservation, then
rechecks authorization/conflicts under the existing organization lock. Invitation/job
insertions share one explicit creation transaction. Reservations intentionally survive
failed business requests; a consume-once wrapper prevents accidental reuse. A NEVER
boundary rejects callers already inside another transaction. Revoke/accept and expired
invitation replacement erase active outbox payloads in their existing transactions.

## Encryption and keys

AES-256-GCM uses dedicated secret-injected 32-byte keys, fingerprint version IDs,
random unique 96-bit nonces and 128-bit authentication tags. Envelope v1 encrypts the
existing 43-byte random token into 59 bytes. Binary AAD binds job, invitation,
organization, creator, role, normalized recipient digest, token hash, expiry, deadline,
key version and immutable destination profile. No plaintext token is a SQL parameter.
Decrypt only after committed preflight immediately before delivery; validate format,
tag and token hash. Terminal updates atomically NULL ciphertext. Owned byte buffers
are wiped where feasible; Java strings and WAL/backups cannot be forensically erased.

Webhook startup rejects missing/invalid active keys or destinations with sanitized
errors and no parsing causes. Historical key/profile unavailability pauses applicable
jobs; deadline cleanup works without decryption. Rotation distributes B plus A,
activates B for new jobs, then drains A. Keys and registry must stay paired across
recovery; restored databases require a fresh active encryption key. No real key is
tracked. Tests generate ephemeral random keys and a temporary local TLS certificate.

## Worker and operations

Multi-instance claims use READ COMMITTED, SKIP LOCKED and atomic attempt/lease updates.
The worker reserves free executor slots before claiming (default two per instance),
then commits. Preflight locks organization KEY SHARE, creator membership SHARE,
invitation SHARE, then outbox UPDATE. It checks authorization validity, acceptance,
revocation, membership, expiry/deadline and at least 15 seconds remaining on the lease.

HTTP runs outside all transactions/organization locks. The transport explicitly rejects
active transactions. It preserves HTTPS/Bearer/JSON/fragment URLs, discards bodies,
disables redirects and sends `Idempotency-Key: projectflow-invitation-<job UUID>`.
Connect/request/hard timeouts are 5/8/10 seconds. It cancels the underlying future on
timeout/interruption/shutdown. Network timeouts/I/O, 408/429 and 5xx retry; other
4xx/3xx and TLS validation failures terminate. Crypto failures never reach HTTP.

At most eight claims, a 90-second lease, equal-jitter exponential backoff capped at
30 minutes, and bounded Retry-After up to one hour; schedules stop by the earlier of
24 hours or invitation expiry. Acknowledgments require matching job/claim UUID and
an unexpired lease. Crashes recover through bounded maintenance; stale workers cannot
overwrite newer leases or terminal cancellation. A provider success before lost ack
may be delivered again with the same token/key. Shutdown stops claiming, drains up
to 15 seconds, cancels outstanding HTTP and leaves unresolved leases for recovery.

Maintenance runs every minute, including with HTTP workers disabled: at most 100
deadline/recovery rows and 100 terminal rows older than 30 days per pass. Nonce ledger
rows remain until permanent key retirement. Fixed-code warnings and aggregate
Micrometer metrics expose failures without token/email/URL/key/ciphertext/provider
text. Public HTTP management remains health-only, with no details. Protected metrics
export and alert routing require operator provisioning; the runbook also provides
read-only aggregate SQL. No delivery-status/resend API was added.

## Executed validation

| Check | Final result |
| --- | --- |
| Full backend `./mvnw -B -ntp verify` | **188 tests; 0 failures, 0 errors, 0 skipped; executable JAR built** |
| New PostgreSQL outbox integration tests | 19 passed |
| New crypto/configuration tests | 6 passed |
| New local HTTPS transport tests | 5 passed |
| Existing SEC-004 lock regressions | 5 passed, including deterministic legacy deadlock reproduction |
| Full frontend `node --test --test-concurrency=1 tests/*.test.mjs` | **142 passed; 0 failed/skipped** |
| `npm run lint` | Passed |
| `npx tsc --noEmit` | Passed |
| Production frontend build | Passed with blank Supabase configuration and loopback API |
| `node scripts/verify-production-headers.mjs` | 8 actual route/redirect/error/API/static responses passed |
| `git diff --check` and whitespace check of new files | Passed |

Outbox tests cover atomic enqueue/rollback, nonce persistence/uniqueness/consume-once,
production response compatibility, unauthorized/foreign-tenant operations, concurrent
claims and locked-row skipping, expired lease fencing, retry exhaustion/permanent
failure, simulated crash after provider success, stable ID/token across duplicate
requests, revoke/accept/expiry/demotion, cancellation racing HTTP success, corruption,
old-key drain/missing-key pause, deadline erasure, retention, deletion, redacted logs/
metadata and absence of HTTP transactions or held organization locks. Crypto tests
tamper every AAD field/tag/nonce and reject wrong/missing keys. Local TLS tests exercise
real payload/headers, no redirects, retry categories, trusted/untrusted certificates,
timeout/cancellation and transaction refusal. Existing authorization/Auth, pagination,
collaboration, sprint and browser security suites also passed.

Initial compile/import and lease-fixture timestamp errors were corrected. There are
no remaining test failures. Nonblocking existing/toolchain warnings include Mockito
self-attachment, Maven optional repository metadata 401s, Jackson deprecations and
Node module-type detection. No dependency/security scan result beyond the requested
checks is claimed; SEC-006 CI workflow and scanner tools are unchanged.

## Changed files and diff

Production backend:

- `backend/src/main/resources/db/migration/V7__invitation_delivery_outbox.sql` (new).
- `backend/src/main/java/com/projectflow/backend/team/outbox/InvitationOutboxConfiguration.java` (new).
- `backend/src/main/java/com/projectflow/backend/team/outbox/InvitationTokenCipher.java` (new).
- `backend/src/main/java/com/projectflow/backend/team/outbox/InvitationOutbox.java` (new).
- `backend/src/main/java/com/projectflow/backend/team/outbox/InvitationOutboxWorker.java` (new).
- `backend/src/main/java/com/projectflow/backend/team/outbox/InvitationWebhookTransport.java` (new).
- `backend/src/main/java/com/projectflow/backend/team/outbox/DeliveryOutcome.java` (new).
- `backend/src/main/java/com/projectflow/backend/team/TeamService.java`.
- `backend/src/main/java/com/projectflow/backend/team/ConfiguredInvitationDelivery.java`.
- `backend/src/main/java/com/projectflow/backend/team/InvitationDelivery.java`.
- `backend/src/main/resources/application.properties`.

Tests:

- `backend/src/test/java/com/projectflow/backend/InvitationOutboxIntegrationTests.java` (new).
- `backend/src/test/java/com/projectflow/backend/team/outbox/InvitationCryptographyTests.java` (new).
- `backend/src/test/java/com/projectflow/backend/team/outbox/InvitationWebhookTransportTests.java` (new).
- `backend/src/test/java/com/projectflow/backend/{TeamIntegrationTests,BackendApplicationTests,Es256AuthenticationTests}.java`.
- `frontend/tests/team-interaction.test.mjs`.

UI/documentation:

- `frontend/src/components/team-panel.tsx`.
- `backend/README.md`, `frontend/README.md`.
- `docs/PHASE-13-security-hardening.md`.
- `docs/SEC-003-outbox-design.md` (pre-existing untracked draft, updated).
- `docs/SEC-003-implementation-report.md` (new).

The working tree contains **24 affected files: 12 modified tracked files and 12
untracked files**, all unstaged. The tracked diff is **188 insertions / 42 deletions**;
the new migration, implementation, tests and SEC-003 documents are additional files.
V7, the new package,
new tests and these two SEC-003 documents are untracked until the user stages them.
No changes to authentication configuration, SEC-002 wire contracts, SEC-004 service
lock modes, SEC-005 header implementation or SEC-006 CI configuration were needed.

## Manual verification and deployment prerequisites

1. Use a separate disposable local checkout/DB, with no existing backend watcher on
   its target/classes. Do not reuse hosted/shared credentials or restart existing
   processes. With Docker available, run the test commands above; fixtures emulate
   `auth.users` and cannot send real mail. The new outbox integration fixture does
   not support an external database override.
2. For manual webhook testing, provision ephemeral dedicated keys, profile version
   and a local HTTPS recording receiver using a trusted test certificate. Configure
   `INVITATION_DELIVERY_MODE=webhook`, site/webhook URL and Bearer secret, key-ring
   JSON/active fingerprint and profile ID per the backend runbook. Keep workers OFF.
   Start only the new isolated app against the disposable DB; verify V7 and invite
   as a fixture OWNER. Expect 201/null developmentLink and one PENDING job, no HTTP.
3. Enable workers only in newly started isolated instances. Confirm the receiver
   gets the existing payload and stable idempotency header, state becomes SUCCEEDED
   and ciphertext becomes NULL. Return 503/429 to check scheduled retry; return 401
   to check DEAD/erasure and sanitized operator warnings. Never print secret payloads.
4. In the isolated fixture, interrupt a test worker after receiver acceptance before
   ack, let its lease expire, and restart that test worker. Verify duplicate requests
   use the same idempotency key. Test receiver deduplication separately; provider
   support is not asserted for the real integration. Revoke pending invitations and
   confirm cancellation/erasure and rejected acceptance.
5. Follow the coordinated deployment/rotation/rollback runbook in `backend/README.md`.
   Verify effective ACL/default privileges for both new tables: browser anon/authenticated
   roles must not gain access, and runtime access must be scoped to required backend
   DML. SEC-001 runtime-role least privilege is still a separate unresolved review.
   Provision keys/profile versions, provider deduplication, protected metric export,
   alerts and backup/key recovery before enabling creation. Drain old synchronous
   binaries; deploy V7/enqueue with workers OFF, verify, then enable workers and traffic.

## Remaining risks and rollback limits

At-least-once delivery requires receiver deduplication to prevent duplicate email;
a stalled process can outlive its lease, and fencing protects DB outcomes, not an
already-started remote side effect. Revocation/expiry/deletion can race after committed
preflight, so an unusable link may still be mailed. A lost key prevents pending sends;
a compromised key/application can expose recoverable tokens until erasure, and rotating
a key alone does not revoke links. WAL/backups may retain erased ciphertext. Bounded
maintenance may lag during downtime/backlogs; nonce reservations intentionally grow.
No manager-facing delivery status means operators must investigate and managers may
need to revoke/recreate a DEAD pending invitation. These are explicit design tradeoffs.

Do not drop/reverse V7 or blindly downgrade binaries with live jobs. Pause creation and
claiming, settle in-flight work, keep keys/tables, cancel/erase jobs under normal lock
ordering and decide whether to revoke associated invitations before any downgrade.
Prefer a forward fix. Hosted migration/deployment and real provider/key/alert setup
remain pending operator actions; no additional design approval blocks the local work.


## Final pre-commit audit — 2026-11-14 (Asia/Colombo)

Verdict: **PASS for local commit**. Reviewed all 24 modified/untracked files,
including V7 and its matching documented SQL, encryption/AAD/key/profile handling,
nonce uniqueness and consume-once reservations, transaction/lock ordering, worker
capacity/claiming/fencing/recovery, retry/deadline limits, cancellation/terminal erasure,
API/tenant authorization, UI wording, tests and deployment/rollback documentation.
No remaining blocking source defect was confirmed. This is not hosted deployment
approval or verification of SEC-001 privileges.

Corrections during audit:

- Replaced `Map.of` webhook payload construction with insertion-ordered JSON fields.
  Map.of iteration order can differ across JVMs, breaking raw-body receiver idempotency
  after failover despite the same job ID and semantic values. The real TLS transport
  regression now checks the exact v1 JSON order.
- Reset state gauges absent from the latest summary to zero; previously a completed
  transition or purge could leave stale counts indefinitely.
- Compute state counts, oldest live age and unavailable key/profile counts in one SQL
  snapshot. Previously separate READ COMMITTED count queries could disagree during
  concurrent enqueue/ack changes, even producing negative unavailable counts. A new
  PostgreSQL regression exercises gauge clearing, unknown profiles, disabled/keyless
  configuration and empty queues.
- Clarified SQL ownership enforcement and the implementation refinements in the design.

Fresh checks: full Maven verify **188 passed / 0 failed / 0 errors / 0 skipped**,
including 19 outbox integration, 6 crypto/configuration, 5 real local TLS transport
and all existing Auth/tenant/SEC-004 regressions; full frontend **142 passed / 0 failed /
0 skipped**; TypeScript, ESLint and changed/new-file whitespace checks passed.
The earlier production build and eight actual security-header response checks remain
recorded above; unchanged frontend production code was not rebuilt during this audit.

The first in-place audit test run stalled in Spring's classpath reader on the ignored
pre-existing artifact `backend/target/classes/com/projectflow/backend/pagination/Page 2.class`.
Only that audit-created test JVM was terminated. No artifact was deleted and no
existing service was stopped/restarted. Full verification succeeded from a fresh
`/tmp/projectflow-sec003-audit-d00oou8z/backend` source copy, with newly created local
PostgreSQL containers and no target artifacts or external DB override. No generated
artifact or secret was added to the Git changes.

Remaining risks are the documented receiver deduplication requirement, in-flight
cancellation race, logical erasure/backups, key custody/recovery, bounded cleanup/nonce
ledger growth, and pending deployed ACL/runtime-role/provider/exporter/alert verification.
No hosted service was accessed, and no staging, commit, push or deployment occurred.
`main` and HEAD remain `28eab01`; all 12 modified tracked and 12 untracked files remain
unstaged. The complete file inventory above is unchanged by the audit.
