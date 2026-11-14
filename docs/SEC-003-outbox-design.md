# SEC-003 — transactional invitation outbox design

**Approved direction, implemented locally on `main` at baseline `28eab01`.**
The final sprint authorized V7, encrypted random-token outbox storage and the delivery
limits below. This document records the implementation contract; validation and known
limits are in [the implementation report](SEC-003-implementation-report.md).
No hosted migration, credential change, process restart, staging, commit or deployment
is authorized or claimed. Existing tracked files were clean; this design was untracked.

## 1. Confirmed pre-change behavior and compatibility boundary

- `backend/src/main/java/com/projectflow/backend/team/TeamService.java`: transactional `invite` authorizes OWNER/ADMIN,
  takes organization NO KEY UPDATE, validates membership/duplicates, generates a
  random 32-byte token, stores its SHA-256 hash, then calls `delivery.deliver` before
  commit. Revoke/accept/role management use the same organization-first coordination.
- `InvitationDelivery.java` / `ConfiguredInvitationDelivery.java`: development mode
  returns a loopback fragment link only under `dev & !prod & !production`; webhook
  mode synchronously POSTs `{to,subject,invitationUrl}` to fixed operator HTTPS
  configuration, Bearer authentication, no redirects, 5-second connect and 8-second
  request timeout. Non-2xx/network failures become sanitized 503 and roll back creation.
  A provider can nevertheless accept the email before a timeout/rollback.
- `TeamController.java` and V4: creation is 201 `{invitation,developmentLink}`;
  invitations expire after seven days. Acceptance requires a 43-character token,
  authenticated subject's verified email read from `auth.users`, valid inviter
  authority, no existing membership, and a locked, unused/unrevoked invitation.
- `frontend/src/lib/team-proxy.ts` allowlists that response and strips production
  links. `components/team-panel.tsx` currently announces “Invitation sent.”
- `InvitationDeliveryTests` enforce development gating. `TeamIntegrationTests` cover
  hashing, verified identity, authorization, atomic acceptance, revocation and delivery
  rollback. `LockOrderingIntegrationTests` establish the SEC-004 locking protocol.

Other backend classes named above live in the same `team/` directory. Also affected:
`backend/src/main/resources/application.properties`,
`backend/src/test/java/com/projectflow/backend/{TeamIntegrationTests,InvitationDeliveryTests,LockOrderingIntegrationTests}.java`,
`frontend/src/components/team-panel.tsx`, its existing tests, and deployment guidance
in `README.md`. V4 remains unchanged at
`backend/src/main/resources/db/migration/V4__organization_invitations.sql`; V1 defines
the organization/membership parents. `frontend/src/lib/team-proxy.ts` and
`frontend/src/lib/team.ts` are compatibility checkpoints, requiring no DTO extension.
`backend/pom.xml` confirms Spring Boot 4.1.2 / Java 25 and existing JDBC/Flyway,
Actuator and PostgreSQL Testcontainers support; no new crypto dependency is needed.

Keep those routes, item DTOs, pagination, 201 status, token format, hash-only invitation
row, acceptance rules and production `developmentLink:null`. Existing records are
not backfilled: their plaintext tokens cannot be recovered from hashes. No unapproved
resend endpoint, automatic token rotation or member-management change is included.

## 2. Token design decision

A reliable retry after process loss needs either the original token or the ability
to derive it. A hash alone cannot supply that capability.

| Alternative | Tradeoff |
| --- | --- |
| In-memory post-commit event/callback | Loses tokens/delivery after a crash; rejected |
| Generate a new random token on every retry | Invalidates possibly delivered links and breaks stable provider idempotency; rejected |
| Deterministic HMAC token from immutable invitation/job metadata and a separate derivation key | Avoids per-row recoverable ciphertext, but possession of that key reconstructs all applicable tokens, including terminal jobs; per-job erasure is lost, and random-token generation changes |
| Signed/self-contained tokens | Changes the current acceptance format/security model and still needs single-use/revocation state; unnecessary |
| External durable queue/provider-first delivery | Still needs atomic publication with the invitation, or a distributed commit protocol; does not remove the outbox problem |

**Recommend existing random tokens plus short-lived AES-256-GCM ciphertext.** This
introduces recoverable encrypted token storage under the approved direction. It
preserves token semantics and permits deletion of each job's ciphertext on completion.
Encryption does not make a compromised application/key holder harmless.

### Cryptographic envelope

- Generate the existing token with `SecureRandom`: 32 bytes, base64url unpadded =
  43 ASCII bytes. Preserve `TeamService.hash(token)` exactly. Never pass the token
  to SQL; only its hash, then encrypted bytes, may be bound parameters.
- Use JCE `AES/GCM/NoPadding`, a dedicated uniformly random 256-bit key and
  `GCMParameterSpec(128, nonce)` with a fresh random **12-byte** nonce. `doFinal`
  produces 43 ciphertext bytes plus a 16-byte tag = **59 bytes** for envelope v1.
