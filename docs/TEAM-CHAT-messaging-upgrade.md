# Messaging workspace upgrade

Source implementation and local validation: 2026-11-19, `feature/team-chat`.

**Subsequent isolated activation:** V10 and upgraded apps are now running on
53000/58080 after explicit approval, verified backup/restore and integrity checks.
See [TEAM-CHAT-V10-activation.md](TEAM-CHAT-V10-activation.md) for current evidence
and the remaining member-account acceptance check. The source-preparation report
below records the earlier preactivation boundary, not current service status.

**Source verified; persistent-environment activation pending approval.** No hosted
connection, persistent migration, secret change, service restart, or commit was
performed. Existing registration/recovery changes and other uncommitted work
remain intact. Builds used an ignored validation copy under
`backend/target/messaging-check-ytoo0sr0`, not the running applications' build trees.

## Implementation by phase

| Phase | Implemented | Evidence / activation status |
| --- | --- | --- |
| Direct messages | Scoped, debounced name search; whitespace normalization; duplicate-name role/display references; participant labels, initials, preview, time, unread; selected state and conversation pagination | PostgreSQL integration, proxy and browser tests; new implementation not activated |
| Channels | Organization public/private channels; optional same-organization project; create, rename, description, browse/join/leave, membership, archive; unique default General | Backend authorization tests; UI compiled; full two-account browser acceptance pending |
| Live updates | Authenticated SSE invalidation; REST persistence/history; shared browser stream, reconnect/backoff, deduplication and catch-up | Actual backend SSE authorization/revocation test plus synthetic browser reconnect/live-render tests |
| Notifications | Existing notification table/bell extended for DM, mention, reply, channel invitation; persistent dedupe, mark-all, conversation links; independent message read position | PostgreSQL integration and existing bell/browser regression tests; new chat notification UI end-to-end acceptance pending |
| Advanced | Versioned author edits; soft deletion; quoted replies and navigation; six reaction types; explicit validated mentions/autocomplete; ephemeral typing; scoped substring search and keyset history | Backend integration and strict DTO/proxy tests; browser acceptance of every control remains pending |
| UI | Existing theme tokens, responsive list/history/composer, error/loading/empty states, keyboard controls, safe plain text, stable retry keys | Production build, lint, browser mobile/light-theme and interaction checks |

No file uploads or competing notification infrastructure were added. Sending waits
for a server acknowledgment rather than pretending an unconfirmed write succeeded.

## Member-search diagnosis

Previously, query normalization did not normalize repeated whitespace stored in
display names. The picker also fetched on each keystroke, allowed stale selections,
and displayed indistinguishable duplicate names. Search now normalizes query and
stored whitespace, uses literal substring matching (not wildcard interpolation),
debounces input, clears a changed selection, excludes the signed-in user, and stays
inside authenticated organization membership. Duplicate names include role and a
stable, noncredential roster reference; internal UUIDs are never display labels.

## Architecture and security

SSE was chosen over WebSocket/STOMP because this application already verifies
sessions in its Next.js proxy and persists reliable writes through REST. SSE needs
no browser bearer token, subscription protocol, broker, or Redis. The backend
observes database revisions every two seconds; events contain invalidation and
authorized typing names, never message bodies or tokens. Authorized REST refetches
retrieve current data, including previously loaded history pages.

Streams last at most 30 seconds and never outlive JWT expiry. Membership is checked
every tick. The BFF verifies the session on every reconnect and aborts upstream
work on disconnect. Browser streams share one connection per organization/user,
deduplicate event IDs, catch up on open, and reconnect with bounded jittered
backoff. Limits are 64 streams per backend instance and four per user per instance.
There is no durable event replay: persisted REST state is the source of truth.

Typing expires after six seconds, is throttled to two-second updates, and is
instance-local. Multiple API instances observe persisted message changes; typing
across instances requires session affinity or a later shared ephemeral transport.
Current tests do not establish production multi-instance throughput or proxy SSE
compatibility.

Every backend operation checks organization membership. Reading private metadata,
history, reactions, mentions, or typing also requires participation. Organization
OWNER/ADMIN status alone does not reveal private channels. A participating channel
creator or OWNER/ADMIN can manage a channel; ordinary participants cannot. A creator
cannot leave or be removed without a remaining participating OWNER/ADMIN. Archived
channels retain readable history and reject writes; unarchive/ownership transfer
is outside this change. Public means discoverable by organization members, not by
anonymous users; reading history requires joining.

