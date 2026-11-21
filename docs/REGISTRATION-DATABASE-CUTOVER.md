# Separate prerequisite: registration database alignment

2026-11-18. Planning only: no migration, backup, connection switch or restart is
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
3. Verify hosted V1–V6 checksums and schema drift. Rehearse unchanged V7–V9 under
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
