# Backend authentication

ProjectFlow validates Supabase access tokens using Spring Security OAuth2 Resource Server.
Send `Authorization: Bearer <access-token>` to `GET /api/v1/users/me`.
The response is `{ "id": "<authenticated-user-uuid>" }`. This endpoint does not
create an application profile or grant organization permissions.

## Environment

Keep the existing `DB_URL`, `DB_USERNAME`, and `DB_PASSWORD` configuration.
Set these additional environment variables in your shell, IDE, or deployment:

| Variable | Value |
| --- | --- |
| `SUPABASE_JWT_ISSUER` | `https://<project-ref>.supabase.co/auth/v1` (exact token issuer) |
| `SUPABASE_JWKS_URI` | `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` |
| `SUPABASE_JWT_AUDIENCE` | Defaults to `authenticated` |
| `SUPABASE_JWT_ALGORITHM` | Defaults to `ES256`; use `RS256` if that is your project's active asymmetric signing algorithm |

Use HTTPS endpoints outside local tests. Legacy HS256 projects must migrate to
asymmetric signing keys before using this configuration. No service-role key,
private signing key, or shared signing secret is needed. Spring Boot does not
load `.env` files automatically.

## Security behavior

- `/actuator/health` is public; `/api/**` requires a valid JWT; other paths are denied.
- Signature, issuer, audience, expiration, not-before, and UUID subject are validated.
- Authentication is stateless, with form login, HTTP Basic, and request caching disabled.
- CORS permits `http://localhost:3000` without cookie credentials.
- CSRF is disabled because this backend accepts bearer headers rather than authentication cookies.
  Revisit CSRF protection if cookie authentication is introduced.
- Public JWKS keys are cached by Spring Security and refreshed as needed for rotation.
  Locally validated tokens can remain valid until expiration after sign-out.
- Organization reads are restricted by database membership queries; non-members receive 404.

## Profiles and organizations

All endpoints require a verified bearer token. IDs and ownership come from the JWT
subject; unknown JSON fields (including roles and IDs) are rejected with 400.

| Endpoint | Body | Result |
| --- | --- | --- |
| `POST /api/v1/users/me` | `{ "fullName": "Alice Example" }` | 200 profile; repeat calls return the existing profile without changing its name or timestamps |
| `GET /api/v1/users/me/profile` | — | 200 profile, or 404 `PROFILE_NOT_FOUND` |
| `POST /api/v1/organizations` | `{ "name": "Example Team", "slug": "example-team" }` | 201 organization with Location header; creates OWNER membership atomically |
| `GET /api/v1/organizations` | — | 200 array containing only the caller's memberships; empty array if none |
| `GET /api/v1/organizations/{organizationId}` | — | 200 for members of any role; otherwise 404 `ORGANIZATION_NOT_FOUND` |

Full names and organization names must be nonblank, at most 150 characters, and
are trimmed before insertion. Slugs are 1–100 lowercase ASCII letters/digits with
single internal hyphens. Slugs are globally unique. Organization creation requires
an existing application profile (404 `PROFILE_NOT_FOUND`). Provisioning requires
that the verified subject still exists in Supabase's `auth.users` table.

Errors use `{ "code": "...", "message": "..." }`: invalid JSON/fields/validation
produce 400 `INVALID_INPUT`, duplicate slugs produce 409 `SLUG_ALREADY_EXISTS`, and
other integrity constraint failures produce 409 `DATA_CONFLICT` without SQL or
constraint details. Authentication failures retain Spring Security's bearer 401.
Repositories use parameterized JDBC queries against the existing Flyway schema;
service transactions include both organization and membership inserts. The existing
`GET /api/v1/users/me` authentication probe remains available.

## Tests

Run `./mvnw test` from `backend`. Docker is required for the default integration
test setup, which starts an isolated PostgreSQL 17 Testcontainer. Tests run the
Flyway migrations and emulate only the referenced `auth.users` primary
key; no Supabase credentials are needed. The database tests exercise the real
controllers, services, repositories, validation, and security filter chain using
Spring Security JWT test principals. Existing authentication tests independently
exercise real signed ES256/RS256 tokens against a local JWKS server.

Alternatively, supply a **disposable test database** (its application tables are
truncated before each test):

```sh
./mvnw test \
  -Dtest.database.url=jdbc:postgresql://127.0.0.1:5432/projectflow_test \
  -Dtest.database.username=postgres \
  -Dtest.database.password=postgres
```

Coverage includes repeat provisioning without overwrites, missing profiles,
creator ownership, OWNER membership, duplicate slugs, membership isolation and
shared membership, unauthenticated requests, invalid input, rejected privileged
fields, safe foreign-key errors, concurrent provisioning/slug conflicts, and rollback when
membership insertion fails.

## Phase 6A: organization-scoped projects

Flyway `V2__create_projects.sql` adds `projectflow.projects` without changing V1.
The table uses database-generated UUIDs, an organization foreign key with cascade
delete, an application-user creator foreign key, a nonblank name constraint, a
status check, and creation/update timestamps. Indexes support organization-scoped
chronological reads and creator foreign-key lookups.

All routes below require a verified bearer JWT. The URL supplies the organization
scope; the verified JWT subject supplies user identity. Request bodies accept only
the documented fields. No creator IDs, organization IDs, project IDs, roles,
membership IDs, or timestamps are accepted in JSON.

| Endpoint | Access | Result |
| --- | --- | --- |
| `POST /api/v1/organizations/{organizationId}/projects` | OWNER / ADMIN | 201 project and Location header |
| `GET /api/v1/organizations/{organizationId}/projects` | Any organization member | 200 array, sorted by createdAt then id; empty array when none exist |
| `GET /api/v1/organizations/{organizationId}/projects/{projectId}` | Any organization member | 200 project |
| `PATCH /api/v1/organizations/{organizationId}/projects/{projectId}` | OWNER / ADMIN | 200 updated project |

Create body:

```json
{
  "name": "Website refresh",
  "description": "Refresh the public website.",
  "status": "PLANNED"
}
```

`name` is required, nonblank, at most 150 characters before trimming, and stored
trimmed. `description` is optional, nullable, at most 5,000 characters, and stored
as supplied (including an empty string). `status` is optional on create and defaults
to `PLANNED` when omitted. If supplied, it must be a non-null, case-sensitive string:
`PLANNED`, `ACTIVE`, `ON_HOLD`, `COMPLETED`, or `CANCELLED`.

PATCH accepts one or more of `name`, `description`, and `status`:

```json
{ "status": "ACTIVE", "description": null }
```

Omitted fields are preserved. Explicit `description: null` clears it. Explicit null
for `name` or `status`, an empty update object, unknown fields, invalid field types,
invalid enum values, and malformed UUIDs return 400 `INVALID_INPUT`. Valid updates
set `updatedAt` on the server while preserving id, organizationId, createdBy, and
createdAt. No status transition restrictions are applied in this phase. Project
names need not be unique.

Responses contain `id`, `organizationId`, `name`, `description`, `status`,
`createdBy`, `createdAt`, and `updatedAt`.

Authorization is checked from current database memberships on every request:

- Non-members and unknown organizations return 404 `ORGANIZATION_NOT_FOUND`.
- An unknown project or a project belonging to another organization returns 404
  `PROJECT_NOT_FOUND` within an organization the caller belongs to.
- MEMBER writes to a visible organization/project return 403
  `PROJECT_WRITE_FORBIDDEN`. PATCH checks scoped project existence before the role
  restriction, so missing and cross-organization projects consistently return 404.