- `key_id` is the full lowercase SHA-256 fingerprint of the raw random key (64 hex
  characters), an opaque version identifier, not the key. Validate each configured
  mapping against its fingerprint. The same material cannot be assigned a new alias
  to evade nonce uniqueness; a genuinely rotated key has a different ID. Human
  version labels remain secret-manager metadata. Never use a password-derived,
  Supabase/JWT/service-role, database or webhook key for this purpose. Keys must be
  unique per environment/database; all encryptors using one key share one nonce
  registry. Never copy a production encryption key into staging or an independent DB.
- Reserve `(key_id,nonce)` in the nonce registry **before encryption**, in a separate
  short transaction committed before entering the organization write transaction.
  `INSERT ... ON CONFLICT DO NOTHING RETURNING` must succeed;
  retry with a fresh nonce up to three times, otherwise rollback with sanitized 503.
  Keep the reservation even if later encryption/creation rolls back: aborted ciphertext
  can remain in WAL. Registry rows survive rollback and outbox deletion, preventing
  reuse across persisted, aborted and retained envelopes. Do not allocate a nonce
  through a nested transaction while holding an outer connection/organization lock.
  A prepared reservation is consume-once: never encrypt with it again, even after
  rollback. Any creation retry must restart admission and allocate another nonce.
- AAD is an explicitly versioned binary encoding, not Java serialization or arbitrary
  JSON: ASCII `ProjectFlow/invitation-outbox/v1` + NUL; one-byte envelope version;
  job/invitation/organization/creator UUIDs (16 bytes each, big-endian UUID longs);
  one-byte role (ADMIN=1, MEMBER=2); SHA-256 of exact normalized UTF-8 email (32 bytes);
  decoded token hash (32 bytes); invitation expiry and delivery deadline (each signed
  int64 UTC epoch seconds + int32 nanos); key ID (64 ASCII bytes); uint16-length-prefixed
  ASCII profile ID; 32-byte profile digest. Bound strings/lengths before allocation.
  Expiry/deadline use database-returned microsecond-precision timestamps.
- Profile digest = SHA-256 of versioned, length-prefixed UTF-8 canonical site origin,
  configured full webhook URI and payload version `1`. Profile IDs are immutable
  configuration versions. Payload v1 fixes the existing subject/body/link format.
  Never include the Bearer secret in the digest. A profile ID/digest mismatch pauses
  that profile; never silently send an old job to a changed destination/domain.
- Creation may insert the **hash-only** invitation first to obtain canonical expiry,
  then use the already-committed nonce reservation, encrypt and insert outbox.
  Encryption precedes persistence of any recoverable token material. Key/profile resolution is memory-only in that
  transaction: resolve remote secrets before entry, never under organization locks.
  Admission first verifies current actor/role with a short read, validates loaded
  configuration and reserves the nonce, then the write transaction repeats all
  authorization/duplicate checks under existing locks. Failed authorized attempts
  can leave harmless nonce-only reservations, including authorization changing after
  admission. Initially unauthorized requests must allocate none; final locked checks
  remain authoritative.
- Decrypt only after committed worker preflight, immediately before HTTP. Recompute
  the token hash and compare constant-time with the invitation hash. Validate the
  plaintext format and AEAD tag before constructing the URL. Authentication/payload
  failure is terminal; no HTTP, no fallback key guessing or plaintext fallback.
- Use redacting non-record envelope/token types; no Lombok/generated `toString` of
  payloads. Wipe owned byte arrays in `finally`. Java strings, HTTP serialization,
  heap copies and provider memory cannot be reliably erased: minimize lifetime,
  restrict heap dumps, and never claim forensic erasure from JVM/PostgreSQL/WAL/backups.

## 3. Exact V7 SQL

Implemented filename: `V7__invitation_delivery_outbox.sql`. Two new tables;
**no alteration of existing invitation/FK/role schemas**. No grants/RLS changes here.
`invitation_id` supplies organization, recipient and creator through the existing row;
none of those identity/email fields are duplicated in the outbox.