Mutations acquire the existing organization row fence before authorization and
message changes. This coordinates with existing member-removal transactions.
Per-conversation sequence numbers provide deterministic history and monotonic read
positions. Message writes, mentions and notifications commit atomically. A
conversation/sender/request UUID and content hash deduplicate retried sends; reuse
with changed content conflicts. Legacy body-only clients remain supported but do
not receive retry guarantees. The UI gates advanced controls on backend capability
version 2 and requires manual refresh after an uncertain legacy send.

Version checks prevent silent concurrent edit overwrite. Soft deletion removes
body, mentions and reactions while retaining message/reply identity. It is not
backup erasure or a full edit-history audit log. Existing notifications contain
references rather than message bodies and are hidden when conversation access is
lost. Notification read state and message read sequence are intentionally separate.

Next.js routes enforce verified server-side sessions, same-origin mutations,
UUID/body/query allowlists, bounded requests, no redirects, no-store responses,
scoped response validation and sanitized errors. No Supabase access token is
returned to client components. JWT verification, Auth provisioning, CORS, and
tenant privilege architecture were not weakened.

## Files

- Backend: `chat/ChatService.java`, `chat/ChatController.java`, new
  `chat/ChatEvents.java`; existing collaboration controller/service, collection
  normalization and organization roster query.
- Migration: `backend/src/main/resources/db/migration/V10__messaging_workspace.sql`.
  V1–V9 were not edited for this upgrade.
- Frontend: chat DTO/proxy, new messaging proxy/stream/UI helpers, chats route
  handlers, notification read-all route, `messages-panel.tsx`,
  `use-messaging-events.ts`, notification bell/dashboard wiring and messaging CSS.
- Tests: chat integration/migration, database privileges, authentication-only
  context mocks; messaging unit/browser tests and existing chat browser fixture
  URL matching updated for supported query parameters.

## Migration and exact approval boundary

V10 is additive to V9: channel metadata/default uniqueness; message sequence and
read backfill; retry/reply/version/tombstone columns; reactions/mentions; extension
of the existing notifications table and scoped foreign keys. Existing channels
remain private. Existing organizations receive one discoverable General channel;
membership is explicit. V10 has 5-second lock and 60-second statement timeouts.

- Flyway checksum: **-1846814250**.
- SHA-256: `828b7ae21e4c1603e7800d5d83f1456a69472ca4ca34dc2c286e746119c8a2b2`.
- Existing V8: `-179899615`; V9: `-218219053`.
- Disposable upgrade verifies prior migration history, message body, read backfill,
  default-channel uniqueness and strict constraints; fresh migration is also
  exercised by integration fixtures.

**Approval needed:** back up and restore-test ONLY `pfchat-local-v1`, verify target
ownership/schema/history, apply ONLY reviewed V10 using its migration role, grant
runtime DML on ONLY `projectflow.chat_reactions` and `projectflow.chat_mentions`,
repeat runtime/browser-role privilege probes, then update and restart ONLY the
ownership-verified isolated application instances. Keep runtime Flyway disabled.
Do not execute these actions as part of this source task.

The isolated launcher `infra/team-chat-local/Migrate.java` and reviewed grants
script intentionally still enforce V1–V9. They must receive a separately reviewed,
target-fenced V10 update before activation; do not disable their inventory guards
or rerun a V9-only grants script against V10. No repair, baseline, history rewrite,
original-database migration, hosted migration or credential switching is approved.
Deploy backend/schema together after backup: the new backend requires V10.
Rollback application code while retaining additive schema only after compatibility
testing; do not drop V10 columns/tables or erase newly created messages.

## Validation commands and results

Commands executed from the isolated validation copy unless noted:

```sh
./mvnw -o -B -ntp -Dtest=ChatIntegrationTests,ChatMigrationIntegrationTests,CollaborationIntegrationTests,CollectionPaginationIntegrationTests,DatabasePrivilegeIntegrationTests,Es256AuthenticationTests,BackendApplicationTests test
node --test tests/messaging.test.mjs tests/chat.test.mjs tests/team.test.mjs tests/collaboration.test.mjs tests/collection-pagination.test.mjs
node --test --test-concurrency=1 tests/messaging-interaction.test.mjs tests/chat-interaction.test.mjs tests/collaboration-interaction.test.mjs
npm run lint
npm run build
git diff --check
```