- Missing/invalid bearer tokens retain the existing Spring Security 401 response.
- Database integrity violations retain the safe 409 `DATA_CONFLICT` response,
  without SQL, constraint names, or database messages.

Mutations run in service transactions and hold a shared lock on the caller's
membership until commit, preventing revocation/role-change races during a write.
PATCH applies only supplied fields in a single organization-scoped SQL statement;
concurrent edits to different fields do not restore stale omitted values. Edits to
the same field use the last successful write; optimistic versioning is not included.
Reads use read-only transactions. All SQL values are parameterized.

Run `./mvnw test` for all backend tests using isolated PostgreSQL 17 Testcontainers.
Both V1 and V2 run in those databases. The test-only `auth.users` fixture emulates
the referenced Supabase key; no live Supabase database or credentials are used.
`ProjectIntegrationTests` covers roles, identity assignment, isolation (including a
user with memberships in both organizations), defaults and all statuses, partial
updates and description clearing, rejected ownership fields, invalid input,
malformed IDs, revocation, concurrent partial updates, authorization locks, database
constraints, cascades, and safe failed writes.
The existing signed-token ES256/RS256 tests remain in the suite. Project integration
tests use Spring Security JWT test principals through the real security filter chain.

This phase adds no frontend, delete endpoint, pagination, search, task management,
team invitations, or live-data creation. Running Flyway on a deployed backend will
apply V2; no live migration is executed as part of the isolated test suite.


## Phase 6B frontend compatibility

`GET /api/v1/organizations` additionally returns `membershipRole` (`OWNER`, `ADMIN`,
or `MEMBER`) on each organization, for the current authenticated caller only.
It comes from the same membership row that scopes the organization list; it is
never derived from `createdBy` or accepted from a request body. This additive
response field lets the Projects UI display accurate write controls. Project
endpoints continue to enforce current membership and roles independently on every
request. No migration or new endpoint is needed for this response addition.

## Phase 7: project tasks and assignment

V3 adds `projectflow.tasks` and a composite unique key on project `(id,
organization_id)` for the task scope foreign key. V1/V2 are unchanged. Tasks have
UUID IDs, organization/project scope, title, nullable description, status, priority,
nullable due date/assignee, JWT-derived creator, and timestamps. Project deletion
cascades tasks. A composite assignee foreign key references the organization's
membership; removing that membership sets `assignee_id` to null. Indexes support
project lists and assignee/creator lookups. No live database is used by tests.

Base: `/api/v1/organizations/{organizationId}/projects/{projectId}/tasks`.

| Method | Path | Permission / response |
| --- | --- | --- |
| POST | base | OWNER/ADMIN; 201 task and Location |
| GET | base | Any organization member; 200 array ordered by createdAt/id |
| GET | base + `/{taskId}` | Any organization member; 200 task |
| PATCH | base + `/{taskId}` | OWNER/ADMIN: any editable fields. MEMBER: **only** status, and **only** while assigned to that task. Returns 200 task. |

Create JSON:

```json
{
  "title": "Review the homepage",
  "description": "Check layout and keyboard navigation.",
  "status": "TODO",
  "priority": "HIGH",
  "dueDate": "2027-01-15",
  "assigneeId": null
}
```

Only `title` is required on create. Title must be nonblank, <=150 characters before
trimming, and is stored trimmed. Description is optional, nullable, <=5,000
characters, and stored as supplied. Status defaults to `BACKLOG`; valid values are
`BACKLOG`, `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`. Priority defaults to `MEDIUM`;
valid values are `LOW`, `MEDIUM`, `HIGH`, `URGENT`. Explicit null status/priority is
invalid. Due date is an optional calendar date in `YYYY-MM-DD` (years 0001–9999),
without timezone; past dates are allowed. Assignee is a nullable canonical UUID
belonging to the **current organization**, validated against current memberships.

PATCH requires at least one editable field. Omitted fields are preserved. Explicit
null clears description, dueDate, or assigneeId. Title, status, and priority cannot
be null. Example MEMBER move: `{ "status": "IN_REVIEW" }`. A MEMBER request with
any additional field is rejected even if the value is unchanged. Any transition
between the five statuses is permitted in this MVP; there is no transition graph.

Task responses contain `id`, `organizationId`, `projectId`, `title`, `description`,
`status`, `priority`, `dueDate`, `assigneeId`, `createdBy`, `createdAt`, `updatedAt`.
Creator/scope/IDs/timestamps/roles are never accepted in request bodies. Names and
assignment display data come from real profiles, not JWT metadata or guessed users.

A minimal read-only `GET /api/v1/organizations/{organizationId}/members` returns
`[{ "id": "<application-user-uuid>", "fullName": "...", "role": "MEMBER" }]`.
Only current members of that organization may read it. Email addresses, auth data,
and membership IDs are not included. No membership mutation/invitation API is added.

Non-members receive 404 `ORGANIZATION_NOT_FOUND`; mismatched/unknown projects and
tasks receive 404 `PROJECT_NOT_FOUND` / `TASK_NOT_FOUND`. Forbidden task writes are
403 `TASK_WRITE_FORBIDDEN`. Invalid inputs use 400 `INVALID_INPUT`; a non-member
assignee uses 400 `INVALID_ASSIGNEE` with no user-existence details. Missing/invalid
JWTs retain 401. Integrity violations use the existing generic 409 `DATA_CONFLICT`.

All task reads check organization and project scope. Mutations use transactions,
shared membership locks, and a task row lock before assignment-based authorization.
This prevents a MEMBER status update from racing reassignment. Assignee validation
also locks the target membership until commit. SQL updates apply only supplied
fields. Concurrent writes to the same field use last successful write; optimistic
versions, realtime events, pagination, and task deletion are deferred.

Run the full suite with `./mvnw test` using PostgreSQL 17 Testcontainers. Task tests
exercise roles, status moves, nullable fields, identity/scope isolation, invalid
assignees and fields, membership-list access, membership removal, cascade deletion,
database constraints, and the reassignment race. Existing JWT, organization, and
project tests remain in the suite. Tests never create live tasks.

## Phase 9: secure team invitations and membership

V4 (`V4__organization_invitations.sql`) is forward-only; V1–V3 are unchanged. It
adds `projectflow.organization_invitations`: UUID ID, organization FK, normalized
email, ADMIN/MEMBER role, SHA-256 token hash, creator/timestamps, seven-day expiry,
acceptance identity/time, and revocation time. Checks constrain email, roles, hash,
and mutually exclusive accepted/revoked states. A partial unique index allows one
open invitation per organization/email; expired open rows are revoked when replaced.
Organization deletion cascades invitations. Tokens contain 32 cryptographically
random bytes encoded as 43 URL-safe characters; only their hashes reach SQL.

All endpoints below require the existing verified bearer JWT. Scope and caller
identity come from path and JWT, never client identity/ownership fields.

| Method | Path under `/api/v1` | Behavior |
| --- | --- | --- |
| GET | `/organizations/{org}/members` | Existing member directory: current members only; ID, fullName, role; no email/auth metadata |
| POST | `/organizations/{org}/invitations` | `{ "email": "person@example.com", "role": "MEMBER" }`; 201 `{ invitation, developmentLink }` |
| GET | `/organizations/{org}/invitations` | OWNER/ADMIN only; metadata/history, never tokens/hashes/creator/acceptor identity |
| DELETE | `/organizations/{org}/invitations/{id}` | Revoke; 204; already revoked is idempotent, accepted is 409 |
| PATCH | `/organizations/{org}/members/{userId}` | `{ "role": "OWNER|ADMIN|MEMBER" }`; OWNER only; 200 minimal member |
| DELETE | `/organizations/{org}/members/{userId}` | Remove; 204; assigned tasks become unassigned through V3 FK |
| POST | `/invitations/accept` | `{ "token": "<secret>" }`; authenticated recipient only; 200 `{ organizationId }` |