```sql
CREATE TABLE projectflow.invitation_outbox_nonces (
    key_id VARCHAR(64) NOT NULL CHECK (key_id ~ '^[0-9a-f]{64}$'),
    nonce BYTEA NOT NULL CHECK (octet_length(nonce) = 12),
    reserved_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (key_id, nonce)
);

CREATE TABLE projectflow.invitation_delivery_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invitation_id UUID NOT NULL UNIQUE
        REFERENCES projectflow.organization_invitations(id) ON DELETE CASCADE,
    state VARCHAR(12) NOT NULL DEFAULT 'PENDING'
        CHECK (state IN ('PENDING','LEASED','RETRY','SUCCEEDED','DEAD','CANCELLED','EXPIRED')),
    envelope_version SMALLINT NOT NULL DEFAULT 1 CHECK (envelope_version = 1),
    key_id VARCHAR(64) NOT NULL,
    nonce BYTEA NOT NULL,
    ciphertext BYTEA,
    delivery_profile_id VARCHAR(64) NOT NULL
        CHECK (delivery_profile_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    delivery_profile_digest BYTEA NOT NULL CHECK (octet_length(delivery_profile_digest) = 32),
    attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    lease_token UUID,
    lease_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    delivery_deadline TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    last_error_code VARCHAR(40)
        CHECK (last_error_code ~ '^[A-Z][A-Z0-9_]{0,39}$'),
    FOREIGN KEY (key_id, nonce)
        REFERENCES projectflow.invitation_outbox_nonces(key_id, nonce) ON DELETE RESTRICT,
    UNIQUE (key_id, nonce),
    CHECK (delivery_deadline > created_at
           AND delivery_deadline <= created_at + INTERVAL '24 hours'),
    CHECK (next_attempt_at >= created_at AND updated_at >= created_at),
    CHECK (state NOT IN ('PENDING','RETRY') OR next_attempt_at < delivery_deadline),
    CHECK (ciphertext IS NULL OR octet_length(ciphertext) = 59),
    CHECK ((state = 'LEASED' AND lease_token IS NOT NULL AND lease_until IS NOT NULL
             AND lease_until > updated_at)
        OR (state <> 'LEASED' AND lease_token IS NULL AND lease_until IS NULL)),
    CHECK ((state IN ('PENDING','RETRY','LEASED') AND ciphertext IS NOT NULL
             AND finished_at IS NULL)
        OR (state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED') AND ciphertext IS NULL
             AND finished_at IS NOT NULL AND finished_at >= created_at)),
    CHECK ((state = 'PENDING' AND attempt_count = 0)
        OR (state = 'RETRY' AND attempt_count BETWEEN 1 AND 7)
        OR (state = 'LEASED' AND attempt_count BETWEEN 1 AND 8)
        OR state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED'))
);

CREATE INDEX idx_invitation_outbox_due
    ON projectflow.invitation_delivery_outbox(next_attempt_at, id)
    WHERE state IN ('PENDING','RETRY');
CREATE INDEX idx_invitation_outbox_lease
    ON projectflow.invitation_delivery_outbox(lease_until, id)
    WHERE state = 'LEASED';
CREATE INDEX idx_invitation_outbox_deadline
    ON projectflow.invitation_delivery_outbox(delivery_deadline, id)
    WHERE state IN ('PENDING','RETRY','LEASED');
CREATE INDEX idx_invitation_outbox_retention
    ON projectflow.invitation_delivery_outbox(finished_at, id)
    WHERE state IN ('SUCCEEDED','DEAD','CANCELLED','EXPIRED');
CREATE INDEX idx_invitation_outbox_live_key
    ON projectflow.invitation_delivery_outbox(key_id, delivery_profile_id, id)
    WHERE state IN ('PENDING','RETRY','LEASED');
```

Set `created_at`, `updated_at`, `next_attempt_at` to the same DB timestamp at insert;
`delivery_deadline = least(invitation.expires_at, created_at + interval '24 hours')`.
The cross-table expiry bound is checked by the service, not an invalid cross-table
CHECK constraint. Nonce/key/profile/version/deadline and invitation delivery metadata
are immutable after insertion; no in-place rekey/edit endpoint is proposed.

### State machine and retention

| From | Allowed transition / reason |
| --- | --- |
| PENDING, RETRY | LEASED when due, capacity/key/profile available, attempts < 8 |
| LEASED | SUCCEEDED on provider 2xx; RETRY on recoverable failure/recovered lease if attempts < 8; DEAD on permanent failure/exhaustion |
| Any nonterminal | CANCELLED if revoked/accepted, inviter no longer eligible, or invitee already a member; EXPIRED if invitation expiry passed; DEAD at delivery deadline |
| Any terminal | No transition back; no automatic requeue/resend |

Every terminal UPDATE clears ciphertext and lease fields **in that same statement**,
sets `finished_at/updated_at`, and records at most an allowlisted error code. Key ID,
nonce and nonsecret metadata remain for audit/nonce FK. SUCCEEDED means provider
accepted the message, not inbox delivery. Retries reuse the identical token and job ID.
Database CHECKs enforce row invariants; state transitions/ownership are enforced by
conditional repository commands, not unrestricted entity saves or a history trigger.

- Revocation and successful acceptance cancel active jobs in their existing transaction,
  after locking the invitation. Keep their current errors and acceptance semantics.
- Worker preflight checks current inviter authority using acceptance's OWNER/ADMIN
  rules, including OWNER required for an ADMIN invitation. No client actor/role input.
  Demotion/removal is also detected lazily before dispatch; do not add an unrelated
  unbounded membership-cleanup scan. A sweeper settles abandoned/invalid jobs.
- Invitation deletion cascades its outbox row; organization deletion already cascades
  invitations. An in-flight worker may still hold a memory snapshot. CAS cannot
  recreate deleted rows; acceptance of any subsequently emailed link fails normally.
- Sweep at most 100 due terminalization/recovery rows per pass; cleanup at most 100
  terminal rows older than **30 days** per minute, ordered `(finished_at,id)` with
  SKIP LOCKED. Existing invitation history retention remains unchanged.
