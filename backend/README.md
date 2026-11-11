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

`InvitationDelivery` is the replaceable service boundary. The provided adapter
POSTs JSON `{ to, subject, invitationUrl }` to the operator-configured HTTPS webhook
with `Authorization: Bearer <secret>`, no redirects, and an eight-second timeout.
Your adapter must authenticate that request, send the actual email, and return 2xx
only after accepting delivery. The URL uses `/invitations/accept#token=...`.
Production responses contain `developmentLink: null`. No provider credentials are
hardcoded or sent to the browser. Keep proxy/provider request-body logging and
analytics disabled for this flow, and never enable bearer-token/HTTP-wire logging.
Application Web/JDBC diagnostics default to INFO to avoid recording request bodies.
A timeout can mean delivery was accepted externally although the DB transaction
rolled back; that link will be invalid, and a manager can create a fresh invitation.
There is no automatic send retry, resend API, or plaintext-token outbox.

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
