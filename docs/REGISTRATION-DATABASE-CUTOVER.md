# Separate prerequisite: registration database alignment

Updated 2026-11-27 for the V10 development candidate. Planning only: no migration, backup, connection switch or restart is
performed by the registration code changes.

## Known state

The original frontend uses hosted Supabase Auth; backend PostgreSQL remains local
at port 55432. Local auth.users is a placeholder. A hosted subject absent there
cannot satisfy app_users.id's foreign key, so normal onboarding returns 409.
The local profile UUID was confirmed by the user to match both hosted Auth and
one hosted profile. This does not imply that local/hosted application rows are
identical or disposable. Hosted has genuine V1–V6 data; local is V1–V9.

Names and Auth display metadata are not identity reconciliation mechanisms.
Changing the onboarding name cannot repair a missing Auth parent. No manual
Auth inserts, account reassignment, FK removal or history repair is appropriate.

## Required separately approved sequence

1. Compare the matching profile's fields privately and inventory every hosted and
   local application table. Classify same-ID identical/different rows, local-only
   rows and unique-key conflicts. Retain all hosted records; obtain explicit
   decisions for divergent ownership, roles, slugs or content.
2. Create protected backups of both application datasets and local recovery
   state outside Git. Prove restoration and compare contents/relationships in
   new disposable infrastructure. Do not touch the existing team-chat environment.
3. Verify hosted V1–V6 checksums and schema drift. Rehearse unchanged V7–V10 under
   a separate authorized migration connection. Current code uses V7 tables even
   with delivery workers off because outbox maintenance still runs. Merely
   switching DB_URL to the V6 database is unsafe.
4. Verify least-privilege runtime DML, migration ownership, effective Auth lookup
   access/RLS visibility and exclusion of browser roles. Managed Auth permission
   limitations must be resolved through a supported reviewed approach, not by
   giving the application administrative credentials.
5. Pause writers only after approval. Refresh consistent backups and comparisons;
   migrate and apply only the reviewed merge with constraints enabled. Do not
   restore local auth/users or local Flyway history over hosted data. Do not use
   blanket upserts, silently skip conflicts or reset either database.
6. After approval, change only the backend datasource credentials/URL to the same
   verified hosted project, with JDBC-compatible certificate/hostname verification.
   Keep runtime Flyway disabled and migration credentials out of the runtime.
   Preserve issuer, JWKS, audience and existing JWT checks. Keep delivery disabled
   until provider/lookup/key requirements have been validated.
7. Rebuild/restart only the original backend after explicit approval; do not start
   a second listener or change isolated services. Verify health, authenticated
   identity, existing profiles/business data, legitimate onboarding and negative
   tenant-access cases. Existing profiles must remain unchanged on repeat POST.
8. Keep the original local database intact. Once hosted writes resume, reconcile
   new writes before any rollback; switching back blindly would strand them.
   Prefer a forward fix over destructive schema downgrade or global Auth restore.

Local records to preserve include the profile, two organizations, two memberships,
two projects, nine tasks, three sprints, eight sprint-history rows, two comments
and 36 activity rows (earlier read-only snapshot; refresh before migration).

**Onboarding remains blocked for hosted users missing the local Auth parent until
this alignment is completed.** The specific PROFILE_IDENTITY_CONFLICT response is
an honest diagnostic, not evidence of a completed database repair.

## Disposable V1–V10 rehearsal

- Pin the candidate Git revision, migration file hashes, PostgreSQL 17 and Auth images.
  Allocate a new named project, fresh volumes and unused loopback ports. Confirm that
  its connection and maintenance commands cannot target original local, hosted,
  isolated team-chat or ProjectFlow-QA infrastructure.
- Before obtaining real data, rehearse with synthetic Auth identities and two tenants,
  including same-UUID divergent profiles, conflicting slugs, local-only rows, and
  valid populated V8 and V9 chat fixtures with direct pairs and historical senders.
  Use separate Auth owner, migrator and runtime roles. Keep runtime Flyway off and
  mail, webhook and outbox worker disabled.
- After separate data approval, restore protected backups to two independent
  disposable destinations and verify ownership, ACLs, history and row relationships.
  Produce a reviewed conflict mapping and import only approved application rows.
  Preserve hosted Auth and the destination's Flyway history.
- Verify the V1–V6 baseline checksums, then apply V7–V10 in order. Rehearse both
  fresh install and populated upgrades. Validate V9 direct-pair integrity and V10
  per-conversation sequencing, read positions, retained message history and
  notifications. Repeat Flyway validation and confirm the migration is a no-op
  when rerun. Check runtime access is limited to required objects and columns.
- Record before/after counts and relationship checks, onboarding under real Auth,
  existing-profile idempotency, display-name persistence, two-tenant denials,
  and messaging/write behavior. Restore a pre-upgrade backup to a fresh disposable
  destination and measure recovery. The V9 backend cannot safely write to the V10
  schema. Decide the restore or forward-fix path before any approved cutover.