- Never automatically delete nonce reservations with outbox jobs. Retain a key's
  nonce ledger until that key is permanently destroyed and can never be reused,
  including restore/backup procedures. Then a controlled bounded purge may remove
  unreferenced ledger rows. Plan rotation before one million encryptions per key;
  alert on registry growth. This small metadata ledger is the explicit storage cost
  of nonce uniqueness beyond job retention. It contains no ciphertext/token/email.

## 4. Worker protocol and lock ordering

Defaults: poll every **2 seconds**, maximum **2 HTTP calls per instance**, claim only
as many jobs as already-reserved free executor slots, **90-second lease**, no heartbeat.
HTTP claiming requires both webhook mode and worker enablement. Use dedicated
bounded execution, not unbounded async tasks or startup fetch-all.
READ COMMITTED, DB clock for leases/schedules; no session/advisory locks. Worker
transactions use transaction-local `lock_timeout = '1s'`, `statement_timeout = '3s'`
and a 5-second Spring transaction timeout. A lock/statement timeout rolls back that
short transaction; never continue using an aborted transaction. Claims/recovery wait
until the next poll; failed preflight leaves its lease for recovery; failed ack does
likewise. Do not change shared API pool/session defaults. SKIP LOCKED skips row locks,
not every possible table/DDL lock, hence these bounds. All updates use state predicates.

### A. Claim and commit (outbox rows only)

Resolve available key IDs and matching profile IDs/digests in memory first. Skip
unknown-key/profile jobs without consuming attempts and alert; deadline sweep still
applies. SQL below uses named parameters bound by Spring JDBC, including a bounded
eligible-profile/key predicate built from configured values (never client input).

```sql
WITH t AS MATERIALIZED (SELECT clock_timestamp() AS ts), candidates AS (
    SELECT id
    FROM projectflow.invitation_delivery_outbox, t
    WHERE state IN ('PENDING','RETRY') AND attempt_count < 8
      AND next_attempt_at <= t.ts
      AND delivery_deadline > t.ts
      AND key_id IN (:available_key_ids)
      AND (delivery_profile_id, delivery_profile_digest)
          IN (:available_profile_pairs)
    ORDER BY next_attempt_at, id
    LIMIT :free_slots
    FOR UPDATE OF invitation_delivery_outbox SKIP LOCKED
)
UPDATE projectflow.invitation_delivery_outbox j
SET state = 'LEASED', attempt_count = j.attempt_count + 1,
    lease_token = :fresh_claim_uuid,
    lease_until = t.ts + INTERVAL '90 seconds',
    updated_at = t.ts
FROM candidates c, t WHERE j.id = c.id
RETURNING j.id, j.invitation_id, j.lease_token, j.lease_until;
```

Use a fresh random claim UUID per claim statement; `(job_id,lease_token)` is ownership
(the same UUID across a max-two-row batch is safe). Do not claim if eligibility lists
are empty. Spring expands scalar IN lists; generate bounded row-pair placeholders
for the profile predicate. Claim returns **no token/ciphertext** and commits immediately.
No organization/invitation locks are acquired while holding this claim transaction.

### B. Preflight and commit (no network)

From the claimed invitation ID, read its org without locking; then acquire, in order:
organization KEY SHARE -> creator membership SHARE if present -> invitation SHARE ->
outbox UPDATE. Recheck parent existence, scoped FK, current eligibility, ownership,
expiry, deadline and at least 15 seconds of remaining lease using DB time. Missing
creator membership cancels safely; no full progress/member materialization. Existing-
member detection mirrors creation's organization-membership/Auth-email join; the
worker needs only the existing required Auth id/email reads, never broad new grants. Never acquire an
organization lock inside an already-held outbox-only claim transaction.

This preserves SEC-004's organization-first protocol. Team writes already acquire
organization before invitation; cancellation then touches outbox last. Independent
lease recovery/ack/cleanup transactions lock only outbox rows and never subsequently
lock a parent. They may read parent metadata without row locks. No reverse lock chain.
Lost ownership returns without mutating the job. Insufficient remaining lease time
leaves it for lease recovery without sending; invitation invalidity uses the terminal
state mapping above. On validity, copy the minimal encrypted
payload plus immutable AAD/profile metadata and commit before decryption.

### C. Send outside all DB transactions

Worker orchestration is nontransactional; the separate HTTP transport bean enforces
`Propagation.NEVER` and tests assert no active transaction on invocation. Transaction
methods live in separate proxied beans or TransactionTemplate, not self-invocation.
Decrypt/verify, construct existing fragment URL, POST existing JSON/Bearer headers.
Add `Idempotency-Key: projectflow-invitation-<outbox UUID>`. Receiver should durably
accept then return 2xx and deduplicate that key/body for at least seven days. Without
receiver support, duplicates remain possible; exactly-once email is not promised.

Reuse a configured HttpClient: connect timeout 5 seconds, request deadline 8 seconds,
hard application cancellation at 10 seconds. Retain the original `sendAsync` future
and cancel the underlying exchange on deadline/shutdown; merely timing out a wrapper
future is insufficient. Discard response bodies, never log them. Disable redirects;
use fixed validated HTTPS profiles only, not a destination supplied in an API/job URL.
No remote key/secret-manager request is made while holding JDBC transactions.