OWNERs may invite ADMIN or MEMBER and manage all roles. Ownership is granted only
by promoting an existing member, never through an invitation. ADMINs may invite
MEMBER, revoke MEMBER invitations, and remove MEMBERs; they cannot assign roles or
manage OWNER/ADMIN membership. MEMBERs have directory access only. The final OWNER
cannot be demoted or removed, including by themselves. Team writes lock the
organization row `FOR NO KEY UPDATE`, then recheck actor permissions; invitation
acceptance also locks the invitation row. Concurrent acceptance yields one success
and one used response, and concurrent owner changes preserve an OWNER. The lock
mode allows existing task/project FK key-share locks to proceed.

Acceptance looks up the JWT subject in authoritative Supabase `auth.users`, checks
`lower(email)` against the invitation and requires non-null `email_confirmed_at`.
JWT email/user_metadata flags and supplied IDs/roles are ignored. The DB account
needs SELECT access to `auth.users(id, email, email_confirmed_at)` in addition to
existing application permissions; no Auth table writes or schema changes are
needed. Application profiles remain explicit: missing profiles return
`PROFILE_NOT_FOUND`; the acceptance UI offers profile setup before retrying.
Existing membership returns `ALREADY_MEMBER` without changing the role or consuming
the invite. Invitations whose creator no longer has sufficient authority cannot
be accepted. This includes ADMIN invitations from a creator demoted from OWNER.

Errors are fixed codes/messages: 400 `INVALID_INPUT`; 403 `TEAM_FORBIDDEN` or
`INVITATION_EMAIL_MISMATCH`; 404 hidden organization/member/invitation or missing
profile; 409 `LAST_OWNER`, `INVITATION_PENDING`, `INVITATION_USED`, `ALREADY_MEMBER`;
410 `INVITATION_UNAVAILABLE` for expired/revoked/lost-authority links. Wrong-email
callers cannot inspect invitation state. Unexpected constraints retain generic 409.

### Delivery configuration

Delivery defaults to **disabled**. Creation returns 503
`INVITATION_DELIVERY_UNAVAILABLE` and the transaction rolls back. No token is logged.

For local development only, start the backend with:

```sh
SPRING_PROFILES_ACTIVE=dev \
INVITATION_DELIVERY_MODE=development \
INVITATION_SITE_URL=http://localhost:3000 \
./mvnw spring-boot:run
```

Select an explicitly chosen **development database** via the existing DB variables.
Development links require the `dev` profile, neither `prod` nor `production`, and
a loopback site origin. Only this mode returns a one-time `developmentLink` in the
create response; list responses never contain it. The frontend shows links only
under `npm run dev`, labeled **Development only · No email sent**. Production
frontend proxies strip this field regardless of backend response.

For production configure:

- `INVITATION_DELIVERY_MODE=webhook`
- `INVITATION_SITE_URL=https://your-app.example` (must match frontend site origin)
- `INVITATION_WEBHOOK_URL=https://your-private-mail-adapter.example/send`
- `INVITATION_WEBHOOK_SECRET=<secret from your secret manager>`

`InvitationWebhookTransport` is the worker-only provider boundary. It POSTs JSON `{ to, subject, invitationUrl }` to the operator-configured HTTPS webhook
with `Authorization: Bearer <secret>`, no redirects, and an eight-second timeout.
Your adapter must authenticate that request, send the actual email, and return 2xx
only after accepting delivery. The URL uses `/invitations/accept#token=...`.
Production responses contain `developmentLink: null`. No provider credentials are
hardcoded or sent to the browser. Keep proxy/provider request-body logging and
analytics disabled for this flow, and never enable bearer-token/HTTP-wire logging.
Application Web/JDBC diagnostics default to INFO to avoid recording request bodies.
HTTP 201 now means the invitation and encrypted delivery job committed together and
are queued. HTTP runs after all database transactions/locks have ended. A timeout or
crash after provider acceptance may cause a retry with the same token and
`Idempotency-Key: projectflow-invitation-<job UUID>`. The receiver must durably
deduplicate that key for at least seven days to avoid duplicate email. No plaintext
token is stored; no resend/status endpoint is added. See the SEC-003 runbook below
for mandatory encryption-key/profile settings before enabling webhook mode.

Tests run with `./mvnw test` using disposable PostgreSQL 17 containers, including
V4, hashing, permissions/tenant isolation, verified email (not JWT metadata),
expiry/revocation/single-use, duplicate membership, acceptance concurrency,
concurrent owner demotions, lost inviter authority, delivery rollback, and task
unassignment. They do not migrate or mutate your configured live database.

## Phase 10: task activity, comments, and in-app notifications

V5 (`V5__task_collaboration.sql`) is additive and leaves V1–V4 unchanged. It adds:

- `task_comments`: scoped task FK, nullable author FK, plain-text body (1–5,000
  characters), optimistic integer version, creation/update/deletion timestamps,
  client request UUID and immutable UTF-8 SHA-256 request hash for idempotency.
- `task_activity`: scoped task/comment FKs, nullable actor FK, server-selected
  event type/field, safe before/after enum or assignee UUID values, and timestamp.
  Titles, descriptions, and comment bodies are **not** copied into activity.
- `comment_mentions`: exact member IDs with same-organization membership FKs.
- `notifications`: current member recipient FK, source activity FK, optional
  comment FK, kind, creation/read timestamps. No copied body, email, or title.

Composite FKs enforce tenant scope. Indexes support descending `(created_at, id)`
keyset pagination and unread counts. Unique source/recipient constraints prevent
repeated delivery; mention notifications are unique per comment/recipient across
edits, even after a mention is removed and re-added. Removing mention text does not
recall an already delivered notification. Deleting the comment does remove its
mention notifications. A genuinely new assignment after reassignment is a new
source event and may notify that recipient again.

TaskService records TASK_CREATED, STATUS_CHANGED, PRIORITY_CHANGED,
ASSIGNEE_CHANGED, and TASK_EDITED (title/description/dueDate). Unchanged fields do
not emit events. Phase 9 member removal also records FK-driven task unassignment.
Comment creation/edit/deletion emit their own events. All source writes, activity,
mentions, and notifications share the same transaction; failures roll back the
entire action. The recorder requires an existing transaction. Actor/scope always
come from verified JWT and authorized objects; no public event-write API exists.
Assignment recipients and mentions must be current same-organization members, and
the actor is never notified about their own action. No background delivery queue,
email, WebSocket, realtime subscription, or task-change backfill is added.

Task scope: `/api/v1/organizations/{org}/projects/{project}/tasks/{task}`.

| Method | Suffix | Access / response |
| --- | --- | --- |
| GET | `/activity` | Any current organization member; activity page |
| GET | `/comments` | Any current organization member; comment page including tombstones |
| POST | `/comments` | Any current member; `{ "body": "...", "requestId": "<uuid>" }`; 201 comment |
| PATCH | `/comments/{comment}` | **Author only**; `{ "body": "...", "version": 1 }`; 200 updated comment |
| DELETE | `/comments/{comment}?version=1` | **Author only**; 204; already deleted is idempotent |

