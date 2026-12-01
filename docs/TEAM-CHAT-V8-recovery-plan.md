# Team chat — V8 checksum investigation and proposed recovery

**Implementation update:** The reviewed source restoration and forward migration are now implemented and verified only in disposable databases. The actual new filename is `V9__chat_direct_integrity.sql`. See [V9 validation evidence](TEAM-CHAT-V9-validation.md). The investigation below is preserved as historical evidence; its proposal-only statements describe that earlier investigation. The existing `projectflow_dev` database has not been migrated by this implementation.

2026-11-17; branch `feature/team-chat`. **Proposal only: no migration, repair, source restoration, schema-history edit, DDL, DML, reset, drop/truncate, process restart or container mutation was executed.** Only this report was added. Existing frontend/backend feature work was preserved. No hosted database was accessed; credentials were read privately from the existing local development container configuration and never displayed or included in evidence.

## Confirmed local evidence

Read-only transactions inspected PostgreSQL **17**, the exact intended `projectflow_dev` database through `127.0.0.1:55432`, Flyway history, columns/defaults/types, constraint definitions/validation, indexes and aggregate data prerequisites. Short statement/lock/connect timeouts were used.

- V1–V8 history rows are successful; V8 is `V8__team_chat.sql`, installed rank 8, checksum **-179899615**. No V9 is installed.
- Source V8 and `target/classes/db/migration/V8__team_chat.sql` both calculate **-780294377**, matching the startup error. The local packaged JAR inspected did not contain a V8 resource.
- V8 is **untracked**, so `git diff -- V8...` is empty because no Git baseline exists. It does not mean the file was unchanged. Git cannot simply restore an original committed V8 here.
- All three chat tables exist and contain **zero conversations, zero participants and zero messages**. No row bodies, user identities or credentials were selected for the report.
- Existing chat indexes are valid/ready; all listed constraints are validated. Name/body limits match current source: conversation name 150, kind 20, message body 4000.

| Current edited V8 feature | Actual database | Required forward delta |
| --- | --- | --- |
| `projects.uq_chat_projects_org_id UNIQUE (organization_id,id)` | Present | None; do not add again |
| Chat tables, IDs/org/project references, timestamps, participant membership/conversation FKs | Present, matching original baseline | None |
| `direct_user_low UUID`, `direct_user_high UUID` | Both absent | Add two nullable UUID columns |
| `ck_chat_conversation_shape` | Older form permits DIRECT with null project/name; no pair columns/predicates | Replace with the edited V8's full pair-aware CHECK |
| `uq_chat_direct_pair` partial unique index | Absent | Add uniqueness on `(organization_id,direct_user_low,direct_user_high)` for DIRECT |
| `fk_chat_message_sender` | `(conversation_id,sender_id)` references `chat_participants(conversation_id,user_id)` | Replace with `(sender_id)` referencing `app_users(id)` |
| Conversation kind/PK/org uniqueness; message nonblank/edit-time/conversation constraints; participant PK | Present and matching | None |
| Five non-constraint chat indexes | Present: conversations org/project, participants user, messages history/sender | None |

Read-only preflight also found **zero** invalid direct participant counts, duplicate direct-pair groups, orphan message senders and invalid/unready chat indexes. These findings are point-in-time evidence, not permission to skip future migration guards. Other application data was not modified or assumed empty.

## Why V9 alone or repair is insufficient

Flyway validates the already-applied V8 **before** applying V9. Adding V9 while leaving edited V8 in place will still fail startup. Repairing the checksum to the edited source would hide the verified missing columns/index/constraint semantics. Do not edit history, disable validation or baseline over the mismatch.

The smallest forward-only plan is:

1. Review and restore V8's original semantics/content in source, preserving its existing history row. Reversing only the known pair-column/CHECK/index/sender-FK edits yields a reconstruction with checksum **-179899615**, matching the applied history and live catalog definitions. This was computed **in memory**, not written into the migration. It is evidence from known semantic reversal, not arbitrary checksum tuning; CRC32 alone is not a cryptographic provenance proof.
2. Preserve all three intended schema enhancements in a **new V9**, proposed name `V9__chat_direct_pair_and_sender.sql`, as below. No migration file was created yet.
3. Before any future application: obtain approval, take/verify a private local backup, quiesce chat writes through an approved process, and use the existing authorized migration owner. Validate restored V8, apply V9 once under PostgreSQL/Flyway transactional execution, then recheck metadata/history/data counts and start Spring Boot only when validation succeeds. Do not stop or restart anything as part of this investigation.

This plan is specifically for this local database's V8 lineage. Inventory any other persistent database independently before sharing/restoring the migration there; a database that already applied the edited V8 has a different history/checksum. Disposable test fixtures can exercise the reviewed fresh V1–V9 chain later, without touching developer databases.

## Exact proposed V8 source restoration diff — NOT APPLIED

```diff
--- V8-current-edited
+++ V8-proposed-restored
@@ -13,2 +12,0 @@
-    direct_user_low UUID,
-    direct_user_high UUID,
@@ -32,4 +30 @@
-                AND project_id IS NULL AND name IS NULL
-                AND direct_user_low IS NOT NULL
-                AND direct_user_high IS NOT NULL
-                AND direct_user_low < direct_user_high)
+                AND project_id IS NULL AND name IS NULL)
@@ -39 +33,0 @@
-                AND direct_user_low IS NULL AND direct_user_high IS NULL
@@ -44 +37,0 @@
-                AND direct_user_low IS NULL AND direct_user_high IS NULL
@@ -48,5 +40,0 @@
-
-CREATE UNIQUE INDEX uq_chat_direct_pair
-    ON projectflow.chat_conversations
-    (organization_id, direct_user_low, direct_user_high)
-    WHERE kind = 'DIRECT';
@@ -90,2 +78,2 @@
-        FOREIGN KEY (sender_id)
-        REFERENCES projectflow.app_users(id),
+        FOREIGN KEY (conversation_id, sender_id)
+        REFERENCES projectflow.chat_participants(conversation_id, user_id),
```

## Exact proposed V9 SQL — NOT CREATED OR EXECUTED

Run only through an approved, transaction-enabled Flyway migration after V8 is restored and validated. No `CONCURRENTLY` or nontransactional execution is needed for these tiny local tables. Explicit guards also protect a later nonempty baseline; they never merge/delete data or guess participants.