Cancellation/revocation/deletion can race **after preflight** with HTTP. Eliminating
that window would reintroduce network-held locks. A stale email may arrive, but a
revoked/expired/ineligible invitation cannot be accepted. Immutable profiles and a
stable token/body keep duplicate sends consistent. Provider 2xx may also be followed
by a crash before acknowledgment: lease recovery sends again with the same key.

### D. Acknowledge or schedule retry

Sanitized error enum (never exception text): `HTTP_AUTH`, `HTTP_PERMANENT`,
`HTTP_RETRYABLE`, `RATE_LIMITED`, `TIMEOUT`, `IO_TEMPORARY`, `TLS_INVALID`,
`AEAD_INVALID`, `PAYLOAD_INVALID`, `KEY_UNAVAILABLE`, `PROFILE_UNAVAILABLE`,
`LEASE_EXPIRED`, `ATTEMPTS_EXHAUSTED`, `DELIVERY_DEADLINE`, `INVITATION_EXPIRED`,
`INVITATION_REVOKED`, `INVITATION_ACCEPTED`, `INVITER_INELIGIBLE`, `ALREADY_MEMBER`.

Use one DB timestamp per finalization statement (bind from a single clock CTE),
and update state, schedule, lease and payload atomically. For example:

```sql
WITH t AS (SELECT clock_timestamp() AS ts)
UPDATE projectflow.invitation_delivery_outbox j
SET state = 'SUCCEEDED', ciphertext = NULL,
    lease_token = NULL, lease_until = NULL,
    finished_at = t.ts, updated_at = t.ts, last_error_code = NULL
FROM t
WHERE j.id = :job_id AND j.state = 'LEASED'
  AND j.lease_token = :lease_token AND j.lease_until > t.ts;
```

Retry uses the same ownership predicate, clears lease fields, sets `state='RETRY'`,
`next_attempt_at=t.ts+:delay`, `updated_at=t.ts`, and keeps ciphertext; otherwise
terminalize with ciphertext NULL and finished_at. For recovery, select expired leases
`FOR UPDATE SKIP LOCKED LIMIT 100`, then condition each UPDATE on the selected
`id`, `state='LEASED'`, original lease_token and `lease_until <= t.ts`. Recovery is
the only ownership-expiry exception; an active/stale worker cannot use it as ack.
Maintenance expiry/cancellation commands condition on a nonterminal state and current
DB eligibility; terminal rows are immutable except deletion.

All completion commands require `id`, `state='LEASED'`, matching `lease_token` and
`lease_until > clock_timestamp()`. If zero rows match, the worker is stale: do not
acknowledge, restore ciphertext or resurrect a cancelled/deleted job. Log only a safe
stale-result counter. Database acknowledgment failure leaves the lease to recover;
never issue another HTTP call immediately in that catch path.

- Retry transport/connect/read timeouts, temporary I/O, HTTP 408/429 and 5xx.
  3xx is terminal (redirects never followed); other 4xx, TLS certificate/hostname
  validation errors, malformed payload and AEAD failures are terminal. HTTP 401/403
  also alert operator credentials/configuration; fix configuration before fresh invites.
- At most **8 claims** (not guaranteed eight HTTP calls: crashes can consume a claim).
  Failed claim number `n` uses equal jitter uniformly in `[b/2,b]`, with
  `b=min(1800 seconds,30 seconds * 2^(n-1))`. Persist next attempt from DB time;
  honor valid Retry-After on 429/503 up to one hour, never earlier than computed
  backoff. Do not schedule beyond deadline; use DEAD instead. No immediate retry loop.
- If key/profile disappears between claim and send, make no HTTP call. Retry after
  at least 60 seconds if budget/deadline permit; that rare claim counts. Missing keys
  normally skip claiming. AEAD corruption/wrong material is DEAD, not infinite retry.
- Maintenance selects due deadlines and expired LEASED rows in bounded
  `(delivery_deadline,id)` order with SKIP LOCKED. Increment is at claim, not recovery. After rechecking parent eligibility
  by nonlocking reads, settle invalid jobs, or RETRY with backoff; at attempt 8 use
  DEAD. Parent-changing transactions cancel after invitation locks, so concurrent
  cancellation wins or immediately replaces a scheduled retry; preflight rechecks.
- All expiry/deadline/attempt sweeps clear terminal payloads even when keys are absent.
  Maintenance runs independently of HTTP-worker enablement. Erasure/purge requires a
  functioning DB and maintenance process; downtime/overload can delay it, so alert
  on past-deadline nonterminal jobs. No hard wall-clock deletion guarantee is claimed.
- Shutdown stops polling/claiming first, allows in-flight work/ack up to 15 seconds,
  then cancels remaining HTTP exchanges. Leave unresolved leases to expire; do not
  release them early after ambiguous network outcomes. A 90-second lease exceeds
  the 10-second HTTP deadline plus normal acknowledgment overhead; monitor violations.

