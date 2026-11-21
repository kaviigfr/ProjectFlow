# Isolated messaging V10 activation — 2026-11-19

**Activation complete; member-level live UI acceptance remains pending.** V10 is
applied and isolated application instances are running the upgraded source. This
is not a production deployment or a claim of complete end-to-end acceptance.

## Ownership and scope

Verified Compose project/owner labels: `pfchat-local-v1`; PostgreSQL 17.11 at
`127.0.0.1:56432/pf_chat_local`, using only its separate persistent volume. Schema
owner is `pf_chat_migration`; genuine Auth table owner is `pf_chat_auth`, with RLS
enabled. Runtime remains `pf_chat_runtime`; runtime Flyway remains disabled.
Issuer/JWKS, ES256 and `authenticated` audience settings remain unchanged.

Original 3000/8080 listener PIDs and all pre-existing Docker container, mount,
network and volume metadata matched baseline after activation. No original or
hosted database commands, Auth resets, secret regeneration, public-release
worktree operations, commits or pushes were performed.

## Backup and restore rehearsal

Complete custom-format database backup: 190,425 bytes. Separate role/ACL prerequisite
dump was also retained privately. Backup and sensitive supporting files are outside
Git with owner-only permissions under:

`~/.local/share/projectflow/pfchat-local-v1/backups/isolated-20261119-152718/`

Database archive: `isolated-20261119-152718.dump`.

`pg_restore --list` succeeded. A new PostgreSQL 17.11 container with no network or
published ports restored the roles and entire database, including ownership/ACLs,
Auth records, sessions, application records and Flyway history. Counts and
deterministic row fingerprints matched for **all 45 existing tables**. Source
fingerprints remained stable throughout backup/rehearsal. The exact labelled
tmpfs-only rehearsal container was subsequently stopped/removed; no persistent
volume was removed. The durable backup remains available.

## Migration and integrity

- V8 checksum: `-179899615`; V9: `-218219053` — unchanged.
- V10 checksum: **`-1846814250`**; SHA-256:
  `828b7ae21e4c1603e7800d5d83f1456a69472ca4ca34dc2c286e746119c8a2b2`.
- Exactly one migration applied: V10. All V1–V10 entries succeeded; explicit
  Flyway validation succeeded. No repair, clean, baseline or checksum override.
- No table drops or existing-row deletion. Reviewed constraint replacements,
  additive fields, deterministic backfills and General insertion only.
- Every pre-existing row in every original table matched its pre-migration
  fingerprint immediately after migration, projecting original columns and
  excluding only the intentional new General/history rows.
- Post-smoke application fingerprints still matched. Normal genuine sign-ins
  added/updated expected Auth session/audit activity, not application records.
- All application constraints validated; all application table ownership remained
  with the migration role.

| Record | Before | After |
| --- | ---: | ---: |
| Auth users / linked application profiles | 4 / 4 | 4 / 4 |
| Organizations | 2 | 2 |
| Organization memberships | 4 | 4 |
| Conversations | 1 | 3 |
| Messages | 4 | 4 |
| Conversation participants | 2 | 2 |
| Successful versioned migrations | 9 | 10 |

Two additional conversations are the intended General channels, one per
organization; no conversations/messages were deleted. All four Auth users remain
verified and all profiles remain linked to genuine Auth identities.

## Runtime privileges

Granted only SELECT/INSERT/UPDATE/DELETE on `chat_reactions` and `chat_mentions`.
No broad/future grant or Auth permission change. Verified permitted new-table DML
and denial of extra TRUNCATE/REFERENCES/TRIGGER/grant-option rights via metadata;
zero-row DML probes ran inside a rollback-only transaction. Runtime retains no
schema CREATE, elevated flags, broad Auth access or Flyway history access. Auth
lookup remains limited to `id`, `email`, `email_confirmed_at`. This Auth-only stack has no PostgreSQL `anon`/`authenticated` browser roles or
PostgREST data API; browser-role probes are therefore not applicable here. PUBLIC
has no new-table grants. Disposable restricted-role regression fixtures separately
verify browser-role denial when those roles exist.