```sql
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE projectflow.chat_conversations,
           projectflow.chat_participants,
           projectflow.chat_messages IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE projectflow.chat_conversations
    ADD COLUMN direct_user_low UUID,
    ADD COLUMN direct_user_high UUID;

DO $$
BEGIN
    IF EXISTS (
        SELECT c.id
        FROM projectflow.chat_conversations c
        LEFT JOIN projectflow.chat_participants p
          ON p.organization_id = c.organization_id AND p.conversation_id = c.id
        WHERE c.kind = 'DIRECT'
        GROUP BY c.id
        HAVING count(p.user_id) <> 2
    ) THEN
        RAISE EXCEPTION 'Direct conversation needs explicit participant recovery';
    END IF;
    IF EXISTS (
        SELECT 1 FROM projectflow.chat_messages m
        LEFT JOIN projectflow.app_users u ON u.id = m.sender_id
        WHERE u.id IS NULL
    ) THEN
        RAISE EXCEPTION 'Message sender profile recovery required';
    END IF;
END $$;

-- PostgreSQL UUID ordering, not Java UUID.compareTo or unsupported min(uuid).
WITH pairs AS (
    SELECT c.id, array_agg(p.user_id ORDER BY p.user_id) AS users
    FROM projectflow.chat_conversations c
    JOIN projectflow.chat_participants p
      ON p.organization_id = c.organization_id AND p.conversation_id = c.id
    WHERE c.kind = 'DIRECT'
    GROUP BY c.id
)
UPDATE projectflow.chat_conversations c
SET direct_user_low = pairs.users[1], direct_user_high = pairs.users[2]
FROM pairs WHERE c.id = pairs.id;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM projectflow.chat_conversations WHERE kind = 'DIRECT'
        GROUP BY organization_id, direct_user_low, direct_user_high
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate direct conversations require explicit resolution';
    END IF;
END $$;

ALTER TABLE projectflow.chat_conversations
    DROP CONSTRAINT ck_chat_conversation_shape,
    ADD CONSTRAINT ck_chat_conversation_shape CHECK (
        (kind = 'DIRECT' AND project_id IS NULL AND name IS NULL
            AND direct_user_low IS NOT NULL AND direct_user_high IS NOT NULL
            AND direct_user_low < direct_user_high)
        OR
        (kind = 'ORGANIZATION' AND project_id IS NULL AND name IS NOT NULL
            AND direct_user_low IS NULL AND direct_user_high IS NULL
            AND name ~ '[^[:space:]]')
        OR
        (kind = 'PROJECT' AND project_id IS NOT NULL AND name IS NOT NULL
            AND direct_user_low IS NULL AND direct_user_high IS NULL
            AND name ~ '[^[:space:]]')
    );

CREATE UNIQUE INDEX uq_chat_direct_pair
    ON projectflow.chat_conversations
        (organization_id, direct_user_low, direct_user_high)
    WHERE kind = 'DIRECT';

-- Establish/validate the new reference before removing the old reference.
ALTER TABLE projectflow.chat_messages
    ADD CONSTRAINT fk_chat_message_sender_app_user
    FOREIGN KEY (sender_id) REFERENCES projectflow.app_users(id);
ALTER TABLE projectflow.chat_messages
    DROP CONSTRAINT fk_chat_message_sender;
ALTER TABLE projectflow.chat_messages
    RENAME CONSTRAINT fk_chat_message_sender_app_user TO fk_chat_message_sender;
```

All changes are schema additions/constraint replacements plus an identity-derived backfill, with zero backfilled rows for the observed empty chat tables. Physical column ordering may differ from the edited CREATE TABLE; the repository uses named columns. The final definitions match the intended current V8 semantics. New sender retention allows historical messages to survive participant removal, while sender profiles remain referenced; application participant/membership checks at send remain essential and unchanged.

If any guard, uniqueness check, lock timeout or validation fails, transactional execution must roll back the entire V9; do not swallow errors, choose arbitrary participants, merge conversations or delete history. Ambiguous/duplicate nonempty direct conversations require a separate reviewed data mapping preserving conversation/message IDs and all message history. V9 is intentionally not silently idempotent: unexpected existing pair columns/indexes should fail, prompting a lineage review instead of concealing drift.

## Verification and approval boundary

Performed: read-only local catalog/history/aggregate inspection and local checksum calculation. Metadata snapshots without credentials or message/user data are in `/tmp/projectflow-v8-readonly-metadata.json` and `/tmp/projectflow-v8-readonly-preflight.json`. The first display attempt split multiline JSON incorrectly; compact JSON reinspection supplied the complete results used above.

Not performed: original V8 restoration, V9 creation, SQL parser/database execution of proposed SQL, backup/restore, Flyway validation/migration/repair, data/schema/history modification, application restart, test suite, commit or push. Review the patch and SQL before authorizing implementation. Actual migration application remains a separate approval step.

After implementation is approved, first test fresh V1–V9 and original-V8→V9 upgrades on disposable databases, including a valid two-member direct, ambiguous/duplicate directs, historical messages and sender retention. Verify no data loss and failed-guard rollback; only then propose applying it to this local database with backup and explicit approval. Recheck V8 unchanged at **-179899615**, V9 successful with its own checksum, expected constraints/indexes and unchanged row counts before declaring startup recovered.