Observability: counters by bounded outcome/error enum, attempts and durations, queue
age, expired leases, DEAD jobs, missing key/profile counts and cleanup lag. Alert at
oldest eligible queued age >5 minutes, any crypto/configuration failure, increasing
DEAD/lease recovery and missed worker polling. Use job UUID for restricted correlation;
no email, body, invitation URL, ciphertext, token hash, key, SQL parameters or provider
response in logs/traces/metrics. No high-cardinality UUID/email metric labels. Expose aggregate worker/key/profile readiness only to operators through protected
metrics or read-only DB diagnostics; never expose secret configuration. Public health
continues to show no details.
Alert if webhook creation is enabled but no healthy worker is polling, including
intentionally disabled workers beyond the deployment pause window.

## 5. Application changes and API meaning

Implemented package `com.projectflow.backend.team.outbox`:

| Class/service | Responsibility |
| --- | --- |
| `InvitationOutboxConfiguration` | Validated immutable startup key/profile/configuration snapshot; no runtime secret-manager calls |
| `InvitationTokenCipher` | Versioned binary AAD, AES-GCM, redacted metadata, hash validation |
| `InvitationOutbox` | JDBC reservation/publish/claim/preflight/fenced finalization/recovery/retention; private worker transaction template |
| `InvitationOutboxWorker` | Scheduler, reserved executor slots, shutdown, sanitized logs and aggregate Micrometer measurements |
| `InvitationWebhookTransport`, `DeliveryOutcome` | HTTPS/Bearer/no-redirect provider integration, stable idempotency key, bounded outcomes |

`TeamService.invite` is a `Propagation.NEVER` facade (reject accidental callers
already inside a transaction): run preliminary authorization,
validate loaded configuration and commit a nonce reservation before entering its
explicit TransactionTemplate write transaction; authoritative authorization/locking/duplicate
checks repeat there, followed by atomic invitation/job insertion. The explicit template
avoids Spring self-invocation and does not need a second creation-service bean.
`ConfiguredInvitationDelivery` / `InvitationDelivery` now only format gated local
development links; they cannot send a webhook. Revoke/accept and expiry replacement
settle active jobs after the existing invitation lock. Scheduling is configured with
HTTP workers disabled by default. Database-free auth tests mock the outbox/worker.

Mode behavior:

- `disabled`: current sanitized creation 503, no invitation/outbox persisted.
- `development`: preserve dev/non-prod/loopback gates and intended one-time API link;
  hash-only invitation insert and pure local link formatting, no outbox or key needed.
- `webhook`: 201 still has `{invitation,developmentLink:null}`, now means **durably
  queued**, not webhook accepted or email delivered. A post-commit delivery failure
  cannot roll back membership/invitation history. Pre-commit configuration/encryption/
  outbox failures roll back invitation/outbox together and return
  `INVITATION_DELIVERY_UNAVAILABLE` (503); any precommitted nonce reservation remains.

Update `team-panel.tsx` notice to “Invitation created and queued for delivery.” and
button/help copy accordingly; preserve development notice. Existing proxy/parser and
API shapes remain unchanged. API clients must accept the documented asynchronous
semantic change. Do not label pending invitation state as delivery success.
No delivery-status response field/endpoint is added: operational failures are visible
to operators through protected metrics and sanitized warnings; a manager can revoke then create a fresh invite
using existing APIs. A DEAD job's existing pending invitation may block a duplicate
until revoke/expiry; do not silently revoke it or auto-resend. Manager-facing delivery
status/resend would be a separately approved API/UI extension.

## 6. Configuration, rotation, deployment and rollback

Exact environment names/defaults:

| Variable | Meaning |
| --- | --- |
| `INVITATION_OUTBOX_KEYS_JSON` | Secret-manager injection: mapping fingerprint key IDs to standard-base64 32-byte random keys; max 8 loaded versions |
| `INVITATION_OUTBOX_ACTIVE_KEY_ID` | Current encryption key fingerprint; must exist in that map in webhook mode |
| `INVITATION_DELIVERY_PROFILE_ID` | Immutable profile ID for current existing SITE_URL/WEBHOOK_URL/WEBHOOK_SECRET settings |
| `INVITATION_DELIVERY_PREVIOUS_PROFILES_JSON` | Optional max-7 prior IDs with siteUrl, webhookUrl and `secretEnv` references restricted to INVITATION_WEBHOOK_SECRET-prefixed names; no inline secrets; retain profiles while jobs use them |
| `INVITATION_OUTBOX_WORKER_ENABLED` | false by default; explicit true on worker instances only |
| `INVITATION_OUTBOX_POLL_MS` / `INVITATION_OUTBOX_CONCURRENCY` | 2000 / 2; validate 1000–60000 ms and 1–8 slots; lease/network/retry/retention constants above fixed in v1 |

