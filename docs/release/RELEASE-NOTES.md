# ProjectFlow v1.0.0-beta.1

Initial public source release of ProjectFlow under AGPL-3.0-only.

## Included

- Organization workspaces with tenant-scoped data, role-based permissions,
  and organization membership and invitations.
- Project and task management with Kanban boards, assignments, comments,
  sprint planning, backlogs, and sprint history.
- Direct messages and public and private channels with replies, reactions,
  mentions, typing, unread counts, and persistent notifications.
- My Tasks across projects, organization Activity Feed, and project workload
  and sprint analytics.
- Account registration and confirmation, sign-in and sign-out, display-name
  editing, and opt-in password recovery.
- Responsive interfaces with dark and light themes.
- Server-side validation of Supabase ES256 tokens, membership and role checks,
  and database constraints across tenant-scoped relationships.

## Validation and limitations

The source candidate passed 220 frontend tests, 63 database-free backend tests,
and 121 PostgreSQL fixture integration tests, with zero failures or skips in
the executed suites. The production frontend build, backend packaging,
TypeScript, ESLint, and workflow lint passed. The fixture restore matched its
schema and data after normalization of equivalent SQL rendering.

Docker-dependent acceptance, including genuine Auth and Mailpit journeys,
remains pending. Hosted database reconciliation remains pending. Production
email delivery is disabled. Typing state is process-local, and messaging needs
deployment-scale verification. Account email changes and account deletion are
outside this beta.

This release distributes source for local use and review. The
[installation guide](INSTALLATION.md) describes environment and migration
requirements. See the [license and attribution](../../THIRD_PARTY_NOTICES.md)
and [security policy](../../SECURITY.md).