New explicit activation launcher: `infra/team-chat-local/ActivateMessagingV10.java`.
It rejects other endpoints/roles, requires successful V1–V9 and exact reviewed
checksums, requires the source V1–V10 inventory, targets only V10, then validates.
It is intentionally one-shot and must not be rerun after successful activation.
`grants-messaging-v10.sql` records the narrowly scoped grants. The original V9
launcher/grants files remain unchanged for historical reproducibility.

## Services and tests

Only the ownership-verified isolated frontend/backend process groups were gracefully
stopped and replaced. New source was compiled offline in a separate copy; no active
environment file was overwritten. New private application workspace is
`apps-messaging-v10-*` under the existing private isolated environment directory;
`apps-manifest.json` records exact current PIDs and paths. Old application copies
remain intact. PostgreSQL, Auth, Kong and Mailpit were not restarted.

- Backend `/actuator/health`, frontend login, Mailpit and Auth/JWKS: HTTP 200.
  Kong Auth health requires its existing public API-key header; the initial
  headerless 401 was a probe error, not a service failure.
- Two existing privately stored test accounts signed in normally. Confirmation,
  genuine ES256 signature/issuer/audience, backend identity and profile linkage
  passed. No accounts/profiles were created or passwords changed.
- Missing/invalid JWT: 401. Anonymous frontend identity proxy: 401.
- Those two older automated test accounts currently have **zero organization
  memberships**. Four real-identity/organization outsider probes rejected list,
  capability and SSE access with 404. No memberships were added to force a pass.
- Authorized live history, channel actions, member SSE and browser notifications
  therefore remain **UNVERIFIED on this running instance** until an existing
  organization-member account signs in manually. Database message preservation
  and disposable-fixture integration coverage are independently verified.
- Post-activation regression command, using only disposable PostgreSQL fixtures:

  ```sh
  ./mvnw -o -B -ntp -Dtest=ChatIntegrationTests,ChatMigrationIntegrationTests,DatabasePrivilegeIntegrationTests test
  ```

  **28 passed**, zero failures/errors/skips, approximately 27 seconds. Includes
  channel/message authorization, real backend SSE, retries, notifications, migration
  preservation and restricted-role checks. No claim of live member acceptance is
  inferred from those fixtures.
- Two negative launcher checks passed: the original database endpoint and runtime
  role are rejected before any connection. Changed activation source/docs passed
  a redacted Gitleaks scan. No full-history or broad security scan is claimed.

Private sanitized evidence is in `/tmp/pfchat-v10-activation/`: backup, migration,
restart, integrity and smoke result JSON plus regression logs. Backup contents,
credential files, account identifiers and raw Auth/application logs must not be
uploaded. `git diff --check` passed.

## Manual acceptance and recovery

1. Open **http://localhost:53000** in the isolated browser profile. Sign in with
   one of the existing accounts that already belongs to the test organization.
2. Open a second independent browser profile using its existing peer account.
   Verify the four preserved messages, live incoming delivery, notifications,
   reconnect, channel permissions and advanced actions using the procedure in
   `TEAM-CHAT-messaging-upgrade.md`.
3. Backend health: **http://127.0.0.1:58080/actuator/health**. Auth gateway:
   **http://localhost:58000**. Mailpit: **http://127.0.0.1:58025**.
   Leave original localhost:3000/8080 untouched.

Do not revert blindly to the old V9 backend: its legacy message insert does not
populate V10's required message sequence. Prefer a reviewed forward correction.
A database restore would require separate approval, bounded downtime, a new backup
of post-activation records, and a tested reconciliation plan; never overwrite or
delete subsequent messages automatically. No rollback/restore was performed on
the persistent database.