Existing delivery mode/site URL/webhook URL/webhook secret variables remain supported.
Key/profile identifiers, expected digests and secret references are not client fields.
Load secrets once at startup. Rotation requires coordinated new process instances;
there is no hot reload endpoint. In webhook mode, invalid/missing **active** key/profile fails startup;
a lost runtime active key makes creation fail closed with 503. A missing historical
read key pauses only its jobs and alerts; no alternate key guesses. Other modes do
not require an encryption key. Worker disabled is a deliberate durable-queue pause,
not a synchronous fallback; configure alerts before accepting production traffic.

Generate a key using `openssl rand -base64 32` in a trusted secret-management workflow;
never paste generated output into source, test fixtures, tickets, this document or
shell command arguments. Compute the fingerprint in that secure workflow. Store keys
outside the database and away from database backups, ideally under secret-manager
version access controls. API enqueue and worker decrypt processes require access;
restrict worker egress, heap dumps, deployment/debug logs and operator access.
Explicitly redact key-ring properties in any Actuator/config diagnostics; parsing/
binding failures must discard causes/input values rather than echo secret JSON.
Envelope/key classes and health output must never serialize key material.

Rotation: distribute new B to all intended API/worker instances while retaining A;
validate fingerprints/profile digests, then change active key to B. New jobs use B,
existing jobs drain with A. Do not re-encrypt in flight or relabel a key ID. Retire A
from decryption only when no live job references it and the approved restore/key
retention window permits it (at least the seven-day invitation lifetime for recovery
planning). Permanently destroy old material before purging its unreferenced nonce
registry; never reuse key bytes/IDs after a registry loss. Monthly or one-million-use
rotation is the initial operational target, subject to observed volume.

If a key is lost, restore it from the controlled secret store; otherwise cancel jobs
and revoke their still-valid invitations using an audited, organization-first bounded
operator procedure, then managers create new invitations. Never reconstruct plaintext
from hashes. For compromise, rotating encryption alone does **not** invalidate links:
revoke all affected unexpired, unused invitations, including SUCCEEDED-job records,
and cancel associated live jobs. Review backups and access logs. Terminal metadata
retention exceeds the seven-day token lifetime, supporting this investigation.
Ciphertext erasure is logical; backups/WAL may retain it until their retention expires.

Deployment order:

1. Approve this design, provider idempotency behavior, key/nonce retention and 201 meaning.
   Provision secret/profile versions and receiver support; verify runtime/migration role
   privileges through the separate SEC-001 process, without speculative grants.
2. Apply additive V7 through the authorized migration operator in a controlled window;
   first test on disposable PostgreSQL. Application/runtime needs only required DML;
   no pgcrypto extension, database encryption key or elevated DDL runtime privilege.
3. Pause webhook invitation creation traffic and drain old binaries before enabling
   enqueue code. Ordinary rolling overlap would preserve old synchronous/lock-held
   delivery on old instances and is not an SEC-003-complete deployment.
4. Deploy enqueue/cancellation code with workers disabled; verify rollback/queue health
   using an authorized nonproduction tenant. Enable a worker, then scale out and
   resume creation with queue alerts. Ship the truthful frontend wording together.
5. Existing invitations still accept normally. Never synthesize outbox jobs for V4
   history or replay previously sent emails. Document legacy ambiguous-delivery cases.

Rollback: disable workers/creation, let in-flight HTTP settle or leases expire; keep
keys and V7 tables. Prefer a forward fix. Blind rollback to old binaries can send
synchronously while stranded queued jobs remain and lacks transactional cancellation.
Before any binary downgrade, explicitly cancel pending jobs (erasing payloads), decide
whether to revoke their invitations, and audit outcomes under the normal lock order.
Do not DROP tables, reverse V7, restore a key with a reset nonce registry, or treat
restored backups as an instruction to resend. Disaster restores start workers OFF,
reconcile deadlines/provider idempotency and restore matching nonce/key versions
for decryption, but activate a **fresh** encryption key after any point-in-time
restore (post-backup reservations may be missing). Never resend expired invitations from old backups.

## 7. Implementation test plan (isolated PostgreSQL only)

Use fresh Testcontainers PostgreSQL 17, locally emulated auth identity rows, fake
transport/loopback TLS receiver and generated ephemeral test keys/certificates. Use
a test-only truststore, never a production TLS verification bypass, external DB
override or Supabase.
Use barriers, controllable scheduling/backoff randomness, DB-clock-aligned deadlines
and recorded transaction activity, not sleep-based timing assumptions.