Notification scope: `/api/v1/organizations/{org}/notifications`.

| Method | Suffix | Access / response |
| --- | --- | --- |
| GET | base | Current caller's notification page only |
| GET | `/unread-count` | `{ "count": 0 }`, current caller only |
| PATCH | `/{notification}/read` | 204, current recipient only, read timestamp set once |

All list endpoints accept `limit` (default 20, 1–50) and optional `before` cursor,
returning `{ "items": [...], "nextCursor": "..." | null }`. Sorting is fixed to
`created_at DESC, id DESC`; there is no caller-supplied SQL sort expression. Cursors
encode timestamp and UUID, are validated, and are always applied inside the caller's
scope. They confer no authority. Notification DTOs expose only ID, organization,
project/task IDs, kind, creation time, and read time; all destinations are resolved
through the scoped task/activity relations.

Comment mentions use `@[<canonical-user-uuid>]`, not display names. The server
resolves up to 20 distinct mentioned IDs against current memberships and locks
those memberships through commit. Bare `@Display Name` is literal text. Unknown or
other-organization IDs fail generically with 400 `INVALID_MENTION`. Body markup is
plain text; the browser renders it as text, never HTML. Comment DTO/input diagnostic
strings redact bodies, and existing Web/JDBC logging remains at INFO.

POST request IDs are scoped to organization/task/author. Replaying the same request
and normalized body returns the current comment without creating another event or
notification, including after later edits/deletion. Reusing a key with different
content is 409 `IDEMPOTENCY_CONFLICT`. Edits/deletions use the displayed version;
stale writes are 409 `COMMENT_VERSION_CONFLICT`. Only authors can edit/delete:
OWNER/ADMIN have **no moderation override**. A deleted comment cannot be edited
(410 `COMMENT_DELETED`). Scope misses are 404; wrong-author writes are 403
`COMMENT_AUTHOR_REQUIRED`; invalid bodies, bounds, and cursors are 400. All routes
require authentication. Membership and task row locks protect writes from concurrent
revocation/reassignment; reads independently recheck membership and object scope.

Retention: comment deletion clears the current body, removes mentions/mention
notifications, and leaves a tombstone plus body-free activity. Membership removal
retains comments/activity but cascades that recipient's notifications and mention
edges. User-profile deletion, where existing creator FKs permit it, nulls actor and
author references; display names are joined from profiles rather than snapshotted.
Task/project/organization deletion cascades its comments, activity and notifications.
There is no scheduled expiry/purge; backup and database storage reclamation policies
are operational concerns, not guarantees of immediate physical erasure. Direct DBA
changes outside the application are not an audited source. Old tasks gain history
only from new actions after V5, rather than invented historical events.

Run `./mvnw test`: PostgreSQL 17 Testcontainers validate all migrations and cover
scope/authentication, author-only control, exact event values, mentions, notification
privacy/read state, stable pagination, Unicode-safe and concurrent retries, member
removal, cascade retention, and failures that roll back source/activity/notification
writes together. Do not start the live backend just to validate V5. Before manual
testing, explicitly choose a development database; normal startup there applies V5.
A separately restricted runtime DB role needs the applicable DML on the new tables
(and existing organization/task row-lock privileges); this migration changes no
Supabase configuration or role grants and needs no new Auth-table access.

## Phase 11: sprint planning and Agile workflows

V6 (`V6__sprint_planning.sql`) adds scoped `sprints` and `sprint_history` tables,
nullable task `sprint_id` and `story_points`, and task audit vocabulary for planning
changes. V1–V5 are unchanged. Existing tasks keep their IDs and initially have no
sprint or estimate. A composite task→sprint FK enforces the **same organization and
project**. A PostgreSQL partial unique index on project ID where status is ACTIVE
prevents two active sprints, including concurrent requests. Dates are calendar dates
in years 0001–9999 with end >= start; name is nonblank, <=150 characters before
trimming; optional goal is nullable and <=2,000 characters. Past/future dates are
allowed; explicit lifecycle actions determine actual started/completed timestamps.

Sprint lifecycle is **PLANNED → ACTIVE → COMPLETED**. Multiple planned/completed
sprints are allowed. Only planned metadata can be edited. Starting and completing
are explicit manager actions; completed sprints cannot restart. No delete/cancel
endpoint is added. OWNER/ADMIN may create/edit/start/complete and plan tasks; all
current organization members may read. MEMBER's existing assigned-task status-only
permission remains unchanged, and cannot be used to assign sprints or estimates.
Actors are JWT-derived; client status, ownership, audit, and progress fields are
rejected. Every operation checks current membership and complete object scope.

Base: `/api/v1/organizations/{org}/projects/{project}`.

| Method | Path | Result |
| --- | --- | --- |
| GET / POST | `/sprints` | Ordered sprint array / create planned sprint (201 + Location) |
| GET / PATCH | `/sprints/{id}` | Sprint including progress / partial planned metadata edit |
| POST | `/sprints/{id}/start` | Start planned sprint, 200 updated sprint |
| POST | `/sprints/{id}/complete` | Atomic completion, 200 sprint with historical progress |
| GET | `/sprints/{id}/progress` | Server-derived progress metrics |
| GET | `/sprints/{id}/history` | Ordered lifecycle audit and completion decisions |
| GET | `/backlog` | Unscheduled tasks, independent of their Kanban status |
| PATCH | `/tasks/{task}/planning` | Partial `{ sprintId, storyPoints }`, 200 updated task |

Create body: `{ "name": "Sprint one", "goal": "Outcome", "startDate": "2027-01-01",
"endDate": "2027-01-14" }`. PATCH accepts any nonempty subset of those fields; null
goal clears it. Planning accepts sprint UUID or null (backlog), and an estimate from
**1, 2, 3, 5, 8, 13, 21**, or null (unestimated). Omitted fields are preserved. Tasks
can enter planned or active sprints only. Completed-sprint task associations and
estimates are locked, so completed tasks remain associated. Existing task creation
and PATCH bodies are unchanged; task responses add nullable `sprintId`/`storyPoints`.
New tasks are unscheduled; planning is always a separate explicit action.

Completion must include an explicit unfinished-work decision when any task is not
DONE:

```json
{ "unfinishedAction": "BACKLOG" }
```

or:

```json
{ "unfinishedAction": "SPRINT", "destinationSprintId": "<planned-sprint-uuid>" }
```

The destination must be another PLANNED sprint in the same organization/project.
Active, completed, unknown, foreign, or self destinations fail safely. DONE tasks
stay in the source; unfinished tasks retain status, assignee, estimates, comments,
mentions, and notifications. No status reset or assignment notification occurs.
If no unfinished tasks exist, `{}` (or NONE with no destination) can complete the
sprint. Existing lifecycle transitions reject repeats rather than creating duplicate
history. No write is automatically retried.

Planning/lifecycle mutations lock the scoped project `FOR NO KEY UPDATE` after a
membership share lock. Completion additionally locks all source task rows in ID
order, synchronizing with ordinary task status edits, then recomputes its metrics.
Snapshot storage, all task transfers, task activity, terminal state, and lifecycle
history share one transaction. The unique active index is an additional database
backstop. Partial independent task planning and planned metadata edits preserve
omitted fields; optimistic versions for these planning endpoints are not included.