- Backend combined run: **78 passed**, no failures/skips. Final V10-specific rerun:
  **28 passed** (chat 14, migration 6, privileges 8). Final batched typing query
  rerun: **14 chat tests passed**. V10 recorded checksum matches the value above.
- Frontend relevant unit/proxy tests: **45 passed**, no failures/skips.
- Browser component tests: **7 passed**, no failures/skips; approximately 26 seconds in the final run.
- Production build and its TypeScript checks passed using empty Auth configuration
  and a nonservice loopback API URL, in the private validation tree.
- ESLint: no errors; one existing recovery-form navigation warning outside scope.
- Separate final `tsc --noEmit`: passed.
- Gitleaks 8.30.1 on a source-only messaging change fixture: no leaks found
  (not a full-history audit).
- Final changed messaging source scan also passed after the last source changes.
- `git diff --check`: passed.
- Cleanup inspection found no remaining disposable test containers. Original and
  isolated application listener PIDs remained unchanged; persistent developer,
  isolated Auth/database/Mailpit, and BossOwner containers remained running. No
  persistent data-preservation claim is inferred from row counts: no persistent
  data was queried or changed by these tests.

Backend fixtures use new disposable PostgreSQL containers. Browser tests use
synthetic REST/EventSource fixtures, not the persistent isolated application. This
is **not** evidence of complete real-Supabase two-account acceptance of V10, Linux
browser execution, production SSE streaming, load, or hosted security readiness.
No full application-wide test suite or production security scan is claimed.

## Manual acceptance after separately approved isolated activation

1. Verify only the isolated endpoints: frontend `http://localhost:53000`, backend
   `http://127.0.0.1:58080`, Auth `http://localhost:58000`, Mailpit
   `http://127.0.0.1:58025`. Check health, V10 history and restricted runtime grants.
2. Use two independent browser profiles for the two existing verified test accounts.
   Sign in normally; never bypass confirmation or paste tokens into tools/logs.
3. Select the same authorized organization. Search exact/partial/mixed-case names
   and extra spaces, confirm self exclusion and duplicate-name references. Open a
   DM; confirm meaningful labels, no raw UUID labels, preview and time.
4. Send A→B without refresh. Confirm one persisted message, sidebar/unread and bell
   update. Disconnect/reconnect B, reload both profiles and confirm no duplicates.
   Scroll away from the bottom and verify unread remains until newest history is
   viewed. Mark all notifications read; verify it does not mark messages read.
5. A creates public and private channels. B may discover/join public but must not
   see private metadata/history until added. Verify invitation notification, member
   list, description, project association and manager-only actions. Remove B and
   confirm history/subscription/notification visibility is revoked.
6. Test mention autocomplete and eligibility, reply quotes/navigation, reaction
   toggling, author-only edit/delete, stale-version conflict and tombstones. Confirm
   replies and mentions notify recipients once and never the sender.
7. Create over 50 messages and search/paginate; preserve scroll position and reload
   persistence. Edit an older loaded message in the other browser and verify its
   refresh. Archive a channel and verify history remains but mutations fail.
8. Switch organizations and attempt old/cross-tenant route IDs: no metadata or
   history should appear. Test keyboard navigation, mobile viewport, both themes,
   session expiry, transient failures and reconnect. General must not duplicate.

These steps are instructions, not claims of execution. Existing isolated services
retain their previously activated registration/basic-DM version; this task did not
inspect or upgrade their records, schema or application copies.

## Remaining limitations

- Persistent V10 activation and genuine two-account UI acceptance require approval.
- Two-second database observation is near-real-time, not subsecond delivery or a
  durable event bus. Stream/typing limits are local to each backend process.
- Substring message search is bounded by pagination but can scan a large authorized
  conversation; the full-text index is reserved for a future indexed search policy.
- The UI offers bounded pages on demand; very large rosters/history and continued
  activity during keyset pagination need scale testing. It does not fetch all
  messages upfront.
- Mentions are explicit send-time recipients; editing text does not issue new
  mention notifications. No full edit-history retention or attachment storage.
- No exhaustive accessibility audit, hosted verification or new CI run was performed.
- No commit was made because the worktree also contains substantial earlier work;
  review the messaging changes separately before staging any release.