| Area | Required assertions |
| --- | --- |
| Atomic enqueue | invitation + job commit together; failures after insert/encryption roll both back while the precommitted nonce reservation survives; concurrent duplicates create one pending invite/job; unavailable active key has no DB side effects; initially unauthorized requests reserve no nonce; revocation during admission leaves no invitation/job |
| Claiming | two instances SKIP LOCKED disjoint rows; limit never exceeds free slots; stable due ordering; no unbounded query; attempt cap and fresh ownership tokens; different org jobs cannot expose each other's data |
| Locks/HTTP | actual transport sees no active Spring transaction; stalled fake HTTP does not hold organization/invitation locks; concurrent role/removal/revoke/accept paths retain SEC-004 ordering and atomic effects |
| Crash/recovery | crash after claim, before send, during send, and after provider 2xx before ack; expired lease recoverable; stale worker ack/failure cannot overwrite a new owner, cancellation or deletion; lease attempt 8 is terminal |
| Delivery/idempotency | unchanged body/fragment/Bearer/no redirects; same ID/body on all retries; fake receiver sends once with idempotency and may send twice without it; SUCCEEDED means accepted only |
| Retry/limits | 408/429/5xx/I/O retry; other 4xx/3xx/TLS permanent; bounded jitter/Retry-After; malformed headers sanitized; deadline/max attempts settle; timeout truly cancels the underlying HTTP exchange; graceful shutdown recovery |
| Cancellation | expired/revoked/accepted/ineligible-inviter/existing-member jobs do not dispatch; in-flight cancellation cannot resurrect or accept a revoked link; org/invitation cascade deletion safe; expired/dead payload erased without needing a key |
| Crypto | roundtrip and 59-byte format; random token/hash unchanged; no plaintext bound SQL; nonce conflict rerolls/fails bounded; reservations survive rollback/job purge, including a simulated aborted ciphertext; tamper each AAD field/tag/ciphertext -> no HTTP; wrong key/fingerprint mismatch; missing historical key pauses jobs |
| Rotation/retention | A jobs finish after B active; unknown profile/digest never changes destination; same raw key cannot be re-aliased; terminal ciphertext/lease erasure atomic; 30-day bounded purge leaves ledger; backup/ledger-loss procedure requires fresh encryption key |
| Exposure/API | logs/exceptions/traces/toString/SQL diagnostics/provider responses contain no test token/URL/key/ciphertext; production JSON keeps null developmentLink and unchanged DTOs; dev link gates preserved; webhook 201 represents queued; frontend wording honest |
| Regression | all existing invitation/Auth/tenant/last-owner/pagination/concurrency tests, plus full backend/frontend suites, types/lint/build/whitespace; no migration execution outside disposable fixtures |

Replace the injected-delivery-failure rollback portion of
`failedDeliveryRollsBackAndMissingProfilesDoNotConsumeInvitations`:
failed **enqueue** still rolls back; failed **post-commit HTTP** leaves a valid durable
job/invitation for retry or DEAD. Keep profile/acceptance rollback assertions. Extend
`InvitationDeliveryTests`, Team browser/unit tests and new outbox integration/crypto/
worker tests; do not preserve a test expectation that encodes the SEC-003 defect.

## 8. Approved decisions and implementation refinements

The final implementation sprint approved both tables and persistent nonce reservations,
random-token AES-256-GCM with dedicated versioned keys, eight claims / 24-hour deadline /
90-second leases / 30-day terminal retention, and unchanged 201 JSON with queued meaning.
No intermediate approval is required for local implementation/testing. Hosted migration,
provider provisioning, key provisioning and deployment remain separate operator actions.

Review refinements, with no change to those approved guarantees:

- One MATERIALIZED DB-clock CTE per claim/finalization avoids evaluating ownership and
  timestamps against different instants. Test lease expiry changes ownership timestamps
  only, preserving authenticated metadata and schema checks.
- Reservation allocation commits before the creation TransactionTemplate; no outer
  transaction is allowed. Only encryption/outbox persistence failures are mapped to
  sanitized delivery 503; authorization/conflict behavior remains intact.
- Configuration is a validated startup snapshot, not a secret reload API. Rotate by
  distributing keys/profiles and starting replacement instances in the stated order.
- Maintenance selects at most 100 deadline/expired-lease rows per minute and purges at
  most 100 old terminal rows. Other invalidity is caught on preflight or immediately by
  revoke/accept/replacement. Missing-key jobs remain encrypted until their deadline,
  then are erased without decrypting. There is no unbounded invalidity scan.
- Final audit: webhook payload v1 uses fixed JSON field order (`to`, `subject`,
  `invitationUrl`) rather than unordered Map.of iteration, preserving raw-body
  idempotency across JVM failover. The TLS regression checks exact bytes.
- Final audit: queue state/age/unavailable metrics come from one SQL snapshot, and
  absent state gauges reset to zero. This prevents inconsistent availability counts
  under concurrent changes and stale alerts after transitions or cleanup.
- Metrics are recorded in Micrometer; public HTTP exposure remains health-only with
  no details. Operators use sanitized warnings, a protected exporter they provision,
  or the aggregate read-only SQL in the runbook. No public delivery-status endpoint.

Technical basis: Java requires a unique IV per GCM encryption under a key and
authenticates AAD before ciphertext; the envelope/nonce ledger applies those rules.
PostgreSQL documents SKIP LOCKED for queue consumers, with an inconsistent view
that is unsuitable for general reads; it is used only for independent job claims.
See [JDK 25 Cipher/AAD and GCM requirements](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/javax/crypto/Cipher.html),
[PostgreSQL 17 SELECT/SKIP LOCKED](https://www.postgresql.org/docs/17/sql-select.html).