Progress fields: totalTasks, completedTasks (status DONE), remainingTasks,
totalStoryPoints, completedStoryPoints, remainingStoryPoints, completionPercentage.
Unestimated tasks count toward task totals but contribute zero points. Percentage
is **task-based**, rounded to two decimal places; empty sprints show 0%. Planned and
active progress is live. Completion stores immutable original counts/points **before**
unfinished work moves out. Completed reporting always uses that snapshot, so an
unfinished transfer cannot make the source appear 100% successful. Existing all-task
status/title/assignee edits remain allowed by the earlier permissions, including on
a previously completed task; they do not rewrite historical results.

`sprint_history` stores CREATED/UPDATED/STARTED/COMPLETED, actor, timestamp, explicit
completion choice, destination, and number moved. Task activity separately records
SPRINT_CHANGED/ESTIMATE_CHANGED with safe old/new UUID or point values; lifecycle
entries are not inserted as unrelated task events. No extra notifications are sent.
There is no task content snapshot, sprint burndown, velocity, manual ordering, or
story-point-based completion percentage. Lists currently use stable createdAt/id
ordering without pagination, consistent with the existing project task list.

Retention: project/organization deletion cascades sprints, tasks, and sprint history.
Sprint FK restrictions prevent silently deleting an associated sprint or historical
destination. Nullable actor/creator references can survive profile deletion where
other existing FKs permit it. Completed counts survive subsequent task changes;
no retention job or hosted database configuration change is introduced. A restricted
runtime role needs the new table DML, SELECT/UPDATE on the new task columns, and
existing row-lock permissions; V6 grants no
roles or Auth-table privileges.

Before adding/running migrations, **stop the backend**: DevTools can restart and
apply Flyway changes automatically. V6 was created with no Java backend running and
validated only in disposable PostgreSQL 17 Testcontainers. For manual testing,
explicitly select an isolated development database before starting the backend;
never use hosted/shared production data for these checks. Run `./mvnw test` for
sprint validation, role/tenant isolation, concurrent starts and the unique index,
completion choices/destinations, atomic rollback, estimates, snapshots, collaboration
preservation, and project deletion, alongside all existing regression tests.

## Phase 12 — project analytics (read-only)

Authenticated GET endpoints under
`/api/v1/organizations/{organizationId}/projects/{projectId}/analytics`:

- `/overview`: current task totals, status distribution, overdue/unassigned open
  counts, estimate coverage, story points, and completion percentage.
- `/sprints`: all-time completed count, live active-sprint progress, the latest six
  completion snapshots (ascending completedAt/id), average velocity and sample size.
- `/workload`: current project assignments grouped by member, completed/open counts,
  remaining estimated points and coverage, plus unassigned totals/open counts.

All existing organization roles can read projects in their organization. Each
request checks membership before a project lookup scoped by both IDs; inaccessible
organizations/projects return the existing generic 404 convention. Aggregations
also filter both IDs, and workload joins current organization memberships. Responses
expose only needed identifiers, member names and aggregates, never emails, comment
content or tokens. GETs use read-only repeatable-read transactions, SQL aggregates
and a fixed number of queries (no per-member queries). Success responses are
`Cache-Control: no-store`. No write operations, migrations, new permissions, or
external reporting services are introduced. Existing project/task indexes apply.

Definitions:

- DONE is completed; IN_PROGRESS and TODO are individual status counts. Distribution
  includes BACKLOG and IN_REVIEW separately. Outstanding/active workload means all
  non-DONE statuses. Completion is DONE / total * 100, rounded to two decimals;
  empty projects return zero counts and 0%.
- Overdue is non-DONE with due_date strictly before the current **UTC date**, returned
  as `asOfDate`; today, future dates and missing dates are not overdue.
- Current total effort sums known story_points across all project tasks. A missing
  estimate is excluded, never inferred. `estimatedTasks` supplies coverage; total
  points is null when no task is estimated. Workload similarly returns null remaining
  points when no outstanding assigned task has an estimate, with
  `estimatedActiveTasks` and `activeTasks` describing coverage.
- Completed sprint results use only V6 persisted snapshots, captured before moving
  unfinished tasks. Scope points are **scope at completion**, not the original plan
  or start commitment, which was not recorded. Changes to tasks after completion
  do not rewrite analytics history. Snapshot points are null when snapshot total
  points is zero (no estimates); completed points can correctly be zero when scope
  was estimated and none finished. Historical estimate coverage is unavailable.
- Velocity is the arithmetic mean of **completed snapshot points** among estimated
  sprints within the latest six completed sprints, rounded to two decimals. Estimated
  sprints with zero completed points are included; sprints without estimates are
  excluded. No qualifying sprint means null velocity and zero samples. Task
  completion trends use each snapshot's completed / total tasks, including empty
  sprints as 0%. All-time completed count is separate from this bounded window.
- Workload includes current organization members with tasks assigned in this project,
  ordered by name then UUID. No project-membership table exists. Completed tasks
  remain attributed to their **current** assignee, not an inferred historical worker.
  Unassigned includes completed tasks; unassignedOpenTasks excludes them.
- UI health says “Needs attention” when overdue or unassigned outstanding work exists,
  “No work to assess” for an empty project, otherwise “No current flags”. It is not
  an employee score or schedule forecast.

Limits: there is no original commitment/burndown reconstruction, historical member
attribution, prediction, export, or cross-project reporting. Separate HTTP resources
are refreshed together but do not share a cross-request database snapshot. Workload
is unpaginated, consistent with existing project task/member lists; sprint history is
bounded to six. Existing deletion/retention rules apply: deleting a project removes
its tasks and sprint snapshots; analytics adds no extra retained copies.

Validation: `./mvnw test` uses disposable PostgreSQL 17 Testcontainers by default,
including all six existing migrations; do not supply a live/shared
`test.database.url`. Analytics tests cover empty/missing data, UTC overdue boundaries,
status/point/workload aggregates, completed snapshots and zero/missing velocity,
recent-window limits, role access, authentication and cross-tenant/project isolation.

## Phase 13B.2 — Stage 1 pagination foundation

`com.projectflow.backend.pagination` provides opt-in helpers only. No existing
controller, repository, endpoint response or frontend consumer has been migrated.
Existing collaboration pagination remains unchanged: `limit` (default 20, max 50),
`before`, descending timestamp/UUID order, and `{items,nextCursor}`. Its legacy
cursor must not be sent to the new decoder, or vice versa.

The new contract uses `limit` (default **20**, inclusive range **1–50**) and an
optional `cursor`, returning `{ "items": [...], "nextCursor": null | "..." }`.
`PageRequest.parse(null)` uses the default; explicit empty, signed, padded,
leading-zero, fractional, non-ASCII and oversized limits produce HTTP 400
`INVALID_INPUT`. Invalid supplied cursors produce 400 `INVALID_CURSOR` with a fixed
message; never fall back to page one. A null cursor means the first page.

`CursorScope` is built by the server from a fixed resource name, fixed order and a
canonical sorted context map. Include organization, project and other parent IDs,
recipient/caller ID where results are user-specific, and **every normalized filter**.
For organization listings include the authenticated caller. Use explicit values for
absent filters; never derive authoritative scope from the cursor. Context keys are
restricted identifiers, at most 16 entries, with values at most 512 Java characters.
Do not put credentials, invitation tokens, email addresses or comment content into
scope or boundary values. Member names are allowed only as necessary name-sort keys.

Cursor v1 is canonical, unpadded Base64URL, at most **1024 characters**, encoding
big-endian binary fields:

1. Version byte `1`, order byte (`0` CREATED_ASC, `1` CREATED_DESC, `2` NAME_ASC).
2. A 32-byte SHA-256 digest of the length-delimited resource, order name and sorted
   context (Java DataOutputStream UTF fields plus context-entry count).
3. Timestamp orders: signed 64-bit epoch seconds and 32-bit nanoseconds; or NAME_ASC:
   unsigned 16-bit UTF-8 byte length followed by the exact name bytes.
4. UUID as two 64-bit halves, providing the final unique sort tie-breaker.

Timestamp boundaries normalize to UTC, accept years 1–9999 and preserve PostgreSQL
microseconds exactly. Finer precision is rejected, not rounded. Name boundaries
retain database text exactly (max 150 Java characters), rejecting malformed Unicode.
Decoder validation includes version/order/context, canonical Base64URL, lengths,
UTF-8, timestamp range/precision, truncation and trailing data. Wire codes are fixed;
changes to format or scope canonicalization require a new version.

**Opaque is a client contract, not encryption or signing.** These cursors are
forgeable continuations, not authorization credentials. Scope matching prevents
accidental replay across contexts; an attacker can recompute an unsigned digest.
Always recheck authentication, membership, roles and parent relationships on every
page, and apply tenant/user predicates independently in SQL. Cursor contents are not
secret and must not be logged unnecessarily. No signing keys/configuration are added.

Future controller integration (not implemented in Stage 1):

- Accept only documented query keys; reject duplicate/ambiguous parameters. Pass the
  raw limit string to `PageRequest.parse` instead of silently coercing it.
- Authenticate and authorize as before. Build normalized `CursorScope` from that
  authorized request; decode the optional cursor and require the expected position
  type for the server-selected order. Do not accept arbitrary client SQL sorting.
- Call a dedicated paginated repository method with authorized scope, filters,
  decoded position and `request.fetchLimit()` (at most 51).
- Map validation failures through existing ApiErrors; do not return/log raw cursors.

Future repository integration:

- Apply all tenant, parent, recipient and filter predicates **in SQL before LIMIT**.
- CREATED_ASC: `(created_at,id) > (?,?) ORDER BY created_at ASC,id ASC`.
  CREATED_DESC: `(created_at,id) < (?,?) ORDER BY created_at DESC,id DESC`.
  NAME_ASC: `(full_name,id) > (?,?) ORDER BY full_name ASC,id ASC` using the same
  database collation and a non-null name. Never compare UUIDs/text with Java ordering
  as a substitute for database ordering.
- Bind cursor positions and `LIMIT ?`; never interpolate client-controlled SQL.
  CursorCodec preserves precision but does not execute queries or generate SQL.
- Pass the already bounded, ordered result to `Page.fromFetched(rows,request,...)`.
  It returns at most `limit`, derives continuation from the **last returned row**,
  omits the lookahead row, and rejects results larger than `limit+1`. It does not
  implement pagination by slicing an unbounded database result.
- Arrays are defensively copied; empty/exactly-full terminal pages have null
  nextCursor. No COUNT query, offset, automatic full traversal or snapshot guarantee
  is introduced. Concurrent inserts/deletes/filter/name changes can affect traversal;
  clients should deduplicate and reset cursors when scope/filter changes.
- Keep full transactional bulk operations (sprint completion, member cleanup) separate
  from future paginated API reads. Never silently process only the first page.

Using the new envelope on an existing array endpoint is a deliberate future API
change requiring coordinated proxy/UI updates. Stage 1 adds none of those changes,
no schema changes and no migration. Do not retrofit collaboration's legacy cursor
without an explicit compatibility plan.

Run only the local, database-free foundation tests with:
`./mvnw -o -Dtest=PaginationTests test` from `backend/`. These plain JUnit tests do not
start Spring, use a datasource, run Flyway or contact Supabase. Offline mode uses
existing cached dependencies; it fails if required artifacts are unavailable.

### Phase 13B.2 — Stage 2A task and backlog pages

Only these collection GET responses now use scoped task pages:

- `/api/v1/organizations/{organizationId}/projects/{projectId}/tasks`
- `/api/v1/organizations/{organizationId}/projects/{projectId}/backlog`

Accepted query keys are `limit` (default 20, max 50), `cursor` and optional `status`
(BACKLOG/TODO/IN_PROGRESS/IN_REVIEW/DONE). Tasks additionally accept `sprint=all`
(default), `backlog`, `active`, or a canonical sprint UUID in that same project.
The backlog route is always unscheduled work and rejects a `sprint` query parameter.
Unknown/duplicate parameters, malformed values and invalid cursors return controlled
400 errors. Missing membership/project/sprint returns the existing generic 404.

Responses contain `organizationId`, `projectId`, normalized `sprint`, nullable
`appliedSprintId` (resolved for active/explicit sprint), nullable `status`, `items`,
`nextCursor`, and `counts` with all five status keys. The sum of `counts` is the total
for **all matching tasks**, not just the current page. Both page rows and counts use
the same tenant/project/sprint/status filters, inside one read-only repeatable-read
transaction. Status filtering also applies to counts; other status keys are zero.
Counts omit the continuation predicate. No active sprint means an empty page and
zero counts. Explicit foreign/missing sprint IDs are rejected.

Example requests: `/tasks?limit=20&sprint=active`,
`/tasks?status=TODO&limit=50&cursor=<nextCursor>`, or `/backlog?limit=20`.
Rows are ordered by database `(created_at ASC,id ASC)` with a bound tuple `>` cursor
predicate and SQL `LIMIT limit+1`. Backlog SQL applies `sprint_id IS NULL` before LIMIT;
no Java filtering of the full project list is used by the backlog API. Cursor scope
includes resource (task vs backlog), organization/project, status, requested sprint
filter and resolved sprint identity. Changing the active sprint invalidates its old
cursor; refresh without a cursor to start the new view. All Stage 1 cursor warnings
and precision guarantees apply.

This is a coordinated list-contract change; task creation, individual GET/PATCH,
member lists, sprint lists/history/lifecycle, analytics and collaboration contracts
are unchanged. Full transactional sprint completion/member cleanup never use these
paged reads. Obsolete internal task/backlog full-list helpers have been removed; there is no
unbounded compatibility fallback. No migration or index change is introduced. Current scoped task/sprint
indexes apply; COUNT/GROUP BY still scans matching work and is not made constant-cost
by pagination. Rate limits, statement timeouts and other collection endpoints remain
separate stages.

Frontend consumers must validate the envelope and scope, load pages explicitly,
show authoritative counts, and treat loaded rows as a partial live view. Each request
has a consistent snapshot; a sequence of page requests is not one shared snapshot.
Concurrent membership/filter changes can affect traversal; refresh resets the view.

`TaskPaginationIntegrationTests` covers default/max/terminal pages, timestamp ties,
filters before limits, cursor scope/resource/filter/active-sprint mismatches, revoked
membership, backend parameter validation, off-page task GETs and bulk operations with
51 tasks. Run with the existing disposable Testcontainers defaults, never a hosted
`test.database.url`. `PaginationTests` remains database-free.

### Phase 13B.2 — Stage 2B sprint pages

`GET /api/v1/organizations/{organizationId}/projects/{projectId}/sprints` now accepts
`limit` (default 20, max 50), optional `cursor`, and optional comma-separated `status`
from PLANNED, ACTIVE, COMPLETED. Omission selects all three. Status sets are sorted
canonically; duplicates, unknown values, empty segments, duplicate query keys and
unknown parameters are rejected. Cursor resource is `sprints`, bound to organization,
project, normalized status set and CREATED_ASC order; equivalent status permutations
share the same cursor scope. Existing Stage 1 validation and precision rules apply.

