# Team chat — V8 restoration and V9 validation

2026-11-17, `feature/team-chat`. Source recovery implemented; existing development database application **pending separate authorization**. No hosted access, Flyway repair, schema-history edits, baseline, reset, truncation, commit, push or merge.

## Migration evidence

| Resource | Flyway checksum | Result |
| --- | --- | --- |
| `V8__team_chat.sql` | **-179899615** | Original semantics reconstructed by reversing only the reviewed edits; actual Flyway validation matches the recorded applied checksum. |
| `V9__chat_direct_integrity.sql` | **-218219053** | Reviewed forward-only SQL, executed successfully by Flyway in disposable PostgreSQL 17 fixtures. |

V8 restores the old conversation CHECK and participant-based sender FK and removes the prematurely added pair columns/index. V9 adds ordered UUID pair columns, backfills them with PostgreSQL UUID ordering, replaces the conversation CHECK, creates the organization-scoped partial unique direct-pair index, and validates the profile-based sender FK before removing the old reference. It uses transactional migration, a 5-second lock timeout, a 60-second statement timeout and explicit chat-table write locks. Invalid participant counts, orphan profiles or duplicate pairs abort; no conversations or messages are merged/deleted.

V1–V7 source migrations are unchanged. Tests compare all non-chat table columns, CHECK/foreign-key constraints and indexes before/after V9, plus seeded user, organization, membership and project data. All match; V1–V8 history rows also match exactly. The new sender FK necessarily installs PostgreSQL internal referential-integrity triggers on `app_users`; no unexpected non-chat schema changes were observed. Catalog snapshots are scoped to application tables, not a whole-database equivalence claim.

## Disposable verification

Tests always create their own PostgreSQL 17 containers and generated credentials. Chat tests no longer accept an external datasource override. The migration suite creates separate owned databases for each case and never uses developer port 55432.

- **5 migration tests passed:** empty and populated V1–V8 → V9, fresh V1–V9, equal final chat schemas, repeated migration no-op, preserved history/data, UUID ordering, guarded rollback for 0/1/3 participants and duplicate pairs, shape/order/uniqueness/FK enforcement, retained messages after membership removal.
- **6 chat integration tests passed:** existing REST behavior, tenant/participation authorization and retained history after removal; removed members still receive 404 on read/send.
- **8 database-privilege tests passed:** updated versioned migration inventory through V9; restricted runtime and migration-owner behavior preserved.
- **20 relevant invitation tests passed:** admission 11, delivery 3, cryptography 6.

Commands from `backend/`, offline and bounded externally:

```sh
./mvnw -o -B -ntp -Dtest=ChatMigrationIntegrationTests,ChatIntegrationTests,DatabasePrivilegeIntegrationTests,InvitationAdmissionTests,InvitationDeliveryTests,InvitationCryptographyTests test
./mvnw -o -B -ntp -Dtest=ChatMigrationIntegrationTests,ChatIntegrationTests,DatabasePrivilegeIntegrationTests test
```

The initial selection took 297.445 seconds and failed: new test helpers counted Flyway's unversioned schema marker and interpreted JDBC booleans incorrectly; Spring metadata scanning also stalled on stale duplicate generated classes. The helper assertions were corrected. **85 generated duplicate classes** matching ` <number>.class` were preserved outside the classpath in `/tmp/projectflow-generated-class-quarantine-8xv7mb8n/` with an inventory; source files and the packaged JAR were not removed. The 20 invitation tests passed in that initial execution and were unchanged afterward. The affected three suites were rerun: **19 tests, zero failures/errors/skips, BUILD SUCCESS, 25.007 seconds wall time**. No full backend suite was run.

Surefire XML and bounded execution logs are under `backend/target/surefire-reports/` and `/tmp/projectflow-v9-tests/`; these local temporary/generated files are not delivery artifacts.

Cleanup metadata comparison after JVM exit: all **10 existing running containers, 4 networks and 3 volumes** remain; zero additional containers/networks/volumes remain. No existing Docker resource was removed. Existing developer PostgreSQL and BossOwner resources were preserved. No connection was made to `projectflow_dev` during this implementation, and V9 was **not applied there**.

## Remaining risks and next step

- Existing development DB startup recovery is not yet demonstrated: its schema remains V8. **Do not start the backend with Flyway enabled until applying V9 is separately authorized**, because startup would migrate automatically. Updated resources now exist in the compiled classpath; the older packaged JAR is not evidence for this source revision.
- Before approved application, take/verify a private backup, quiesce chat writes, repeat read-only guards, validate the restored V8 and migrate using the migration owner. Recheck history/checksums, schema and row counts before restart. Do not repair or edit schema history.
- CRC32 matching is Flyway compatibility evidence, not cryptographic proof of provenance. The reconstruction follows the reviewed catalog/source differences.
- Other persistent databases that applied the edited V8 (`-780294377`) need independent lineage review; this recovery is not a universal repair recipe.
- Invalid legacy DIRECT conversations or duplicate pairs intentionally block V9 transactionally; resolve those explicitly under separate approval rather than dropping data. Lock/statement timeouts can also abort safely on a busy database.
- The sender FK retains historical messages after participation removal. Current membership/participation remains enforced by the application and covered by chat tests; database sender-profile existence alone is not send authorization.

See the preserved [reviewed recovery plan](TEAM-CHAT-V8-recovery-plan.md). No production/deployment settings or frontend feature files were changed for this recovery.