Example: `/sprints?status=PLANNED,ACTIVE&limit=20`, followed by the same filters with
`cursor=<nextCursor>`. Response:
`{organizationId,projectId,statuses,items,nextCursor,activeSprintId}`. Items retain the
existing Sprint DTO. `activeSprintId` is a project-wide lookup independent of page,
status filter and cursor; null is verified absence, not a failed lookup fallback.
A filtered empty page does not imply there are no sprints or no active sprint.

The read-only repeatable-read transaction first authorizes access, selects at most
limit+1 **metadata-only** rows in `(created_at,id)` ascending order, and uses Page to
remove lookahead. One grouped query aggregates **all** matching tasks for only the
returned PLANNED/ACTIVE IDs, scoped again to organization/project. It is skipped if
none are returned. Completed results come from persisted snapshots without a task
join. No aggregation occurs for lookahead/off-page sprints. No per-sprint query loop
is introduced. An independent active-ID query completes the same snapshot.

Single-sprint GET, progress, history, analytics and all lifecycle writes retain their
contracts. In particular, completion still locks/processes every source task and
saves snapshots before unfinished transfer. Existing indexes are reused; there is
no schema or Flyway change. List arrays are no longer accepted by coordinated frontend
consumers. Other collection endpoints are outside this stage.

Tests: `SprintPaginationIntegrationTests` covers empty/default/max/terminal pages,
microsecond/UUID ties, status filtering before limits, equivalent filter scopes,
malformed/cross-tenant/cross-project/resource cursors, revoked membership, off-page
active metadata, full 51-task progress and snapshot immutability. Its barrier-controlled
concurrent completion proves one list response cannot combine pre-completion rows
with post-completion active metadata. Existing concurrent-start, rollback, transfer,
analytics and 51-task cleanup regressions continue to run against disposable fixtures.
Separate page requests remain a live traversal, not a shared historical snapshot.

### Phase 13B.2 — SEC-002 remaining collections and final review

All nine originally unbounded collection endpoints now use database-level keyset
pagination. The following six complete the task/backlog/sprint work above. This
section supersedes earlier statements that members, history, and other lists are
unchanged or out of scope. Deploy the frontend and backend contracts together.

| GET path (under `/api/v1`) | Root query order / scope | Response metadata beyond `items,nextCursor` |
| --- | --- | --- |
| `/organizations` | `o.created_at,o.id` ASC; caller membership | `totalCount` of caller memberships |
| `/organizations/{org}/projects` | `created_at,id` ASC; org membership | `totalCount` of org projects |
| `/organizations/{org}/members` | `u.full_name,u.id` ASC; org membership; optional `q` | filtered `totalCount`, global `memberCount,ownerCount`, normalized `q` |
| `/organizations/{org}/invitations` | `created_at,id` ASC; current OWNER/ADMIN | `totalCount`, including expired/revoked/accepted records |
| `/organizations/{org}/projects/{project}/analytics/workload` | eligible `u.full_name,u.id` ASC; org/project membership | eligible member `totalCount`, `organizationId,projectId,unassignedTasks,unassignedOpenTasks` |
| `/organizations/{org}/projects/{project}/sprints/{sprint}/history` | `created_at,id` ASC; org/project/sprint existence | `totalCount` of lifecycle records |

These GETs accept only `limit` (default **20**, max **50**) and `cursor`; members
also accepts `q` (max 100 characters, stripped/lowercased, case-insensitive literal
substring of full name). Search filters before LIMIT. Unknown or repeated query
keys, noncanonical limits, control characters in search, and invalid cursors are
400 errors. Sort order is server-defined; no client SQL sort expressions.

Example requests:

```text
GET /api/v1/organizations/{org}/members?q=alex&limit=20
GET /api/v1/organizations/{org}/members?q=alex&limit=20&cursor=<nextCursor>
GET /api/v1/organizations/{org}/projects/{project}/analytics/workload?limit=20
GET /api/v1/organizations/{org}/projects/{project}/sprints/{sprint}/history?limit=20
```

Example member response (illustrative identifiers):

```json
{"items":[{"id":"00000000-0000-4000-8000-000000000001","fullName":"Alex","role":"MEMBER"}],"nextCursor":null,"totalCount":1,"memberCount":61,"ownerCount":2,"q":"alex"}
```

`items` replaces workload's former `members` array. Workload items retain the exact
existing member aggregate fields. All other item DTOs retain their prior display
fields. `GET /organizations/{org}` now includes the caller's `membershipRole` so
off-page selection retains permission-aware UI. Scoped
`GET /organizations/{org}/members/{memberId}` resolves one selected member, returning
only `id,fullName,role`; a nonmember or foreign member is hidden by 404.

`CollectionRequest` reuses PageRequest/CursorCodec/CursorScope. Cursors are canonical
unpadded base64url (max 1024 characters), version 1, order code, SHA-256 canonical
scope fingerprint, timestamp (seconds + microseconds-compatible nanos) or UTF-8 name,
and UUID. Resources cannot reuse each other's cursors. Scope includes caller for
organization lists; organization for projects/invitations; organization and `q`
for members; organization/project for workload; organization/project/sprint for
history. Cursors are opaque continuations, **not signed credentials or secrets**.
Current database membership/role is independently checked on every request.

Each list transaction uses repeatable read for page/count consistency, fetching at
most limit+1 root rows and trimming lookahead with Page. COUNTs intentionally ignore
cursor boundaries. Workload first pages eligible current members with project tasks,
then aggregates **all** scoped tasks for only returned member IDs in one grouped
query; no per-member query loop and no source-task LIMIT. Full-project unassigned
summaries are independent of member pages. History checks parent existence directly,
without computing current sprint progress. Completed sprint snapshots and lifecycle
writes remain unchanged.

Final resource review:

- Tasks/backlog filter org/project/status/sprint before `(created_at,id)` LIMIT;
  backlog includes `sprint_id IS NULL`. Status badges use authoritative grouped counts.
- Sprints limit metadata first, aggregate all tasks only for returned noncompleted
  IDs, read completed snapshots, and resolve project-wide active ID independently.
- The six collections above bound root reads and responses; no full-list fallback
  endpoints remain. Request scopes are checked again on every page.
- Existing collaboration pages are already SQL-bounded (20/50). Sprint analytics
  limits completed history to six and one active sprint. Overview/status counts and
  unassigned/count summaries are bounded responses but still scan scoped data.
- Member search/name sorting, eligibility EXISTS, exact COUNTs, and large project
  aggregates can remain expensive as tenants grow. Existing indexes are reused;
  measure plans/latency on representative isolated datasets before proposing indexes.
- Sprint completion/transfer and membership cleanup still process **every** affected
  task atomically. Their locks, audit records, memory/transaction/WAL cost can grow
  with project size; paginated read helpers are not used to truncate them. Existing
  51-task and concurrent lifecycle/rollback tests remain in the suite.
- No migration, schema, rate-limit, timeout, pool, authentication, invitation delivery,
  or hosted Supabase configuration changes are part of this implementation.

`CollectionPaginationIntegrationTests` adds tied-boundary traversal, defaults/max,
strict parameter rejection, cursor scoping, global counts, member search and identity
lookup, last-owner preservation, manager-only historical invitations, all-task workload
aggregates, chronological history and access revocation. It runs only with disposable
local PostgreSQL fixtures by default, alongside all existing security/lifecycle tests.

### Phase 13 final hardening

See [SEC-004/005/006 implementation and validation](../docs/PHASE-13-security-hardening.md).
Membership removal now acquires organization UPDATE before child locks; normal
project/task/comment writers acquire compatible organization KEY SHARE before
membership SHARE. A deterministic legacy-order test reproduces PostgreSQL 40P01;
service concurrency tests preserve authorization, complete cleanup and audit state.
No schema change is required for SEC-004. SEC-003 uses the encrypted V7 outbox below. Browser-role isolation
(SEC-001) does not establish least privilege for the unverified runtime database role.
The new CI uses Java 25 and disposable PostgreSQL fixtures, builds the backend and
scans its packaged dependencies, without hosted database credentials.


## SEC-003: transactional invitation outbox operations

V7 adds `projectflow.invitation_delivery_outbox` and `invitation_outbox_nonces`.
Existing V1–V6 checksums, invitation records, authorization, acceptance and pagination
contracts are unchanged. Existing invitations have no jobs and are never backfilled.
The development link flow remains hash-only, gated to dev/nonproduction loopback.
Disabled mode still returns sanitized 503. Never configure a test run with hosted DB
credentials. The dedicated outbox integration fixture always creates its own container.

In addition to the webhook variables above, provide:

| Environment variable | Required value/default |
| --- | --- |
| `INVITATION_OUTBOX_KEYS_JSON` | Secret JSON object mapping full lowercase SHA-256 key fingerprints to standard-base64 encoded 32-byte keys; max 8 |
| `INVITATION_OUTBOX_ACTIVE_KEY_ID` | Fingerprint of the active encryption key in that map |
| `INVITATION_DELIVERY_PROFILE_ID` | Immutable version ID for the current site/webhook configuration, e.g. `mail-v1` |
| `INVITATION_DELIVERY_PREVIOUS_PROFILES_JSON` | Optional object mapping old IDs to `{siteUrl,webhookUrl,secretEnv}`; max 7; secretEnv names start with `INVITATION_WEBHOOK_SECRET` |
| `INVITATION_OUTBOX_WORKER_ENABLED` | `false`; explicitly enable on designated worker instances |
| `INVITATION_OUTBOX_CONCURRENCY` | `2`, allowed 1–8 |
| `INVITATION_OUTBOX_POLL_MS` | `2000`, allowed 1000–60000 |

Generate dedicated random key material with `openssl rand -base64 32` **inside a
trusted secret provisioning workflow**; compute SHA-256 of the decoded 32 bytes for
its ID. Never paste output into source, shell arguments, tickets or logs. Inject keys
through the secret manager/environment outside database backups. Do not reuse Auth,
JWT, database or webhook secrets, keys across environments, or a key with a different
nonce registry. Missing/invalid active keys/profiles prevent webhook startup. Missing
historical keys/profile mismatches pause those jobs and alert; expiry cleanup needs
no encryption key. Keep heap dumps, HTTP wire/body logging, SQL parameter diagnostics
and Actuator environment/configprops value exposure disabled. Health HTTP exposes no
outbox details. The backend creates no public operator/status endpoint.

Deployment: verify no existing backend/DevTools watcher is running before introducing
migration/classes, or use an isolated build checkout. Do not restart existing processes
as part of this local sprint. For an authorized deployment, apply additive V7 with the
migration operator; provision runtime DML on the two new tables without expanding
browser/Auth privileges. Pause invitation creation and drain old synchronous binaries;
start enqueue/cancellation code with workers OFF, validate queue/keys/profile, enable
a worker, then resume creation. Ship the UI wording with it. Invalid configuration
never falls back to synchronous sending. A paused worker may accumulate jobs, so
queue alerts must be active before enabling creation.

Rotate by distributing new B plus old A to all API/worker instances first; then switch
active ID to B. Old jobs drain under A. No in-place re-encryption or key relabeling.
Retain A for live jobs and the backup recovery window (at least seven days); target
monthly rotation or before one million encryptions per key. Never purge nonce ledger
rows just because jobs were deleted. Destroy a retired key permanently before a
controlled bounded purge of its unreferenced reservations. Registry/key loss or a
point-in-time restore requires a fresh active encryption key; restore old keys only
for decrypting eligible old jobs. Start restored workers OFF, reconcile provider
idempotency/deadlines, and never blindly replay old backups.

Rollback: stop new creation/claiming, allow in-flight HTTP/leases to settle, keep V7
and keys, and prefer a forward fix. An old binary lacks cancellation and may send
synchronously; before a downgrade, cancel/erase queued jobs under organization-first
locking and decide whether their invitations must also be revoked. Rotating an
exposed encryption key does not invalidate already emailed links: revoke all affected
still-valid invitations, including successful jobs, through an audited operator flow.
Logical erasure cannot remove old ciphertext from WAL/backups or Java string copies.

Workers reserve free capacity before SKIP LOCKED claiming; leases last 90 seconds.
HTTP has 5-second connect / 8-second request / 10-second hard cancellation limits.
At most eight claims, equal-jitter exponential backoff 15–30 seconds initially and
900–1800 seconds capped, and bounded Retry-After up to one hour. Delivery ends by the
earlier of 24 hours or invitation expiry. Terminal updates erase ciphertext atomically;
maintenance runs every minute even with workers disabled, recovering at most 100
leases/deadlines and purging 100 terminal rows older than 30 days per pass. An active
claim UUID and unexpired lease fence acknowledgments; stale results cannot resurrect
cancelled, deleted or re-leased jobs. SUCCEEDED means provider acceptance, not inbox
arrival. An in-flight send may race cancellation, but acceptance always rechecks access.

Operator visibility: warnings contain only fixed error codes, never recipient/token/
URL/key/ciphertext/provider text. Micrometer records `projectflow.invitation.delivery`,
`projectflow.invitation.outbox` (bounded measure tag), worker failures, stale results,
attempt duration and poll age. Configure protected export/alerts in deployment; this
change does not expose metrics anonymously or add an exporter dependency. Alert on
any crypto/config/auth failure, new DEAD jobs, queue age >300 seconds, unavailable
historical keys/profiles, rising recovery/lease failures, worker polling gaps and
cleanup lag. Check registry growth and rotate before the key-use limit.

Authorized DB operators may run these **read-only aggregates**, without selecting any
ciphertext, token hash, nonce, URL, email or secret:

```sql
SELECT state, count(*), min(created_at) AS oldest_created_at,
       count(*) FILTER (WHERE delivery_deadline < clock_timestamp()
                        AND state IN ('PENDING','RETRY','LEASED')) AS overdue
FROM projectflow.invitation_delivery_outbox GROUP BY state;
SELECT last_error_code, count(*) FROM projectflow.invitation_delivery_outbox
WHERE state = 'DEAD' GROUP BY last_error_code;
SELECT key_id, count(*) AS reservations FROM projectflow.invitation_outbox_nonces GROUP BY key_id;
```

For failed jobs, correct provider/key/profile configuration, then have the manager
revoke and create a fresh invitation through existing APIs. A DEAD pending invitation
continues to block duplicates until revoke/expiry; there is no silent token replacement.
Do not manually requeue terminal rows. See [design](../docs/SEC-003-outbox-design.md)
and [validation/manual checks](../docs/SEC-003-implementation-report.md).
