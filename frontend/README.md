# ProjectFlow frontend

Next.js App Router, TypeScript, Tailwind CSS, and Supabase Auth.

## Local setup

1. Run `npm ci` in `frontend` (Node 24 is used by CI).
2. Copy `.env.local.example` to `.env.local` and replace the Supabase URL and
   publishable-key placeholders with your project's public settings. Never use a
   service-role key, JWT signing secret, database password, or private key here.
3. Keep `NEXT_PUBLIC_API_URL=http://localhost:8080` for the local backend.
4. Keep `NEXT_PUBLIC_SITE_URL=http://localhost:3000` for local confirmation links.
5. In Supabase Auth URL Configuration, set the local Site URL and allow
   `http://localhost:3000/auth/callback` as a redirect URL. Add the exact HTTPS
   production origin and callback URL before deploying.
6. Run `npm run dev` and open `http://localhost:3000`.

The `.env.local` file is ignored. The example is intentionally trackable.
`NEXT_PUBLIC_*` values are public configuration, not secrets; rebuild/restart after
changing them. For deployment, the API URL must be reachable from the Next.js
server (localhost means that server/container), and production origins must use HTTPS.

## Authentication and protection

- `/login`: password login through a Server Action using `signInWithPassword`.
- `/register`: validated full name, email, password, and confirmation through
  `signUp`. Full name is stored as Auth user metadata only. No
  `projectflow.app_users` row or organization membership is created.
- With email confirmation enabled, signup normally returns no session: the page
  asks the user to check their email. Default Supabase PKCE email links return to
  `/auth/callback`, which exchanges the code and redirects to the dashboard.
  Open the link in the same browser used to register, since PKCE needs that
  browser's verifier cookie. If the link opens elsewhere, confirm the email and
  sign in manually. Custom email templates must preserve the confirmation flow.
- With confirmation disabled, signup receives a session and opens the dashboard
  immediately. Account-existence responses remain intentionally generic.
- All authentication uses `@supabase/ssr` on the server, with HttpOnly,
  SameSite=Lax cookies and Secure cookies in production. There is no browser
  Supabase client or localStorage token store. Next.js Server Actions perform
  mutations with the framework's origin checks. Keep those checks enabled.
- `src/proxy.ts` refreshes sessions and propagates cookie changes to the request
  and response. The dashboard independently calls `getUser()` before rendering
  account content. A cookie or client-side redirect alone never grants access.
- `/api/users/me` independently verifies identity with `getUser()`, retrieves the
  session token only afterward, and sends it to Spring Boot's
  `/api/v1/users/me` using `Authorization: Bearer ...`. The browser receives only
  the user ID or a sanitized error, never the token. Requests and responses are
  uncached, with a 10-second backend timeout and redirects disabled.
- Logout uses a Server Action and signs out this browser's session. Already issued
  JWTs may remain valid at the backend until expiry. Other browsers stay signed in.

## Checks

```sh
npm run lint
npm run build
```

The production build uses Next.js's supported webpack option and Tailwind's
standard PostCSS plugin. This avoids a Turbopack CSS-worker port-binding failure
in restricted build environments. Development still uses Next.js's default bundler.

Manual checks with a configured Supabase project and running backend:

1. Open `/dashboard` signed out: protected content must not render; login opens.
2. Request `/api/users/me` signed out: HTTP 401 with a generic message.
3. Register with mismatched passwords: validation error; no signup request.
4. Register with email confirmation enabled: inbox instructions, then confirmation
   and login. Verify the full name appears only in Auth metadata.
5. Test incorrect credentials and unconfirmed email messages; submit buttons show
   pending state and prevent repeat submissions.
6. Sign in: dashboard shows email and the UUID verified by the backend.
7. Stop the backend: API error and retry appear, while logout remains usable.
8. Test backend 401: sign-in guidance appears without leaking provider details.
9. Sign out and reload `/dashboard`: access is denied. Test session expiry/refresh.
10. Check keyboard navigation and narrow mobile layouts.

## Scope and limitations

No organization authorization, application-profile provisioning, password reset,
confirmation-email resend, CAPTCHA, or MFA UI is included in Phase 4B. Configure
Supabase password policy, rate limits, email delivery, and confirmation settings
for production. Network failures during verification deny access. Live authentication
requires your environment and cannot be verified by lint/build alone.

## Login diagnostics

The login form invokes a Next.js Server Action, which calls Supabase Auth directly.
Spring Boot is contacted after login for authenticated profile and organization reads, and for explicit onboarding submissions.
If an existing account cannot sign in, ensure the frontend Supabase URL and
publishable key belong to the same project as the account and backend issuer.
Changing only the URL without its matching key is not sufficient. Restart Next.js
after updating local environment configuration; rebuild production artifacts.

Server-terminal diagnostics use the `[ProjectFlow auth]` prefix and include only
an allowlisted operation, an allowlisted error code (or `unknown`), and a numeric
HTTP status (or `null`). Provider messages, full errors, credentials, email
addresses, environment values, tokens, and cookie contents are never logged by
these diagnostics. Only `invalid_credentials` maps to email/password guidance;
configuration, rate-limit, and service failures receive distinct messages.
Cookie persistence failures in actions and callback handlers now propagate instead
of being silently ignored; read-only Server Components still rely on proxy refresh.

Run the error-mapping and diagnostic-redaction checks on Node.js 22.18+ with:

```sh
node --test tests/auth-errors.test.mjs
```

## Phase 5A profile API test (explicit POST only)

The authenticated Next.js server route `POST /api/users/me` forwards to Spring
Boot `POST /api/v1/users/me`. It reuses `verifiedSession()` (`getUser()` followed
by `getSession()`), keeping the access token on the server. Spring Boot still
validates the JWT normally. No dashboard load, GET request, or build creates a
profile. No organizations are created by this route.

The exact JSON body has **only** this field:

```json
{ "fullName": "Your Full Name" }
```

The name must be nonblank and at most 150 characters before trimming. The backend
trims it. IDs, creator fields, roles, and membership fields must not be supplied.
The backend returns HTTP 200 with the application profile; repeat requests preserve
an existing profile's name and timestamps.

**Wait for explicit approval before running the following live request.** After
approval, open the browser tab signed in to `http://localhost:3000`, and run this
in its developer console after replacing the sample full name:

```js
const response = await fetch("/api/users/me", {
  method: "POST",
  credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ fullName: "Your Full Name" }),
});
console.log({ status: response.status, body: await response.json() });
```

This prints only the status and sanitized profile/error JSON. Do not copy cookies,
tokens, passwords, or request headers. The browser supplies its existing HttpOnly
session cookies; the route requires an Origin matching `NEXT_PUBLIC_SITE_URL`
(default `http://localhost:3000`) and rejects cross-site requests. Calling it from
a shell without the browser session cannot test your authenticated account.

The route returns sanitized 400/401/409 errors for invalid input, failed
verification, or database conflicts, and 502 for other upstream/network failures.
A timeout can occur after the insert succeeds; no automatic retry occurs, and an
explicit retry is safe because provisioning does not overwrite a profile.

Offline handler tests use fake sessions and an in-memory fetch stub, with no
requests to Supabase, Spring Boot, or a database:

```sh
node --test tests/*.test.mjs
npm run lint
npx tsc --noEmit
```


## Phase 5B authenticated dashboard

Open `http://localhost:3000/dashboard` in your signed-in browser with Next.js and
Spring Boot running. The dashboard loads `GET /api/v1/users/me/profile` and
`GET /api/v1/organizations` concurrently on the Next.js server using the verified
Supabase session. Only allowlisted display fields reach client components; the
session and JWT never become client props. These reads are uncached and use a
10-second timeout with redirects disabled.

- The charcoal application shell has Overview, Projects, My Tasks, Team, and
  Settings views (`/dashboard?view=settings`, for example).
- The workspace selector shows actual API organization names and switches the
  displayed workspace. It does not grant access or change server memberships.
  The Phase 6B organization list includes the current caller’s `membershipRole`;
  unknown or missing roles disable project editing until permissions are refreshed.
- Overview displays the real profile, organization count, and selected workspace.
  Projects, tasks, and activity are not fabricated; unimplemented functionality
  is labeled Coming soon.
- Missing profiles receive a full-name onboarding form. An Auth metadata name is
  only a suggested field value; the profile is created only on explicit submit.
- Users with a profile and no organizations receive organization onboarding.
  Organization creation remains available in Settings after setup. Name/slug
  values are entered by the user; no organization or personal name is hardcoded.
- Forms retain server-side JWT forwarding and origin checks from Phase 5A, disable
  duplicate submissions, show safe HTTP results, and refresh API data on success.
- Authentication expiry, missing data, and API failures are distinct states.
  Refresh retries reads; it never creates a profile or organization.
- On mobile, the navigation menu uses an accessible native disclosure, supports
  Escape to close, and includes a workspace selector. Skip navigation, visible
  focus states, and reduced-motion styling are included.

Run `node --test tests/*.test.mjs`, `npm run lint`, `npx tsc --noEmit`, and
`npm run build` from `frontend`. Dashboard data tests use fake responses only and
cover successful reads, multiple memberships, onboarding states, rejected JWTs,
partial failures, malformed payloads, and secret-field filtering. Live signed-in
browser behavior should be checked locally; no automated test provisions live data.

Phase 5B does not implement project creation, Kanban, task management, a team
member directory, invitations, or profile editing. It changes no backend API,
Flyway migration, or dependency.


## Phase 6B: Projects

The Projects navigation item is now a real organization-scoped list, backed by the
Phase 6A API. It shows actual project names/descriptions/statuses, update dates,
and a detail dialog with creator ID and timestamps. No project or count is seeded.

Preview:

1. Start/restart Spring Boot with the uncommitted Phase 6A code and the additive
   Phase 6B `membershipRole` organization-list response. Keep the existing DB/Auth
   configuration. This implementation does not start or migrate the live backend.
2. Start Next.js with `npm run dev` from `frontend`, or use its existing dev server.
3. Sign in and open `http://localhost:3000/dashboard?view=projects`.
4. Choose an organization in the desktop sidebar or mobile workspace selector.
   An empty workspace shows an empty state; API/expiry failures have safe retry or
   sign-in guidance. Workspace switches reset dialogs and project data and cancel
   previous reads. Refresh retries reads only.
5. OWNER/ADMIN users can click **New Project**, enter a name, optional description,
   and status (initially Planned), then explicitly click **Create project**. Merely
   viewing the dashboard or opening a dialog performs no creation request.
6. Click an existing project row for details. OWNER/ADMIN can click **Edit project**
   and **Save changes**. Only changed fields are patched; clearing a nonempty
   description sends `description: null`. An unchanged form cannot submit.
7. MEMBER users can read list/details, with no New Project or Edit controls.
   Missing/unknown role data also fails closed. A backend 403 removes write controls
   and refreshes workspace permissions; the backend remains the authorization source.

The native modal dialog traps focus, supports Escape/Close when not saving,
restores focus on close, and locks background scrolling. Inputs have labels,
constraints, safe validation messages, and duplicate-submit guards. Status is shown
as text as well as color. Dates are displayed in UTC.

New authenticated Next.js routes:

- `GET/POST /api/organizations/{organizationId}/projects`
- `GET/PATCH /api/organizations/{organizationId}/projects/{projectId}`

They reuse the verified server-side Supabase session, forward its bearer JWT only
to Spring Boot, disable caching/redirects, and use a 10-second upstream timeout.
Mutations require same-origin JSON requests. IDs are validated in the URL; body
fields are allowlisted (`name`, `description`, `status`). Response projects must
match the requested organization/project IDs; unknown response fields and upstream
headers/errors are not relayed. A timed-out write is never automatically retried.
Tests use in-memory fetch/session fakes and isolated PostgreSQL containers only.

Validation from `frontend`: `node --test tests/*.test.mjs`, `npm run lint`,
`npm run build`, then `npx tsc --noEmit` (run TypeScript after build so generated
Next.js type files are stable). The TypeScript configuration permits `.ts` imports
for shared model/proxy helpers exercised by Node’s built-in test runner.

Signed-in browser layout/focus and live role scenarios still require manual QA.
No live creation requests are executed during checks; previewing empty workspaces
needs no project writes. Team, tasks, Kanban, deletion, search, and pagination remain
outside this phase.

## Phase 7: project task boards

Project rows now open a real Kanban board. **Project details** keeps the existing
project details/edit dialog accessible, and **All projects** returns to the list.
The board has Backlog, To Do, In Progress, In Review, and Done columns, with counts
from loaded tasks only. Card titles open task details. Managers can create/edit
all fields; assigned MEMBER users can save status only. Others have read-only
controls. The backend remains the authorization source on every request.

Managers see **New Task** with title, description, status (Backlog by default),
priority (Medium by default), optional due date, and optional assignee. The selector
loads actual application members from the new read-only organization endpoint.
If that read fails, assignment controls are disabled; existing assignments are
preserved, and new tasks can remain unassigned. No sample people or tasks are used.
Task/project/workspace IDs and creator IDs are never sent as ownership fields.

Each movable card has a native status select for keyboard/touch use. Desktop drag
and drop is also supported; payloads are checked against the current organization
and project before submitting. Both paths PATCH `{ "status": "..." }`. Cards move
only after a valid scoped server response. Failed saves show safe errors and retain
the previous state; writes are never automatically retried. Native dialogs retain
the Strict Mode close-event fix, focus handling, Cancel/Close, and saving guards.

New server-side routes (all use the verified Supabase server session):

- `GET /api/organizations/{organizationId}/members`
- `GET/POST /api/organizations/{organizationId}/projects/{projectId}/tasks`
- `GET/PATCH /api/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}`

Proxies validate URL IDs, allowlist body/response fields, enforce mutation origin
checks, disable caching/redirects, and apply a 10-second upstream timeout. JWTs
remain server-side and are never put in client props or logs. Nullable description,
due date, and assignee clearing uses explicit null; omitted fields are preserved.
Member forms submit status only. Board components are keyed by organization/project,
abort old reads, and ignore old responses after unmount. Refresh performs reads only.

Manual verification (use a development/test workspace for write tests):

1. Start the backend with Phase 7 code and an explicitly chosen development DB.
   Normal Flyway startup applies V3; the automated tests use disposable databases
   and do not start or migrate the live backend.
2. Run `npm run dev` in `frontend`, sign in, and open
   `http://localhost:3000/dashboard?view=projects`.
3. Select an organization and click a real project row. Confirm five columns,
   loading/empty states, and the real project/workspace names.
4. As OWNER/ADMIN, open **New Task**, test Cancel, then explicitly submit a task
   with a title, priority, due date, and a real member selected (if available).
5. Open its card; edit fields, clear description/date/assignee, and save. Refresh
   the board and confirm persistence. No task writes happen until explicit actions.
6. Move a task using its status select, then drag a card to another column on
   desktop. Refresh to confirm persistence.
7. If a MEMBER test account already exists in your organization, assign it a task
   and sign in as that account. Only assigned tasks' statuses can change; other
   fields and task creation must be read-only. Invitations are not implemented.
8. Switch organizations/projects during reads; old tasks and open dialogs must
   disappear. Stop the API or expire the session to check safe retry/sign-in states.
9. At mobile widths, horizontally scroll the board and use status selects. Check
   keyboard navigation, Escape/Cancel/Close, and focus restoration.

Run `node --test tests/*.test.mjs`, `npm run lint`, `npm run build`, then
`npx tsc --noEmit`. Browser tests use an isolated Chrome profile (set `CHROME_PATH`
if not auto-detected); they stub all task requests in memory, including writes.
They never contact Supabase or the real backend. Chrome tests are skipped if no
browser is available. Proxy/model tests and PostgreSQL integration tests exercise
permissions and scope independently of the browser fixtures.

MVP limits: no realtime synchronization, manual card ordering, task deletion,
pagination, global My Tasks view, notifications, invitations, or billing. Dark,
Light, and System theme support is a future requirement, not implemented here.

## Phase 8: appearance

Open **Settings → Appearance** and choose **Dark**, **Light**, or **System** using
native radio controls (Tab to focus, arrow keys to change). Dark is the default.
The preference is browser-local (`projectflow.appearance` in localStorage), survives
refresh/navigation, and synchronizes across tabs. System follows live
`prefers-color-scheme` changes. If storage is blocked, switching works for the
current visit. No account data, backend, or API changes are involved.

A synchronous, fixed script in the root document head applies the saved theme
before body paint. Only the root `data-theme` attribute uses
`suppressHydrationWarning`; controls render the same server snapshot and hydrate
through `useSyncExternalStore`. The root listener remains mounted on auth screens,
loading screens, and client navigation. Semantic palette tokens cover the existing
CSS; per-rule dark fallbacks retain its original colors, with a slightly deeper
primary button fill for readable white labels. Light uses neutral lavender-gray
surfaces, deeper text/accent colors, and distinct success/warning/danger colors.

Preview with `npm run dev`, then open `/dashboard?view=settings`. For each option,
check Overview, Projects, a task board and its native dialogs, organization
selection, and `/login` or `/register`. Reload and revisit to confirm persistence.
With System selected, change your OS appearance or emulate `prefers-color-scheme`
in browser DevTools; it should update immediately. Explicit Dark/Light should stay
fixed. Check at mobile widths and with reduced motion enabled. Tests use isolated
browser profiles and stubbed data; they never write real tasks.

Validation: `node --test tests/*.test.mjs`, `npm run lint`, `npm run build`, and
`npx tsc --noEmit`. Appearance tests cover pre-paint preference resolution, invalid
or blocked storage, persistence, explicit overrides, live OS changes, tab sync,
keyboard controls, dialog styling, and representative small-text contrast.

## Phase 9: Team and invitation acceptance

**Team** now shows real workspace members. OWNER/ADMIN can see invitation history
and pending status; MEMBER sees the member directory. OWNERs can invite MEMBER or
ADMIN, change existing member roles (including granting ownership), revoke invites,
and remove members. ADMINs can invite/revoke MEMBER invitations and remove MEMBERs
only. All role changes, removals, and revocations require an explicit confirmation
dialog. The last-owner rule remains enforced transactionally by the backend.
Workspace changes remount Team and abort/ignore old reads and mutation results.
Existing Dark, Light, System, focus, reduced-motion, and responsive behavior remain.

New server-side routes:

- `GET/POST /api/organizations/{org}/invitations`
- `DELETE /api/organizations/{org}/invitations/{id}`
- `PATCH/DELETE /api/organizations/{org}/members/{userId}`
- `POST/GET /api/invitations/context` (secure capture and allowlisted session state)
- `POST /api/invitations/accept` (verified session + token from HttpOnly cookie)

The existing members GET is reused. Proxies enforce UUID paths, same-origin writes,
allowlisted input/output, verified SSR sessions, server-only JWTs, no-store, no
redirects, timeouts, and fixed safe error messages. MEMBER browsers never request
invitation history. Backend authorization is the source of truth on every write.

Email links use `/invitations/accept#token=...`. A fixed inline script removes the
fragment with `history.replaceState` before hydration, then POSTs the token to the
same-origin context endpoint. It is stored in a one-hour HttpOnly, SameSite=Lax
cookie (Secure in production), never in localStorage, query strings, analytics,
React props, or logs. Fragment tokens are not sent in document requests or Referer
headers; the page also sets `no-referrer`. The capture promise contains no token
value. An invalid fragment fails closed rather than reusing a previous invitation.
Login/registration continuation accepts only `next=invitation`, mapping to the fixed
local acceptance path; other values go to the existing dashboard destination.
Configure Supabase's allowed redirect URLs to include
`<NEXT_PUBLIC_SITE_URL>/auth/callback?next=invitation`, alongside the existing callback.
Use the same browser for confirmation; if continuation expires or confirmation
happens on another device, reopen the original invitation link.

Acceptance is an explicit button, never a GET side effect. It requires the invited,
verified email and ignores client identity/role input. Missing application profiles
offer an explicit full-name setup step using the existing profile endpoint. Success
opens Team in the newly joined organization; organization selection still checks
current membership. Wrong-email, expired/revoked, used, already-member, missing-link,
unauthorized, delivery-failure, and network states have safe guidance. Ambiguous
writes are never automatically retried. Signing in with a different account may
require signing out from the dashboard first.

Before manual testing, configure backend delivery (see `backend/README.md`). Default
delivery is disabled. For local testing use the backend `dev` profile, development
delivery mode, a loopback site URL, and `npm run dev`. The Team create response shows
a clearly labeled secret development link once; share it privately with the invited
person. Production builds strip development links. Actual email delivery requires
an HTTPS mail-adapter webhook and secret configured only in the backend.

Manual checks (development/test workspace only):

1. As OWNER, invite the email of a test account as MEMBER. Check the pending row,
   Cancel a revoke dialog (no write), and copy the development link privately.
2. Open the link in a separate browser profile. Confirm its fragment disappears,
   sign in/register with that email, verify the email, return to acceptance, and
   click Accept. Set up a full name if prompted. Team opens in the joined workspace.
3. Reopen the link: it reports already used. Test a wrong email and an unverified
   test account; neither can join. Revoke another link and verify it cannot join.
4. Invite as ADMIN as OWNER; verify an ADMIN cannot invite ADMIN, promote members,
   or remove another ADMIN/OWNER. MEMBERs cannot see invitations or write controls.
5. Cancel and confirm a member role change/removal. Verify task unassignment after
   removal and access denial from the removed account. Verify last-owner protection;
   promote another OWNER before demoting/removing an existing one.
6. Switch workspaces during loading. Check mobile layout, keyboard controls,
   dialogs/Escape/focus restoration, and Settings Dark/Light/System.

Run `node --test tests/*.test.mjs`, `npm run lint`, `npm run build`, and
`npx tsc --noEmit`. New tests cover proxy scope/allowlists/CSRF, fragment stripping,
server-only acceptance token forwarding, fixed redirects, error states, Team
permissions and confirmations, acceptance/profile setup, theme inheritance, mobile
layout, and organization resets. Browser fixtures stub every write and never call
live Supabase or backend services.

## Phase 10: discussion, activity, and notifications

Existing task details now include a discussion composer, paginated comments, and an
activity timeline beneath the task fields. All current organization members can
comment, even when task fields are read-only. Only the comment's author sees edit
and delete controls; backend authorization independently enforces this for every
write, including against OWNER/ADMIN. Delete requires an inline confirmation and
leaves a tombstone. Comment version conflicts require refresh rather than silently
overwriting another edit. Text is limited to 5,000 characters and rendered as plain
text; HTML is not executed.

Use **Mention a member** to insert `@[user-uuid]`. The selector includes a short ID
to distinguish duplicate names, and displayed comments resolve valid mention tokens
to the available member names. The server validates exact current workspace IDs
(up to 20 unique recipients); bare display names do not notify. A deleted member
falls back to a neutral mention label rather than invented identity data.

The top-bar bell shows the current workspace's unread count. Its native-dialog
panel has unread states, explicit **Mark as read**, pagination, refresh, and **Open
task** links. Links select the authorized organization/project and open the related
task details; backend reads still validate all three scopes. Switching workspaces
remounts the bell/discussion and ignores stale results. Counts refresh when opening
the panel, after marking read, on explicit refresh, or on window focus. There is no
realtime push or automatic read-on-navigation. The user can refresh a discussion
after task updates from another session. Dark/Light/System, reduced motion, mobile
layout, dialog focus restoration, and keyboard controls remain supported.

New Next.js server-side proxy routes under `/api/organizations/{org}`:

- `GET /projects/{project}/tasks/{task}/activity`
- `GET/POST /projects/{project}/tasks/{task}/comments`
- `PATCH/DELETE /projects/{project}/tasks/{task}/comments/{comment}`
- `GET /notifications` and `GET /notifications/unread-count`
- `PATCH /notifications/{notification}/read`

List responses are `{ items, nextCursor }`, with `limit=20` by default (1–50), fixed
newest-first ordering, and optional `before` cursor. DELETE requires the comment's
`version` query parameter. Create accepts only `body` and a UUID `requestId`; edit
accepts only `body` and `version`. A create key is retained when a network error is
ambiguous, so explicit retries do not duplicate the source or its notifications.
Successful writes reload authoritative discussion/history. Changing the draft
starts a new request key. There are no automatic write retries or optimistic card
updates. The bell updates read state only after server success.

Proxies verify the Supabase SSR session, keep JWTs server-side, validate all path
UUIDs, bound/allowlist pagination, require same-origin mutations, allowlist payloads,
disable caching and redirects, and apply upstream timeouts. Unknown fields, client
actor/tenant IDs, wrong-scope responses, unsafe cursors, and malformed response
shapes fail closed. UI errors do not expose upstream diagnostics, bodies, emails,
or tokens. No new credentials or Supabase configuration are needed for Phase 10.

Manual verification (explicit development DB with V5 applied by backend startup):

1. As a manager, create a task assigned to an existing second member. Sign in as
   that member in another browser profile; open the bell and verify the assignment,
   unread count, explicit read action, and link to the exact task.
2. Change status, priority, assignee, title, description, and due date. Reopen task
   details and check actor, ordering, safe old/new status values, and edit entries.
   Saving unchanged fields must not add duplicate events. Older tasks show history
   only for actions recorded after V5.
3. As any member, post a plain-text comment and use the member picker to mention
   another member. The recipient gets one notification, the actor does not. Editing
   and re-adding the same mention does not create duplicates for that comment.
4. Edit your own comment. Cancel deletion, then confirm deletion; verify a tombstone,
   cleared text, activity entry, and removal of its mention notifications. Another
   member, including OWNER, must not have edit/delete authority over your comment.
5. Test a stale version from a second session, session expiry, failed requests,
   unknown/other-workspace IDs, and workspace changes during loading. Failures must
   not manufacture success or populate another workspace with old data.
6. Use enough records to exercise **Load older comments/activity/notifications**.
   Check keyboard-only navigation, focus after notification close, mobile widths,
   and all three appearance settings. Removing a member should clear their assigned
   tasks and record unassignment while retaining discussion/history.

Run `node --test tests/*.test.mjs`, `npm run lint`, `npm run build`, then
`npx tsc --noEmit`. Browser tests use isolated profiles and stubbed services. New
coverage includes text/mention rendering, retry keys, edit/delete confirmations,
authorization errors, loading/empty states, older pages, organization resets,
notification read/count/navigation, and theme inheritance. They never write live
comments, tasks, or notifications.

## Phase 11: backlog, sprint planning, and Agile workflows

Open any project to see **Backlog & sprints** above the existing Kanban. **Board
view** supports All tasks, Product backlog, Active sprint, and individual planned or
completed sprints. The same Kanban cards/status controls and task dialog remain in
use. A backlog task is any task with no sprint association, regardless of its task
status. Existing notifications still open the exact task, and comments/history stay
attached when tasks move. New tasks are always created unscheduled; the selected
sprint view explains how to assign them from the backlog.

OWNER/ADMIN see **New sprint**, planned metadata editing, **Start sprint**, **Complete
sprint**, and per-task planning forms. MEMBER can read all planning information and
retain status controls for their assigned tasks, but cannot plan/estimate. Forms
allow optional goal, valid name/date ranges, and estimates 1, 2, 3, 5, 8, 13, 21 or
Unestimated. Sprint/estimate edits are partial; unchanged fields are not sent. Use
**Save plan** to move a task into a planned/active sprint or return it to backlog.
Completed task associations/estimates cannot be changed through planning.

Start and completion use native confirmation dialogs. Completion reloads the sprint
before confirmation, displays original progress and unfinished count, and requires
an explicit choice when unfinished work exists: return to backlog, or move to a
selected **other planned sprint**. There is no automatic fallback or preselected
choice. The server revalidates everything at commit; stale state, an active project
sprint, or a destination whose state changed produce safe actionable errors. Close,
refresh planning, and reopen the dialog to refresh stale completion decisions.
Empty/all-DONE sprints can complete without choosing a destination. All success
messages follow validated scoped server responses, and writes are never retried
silently. An ambiguous create may have succeeded; refresh before creating again.

Progress shows completed/total task and point counts, unfinished work, goal, dates,
status, and an accessible percentage bar. Percentage is task-based (two decimal
places); unestimated tasks contribute zero points; empty sprints show 0%. Completed
views clearly label the historical snapshot taken **before** unfinished work moved.
The remaining task cards are the tasks still associated with the sprint, while
its snapshot describes all original work. Later ordinary task status edits do not
rewrite those historical results. **Sprint history** shows lifecycle actions and
completion destination/count decisions. Current task activity also records planning
changes; no unnecessary assignment or mention notifications are generated.

New authenticated Next.js proxies under `/api/organizations/{org}/projects/{project}`:

- `GET/POST /sprints`, `GET/PATCH /sprints/{id}`
- `POST /sprints/{id}/start`, `POST /sprints/{id}/complete`
- `GET /sprints/{id}/progress`, `GET /sprints/{id}/history`
- `GET /backlog`, `PATCH /tasks/{task}/planning`

They verify SSR sessions, keep JWTs server-side, validate UUID paths, allowlist bodies
and responses, check mutation origin, disable caching/redirects, and use timeouts.
Unknown role/actor/status/progress fields, invalid estimates/dates, malformed scope,
and mismatched response objects fail closed. Task responses add nullable planning
fields; old request contracts are unchanged. No service-role key, credential, or
Supabase configuration is added to browser code. All views use existing theme
tokens, focus controls, native dialogs, keyboard-accessible selects, and responsive
layouts. Organization/project remounts abort or ignore stale planning reads/results.
Progress is reloaded after Kanban status changes or planning saves. Refresh planning
also reloads the board tasks. The all-tasks board remains usable if the sprint read
fails.

Manual testing (use an explicitly chosen development database only):

1. Stop the backend before V6 is placed on a running development classpath. Configure
   an isolated development DB, then start the backend so Flyway applies V6 there.
   Start the frontend with `npm run dev` and open a project.
2. Verify existing tasks are in Product backlog and unestimated. As OWNER/ADMIN,
   create two planned sprints, edit a goal/date range, set story points, and move
   tasks into the first sprint. Open the existing task dialog and post a comment.
3. Start the first sprint. A concurrent attempt to start the other must fail; a
   different project may have its own active sprint. As MEMBER, planning controls
   are absent while assigned-task status controls still work.
4. Mark some tasks DONE. Complete the active sprint: check the summary, cancel once,
   then explicitly choose backlog or the other planned sprint and confirm. Verify
   DONE tasks remain in the source and unfinished status/assignee/points/discussion
   remain intact. Reopen the source to verify original counts and completion choice.
5. Check empty/all-DONE completion, stale destination state, session/permission
   errors, other-project/organization IDs, and late responses during workspace
   changes. No failed operation should manufacture success or partially move tasks.
6. Check all-tasks/active/backlog filters, notification task links, comments, task
   activity, mobile widths, keyboard navigation, native dialog focus, and Dark,
   Light, and System appearances.

Run frontend tests (`node --test --test-concurrency=1 tests/*.test.mjs` when isolating
headless browser resources), lint, production build, and `npx tsc --noEmit`. Sprint
tests cover validation/proxy security, scoped responses, backlog/planning, creation,
start/completion confirmations and destinations, snapshots, conflict/loading/empty
states, member restrictions, and reuse of the existing Kanban/dialog/theme. All
browser fixtures stub writes; they never create live sprints. Lists are currently
unpaginated. No sprint deletion/cancellation, velocity/burndown, realtime push,
planning optimistic versions, or automatic write retries are included in this phase.

## Phase 12 — project Analytics

Open Projects, open a project's board, then choose **Analytics** in Project views.
Board returns to the existing Kanban and sprint planning; Back to projects returns
to the project list. All existing membership roles can read this view.

The view provides task metric cards and status bars, a transparent health summary,
active-sprint progress, completed-sprint effort/completion trends, and current team
allocation. Every chart has visible text values; sprint/workload tables and named
progress elements provide accessible equivalents. Charts use semantic theme tokens,
responsive layouts and no motion or chart dependencies. Dark, Light and System
continue through the existing appearance provider.

Browser GET proxies (same suffixes as the backend) are:

- `/api/organizations/{organizationId}/projects/{projectId}/analytics/overview`
- `/api/organizations/{organizationId}/projects/{projectId}/analytics/sprints`
- `/api/organizations/{organizationId}/projects/{projectId}/analytics/workload`

They require verified Supabase sessions, forward JWTs server-side, validate UUIDs,
reject extra query parameters and cross-scope/malformed aggregates, and allowlist
response fields including nested members/sprints. Requests use a 10-second timeout,
no redirects and no caching; responses are private/no-store. Private upstream error
bodies are never forwarded. Loading replaces previous data; keyed scopes and aborted
requests prevent stale organization/project results. Refresh/retry re-fetch actual
resources. Expired sessions offer sign-in; unavailable scopes and network errors
never become invented zeros or success states. No credentials enter the browser.

Metric definitions match [backend documentation](../backend/README.md#phase-12--project-analytics-read-only):
DONE / all tasks is completion (empty = 0%); overdue excludes DONE and uses the
returned UTC date. Active allocation includes all unfinished statuses. Estimates
show coverage and “No estimates” rather than zero when missing. Sprint velocity
averages completed snapshot points from estimated sprints in the latest six, with
zero-completed estimated sprints included. Scope at completion is explicitly labeled:
original planned/start commitment, burndown, and historical estimate coverage were
not recorded. Current task edits never rewrite completed snapshots. Health flags
only overdue/unassigned outstanding work, with no arbitrary score. Allocation is
alphabetical current assignment, not employee performance or historical attribution.

Run `node --test --test-concurrency=1 tests/*.test.mjs`, `npm run lint`,
`npx tsc --noEmit` and `npm run build`. Analytics tests cover DTO/proxy validation,
tenant isolation, private errors/authentication, rendering, chart labels/tables,
loading/empty/error/session states, retry, late results across org/project switches,
theme tokens, mobile width and navigation back to the existing Kanban. Browser
fixtures use isolated localhost data and never contact or mutate a real workspace.

Manual QA (use an explicitly selected isolated development database with existing
V1–V6 migrations; Phase 12 requires no new migration or configuration):

1. Open an empty project: zero counts, no estimates, no active/completed sprints,
   no assignments, and “No work to assess”.
2. Create tasks in every status, estimates on only some, past/today/future/missing
   due dates, and assigned/unassigned tasks. Compare counts and UTC date boundaries.
3. Plan/start/complete sprints through the existing board. Compare snapshot tasks
   and points before/after unfinished work moves; edit a remaining completed-sprint
   task afterward and verify historical analytics stay fixed. Check an estimated
   sprint with zero completed effort and a sprint without any estimates.
4. Check current member allocation, estimate coverage, and unassigned open/total
   counts. Other-project assignments must not appear. Confirm MEMBER read access;
   wrong-tenant IDs must not reveal data.
5. Navigate Board/Analytics/Projects, switch organizations/projects during loading,
   refresh, retry failed requests and test an expired session. Check keyboard focus,
   readable text/table equivalents, a narrow mobile viewport, and all three themes.

### Phase 13B.2 — Stage 2A task/backlog pagination

Task and backlog proxy GETs now accept validated `limit`, `cursor`, `status` and
(tasks only) `sprint=all|backlog|active|<same-project-sprint-UUID>`. Backend envelopes
include `items`, `nextCursor`, tenant/project/filter identity and authoritative
per-status `counts`. Proxies allowlist these fields, validate item scope/filter/page
bounds and count consistency, and keep verified JWT forwarding, private/no-store,
redirect refusal and request timeouts. Array responses are rejected for these GETs;
individual task GET/PATCH and creation responses retain their existing shapes.

Kanban loads one page initially and only requests continuation when **Load more tasks**
is selected. Column badges count all matching tasks, while a loaded/total label makes
partial columns explicit. The same loaded window feeds planning; changing the board
view requests server-filtered tasks/backlog and resets the cursor. Sprint lists remain
unchanged, so active sprint identification, progress, planning destinations and history
continue to work. Loading another task page does not itself reload the sprint list.

Deep links fetch the selected task by scoped individual GET, even when it is outside
the loaded page. Successful task edits/status/planning changes retain loaded rows,
remove tasks moved out of the filter, and refresh authoritative counts with one
bounded request. Count refresh failure is labeled rather than presenting loaded-row
counts as totals. Explicit board refresh resets the loaded window; load-more failures
retain the current window with an actionable error. Stale scope/filter responses and
continuations superseded by a successful write are ignored. Paging is a live view;
refresh to reconcile unrelated concurrent changes. No automatic full-page traversal.

Manual QA in isolated development: create over 50 mixed-status tasks, some scheduled
and some unscheduled. Confirm 20 initial rows, accurate column totals including
unloaded statuses, explicit continuation without duplicate cards, server-filtered
backlog/active/selected sprint views and an off-page task notification link. Edit a
loaded task after loading more; verify counts and selection, planning destination
changes and sprint completion beyond 50 tasks. Switch filters during a pending page,
exercise failed/expired requests, and check keyboard use, mobile layout and all themes.

The frontend pagination tests use mocked local fixtures. Existing browser datasets
are adapted to the new contract in test-only helpers; product proxies/components have
no legacy-array fallback. Run `node --test --test-concurrency=1 tests/*.test.mjs`,
`npm run lint`, `npx tsc --noEmit`, and `npm run build`. No hosted data/configuration
or migration changes are needed for this stage.

### Phase 13B.2 — Stage 2B sprint pagination compatibility

Sprint list GET proxies now validate/forward bounded `limit`, `cursor`, and canonical
PLANNED/ACTIVE/COMPLETED status sets, and validate the scoped page envelope and global
active ID. POST/PATCH, single-sprint GET, lifecycle/progress/history, analytics and
Stage 2A task/backlog contracts are unchanged. Product code has no legacy array
fallback. Existing test datasets are adapted only inside browser fixtures.

SprintPlanning uses explicit **Load more sprints**. Active existence comes from
project-wide metadata, not the loaded rows; selected/active records use the existing
scoped individual GET. Off-page selections are pinned separately from page contents,
including an explicit loading/unavailable option while resolving. Failed lookups do
not become “No active sprint”, and Start stays disabled while active state is unknown
or another active sprint exists.

Planning destinations use a shared PLANNED+ACTIVE page source for all task rows with
**Load more planning destinations**. The current off-page assignment stays pinned.
Completion uses its own PLANNED-only source and **Load more completion destinations**,
retaining the chosen destination when pages append. Backend eligibility/state checks
remain authoritative at commit. No automatic full traversal or per-task-row fetching.
History resolves its lifecycle completion destination independently when off-page;
the history response contract stays unchanged.

TaskBoard supplies Stage 2A's `appliedSprintId` to planning. Mismatched active identities
are labeled instead of combining another sprint's summary with tasks. New active
metadata resets the active task cursor/window; a selected lookup discovering that
the active sprint completed triggers one guarded refresh. Request cancellation and
scope-key checks reject late list/detail responses, including changes of organization.
Explicit refresh reconciles other concurrent lifecycle/data changes; reads across HTTP
requests are not one shared snapshot. All existing themes, native dialogs, keyboard
controls, task deep links and snapshot labels remain in use.

Sprint pagination unit/proxy tests and browser tests cover off-page active/selected
records, retained browse/destination selections, eligible destinations beyond page
one, snapshots/history names, active-scope replacement, failed lookup versus absence,
late responses and organization switches. Manual QA: seed over 50 sprints and over
50 tasks in an isolated development project; put the active sprint late in creation
order. Check all three Load more controls, planning/completion choices, off-page
selection after create/edit, current assignment labels, lifecycle conflicts, active
replacement during task paging, and keyboard/mobile/Dark/Light/System behavior.

### SEC-002 remaining collections

Organizations, projects, members, invitations, workload and sprint history now use
`{items,nextCursor,totalCount}` envelopes (20 default, 50 maximum). Members additionally
return `memberCount,ownerCount,q`; workload returns its existing organization/project
and full-project unassigned summaries, with member rows renamed from `members` to
`items`. Earlier sections describing array contracts for these reads are superseded.
Backend and frontend must roll out together; no unbounded array fallback exists.

Authenticated no-store Next.js proxies allowlist query parameters, preserve safe
backend statuses, and strip unapproved response fields. New organization GET proxy
routes support list and single lookups; the existing member detail proxy now supports
GET. Authentication tokens stay server-side; writes retain same-origin validation.

`useCollectionPages` requests one page, then waits for an explicit **Load more**.
It aborts obsolete requests and hides old scope data, preserves loaded rows on a
pagination error, deduplicates appended IDs, and supports retry. There is no fetch-all
loop. Organization selection pins an independently resolved current organization;
project deep links use the existing single-project GET even when off-page or the list
fails. Navigation links preserve the selected organization.

Team offers member search and independent member/invitation pagination. Member and
last-owner badges use authoritative aggregate metadata. Backend remains authoritative
for role changes/removal. `MemberPicker` supports searchable/paged assignment and
exact-ID mentions, preserving selected off-page IDs with a scoped detail lookup.
Task cards can retain existing fallback labels for unloaded members without issuing
one lookup per card. Workload loads more eligible members without truncating any
member's task aggregates; project totals/unassigned summaries remain global. Bars
compare the loaded members, explicitly labeled. Sprint history appends older-to-newer
lifecycle records with an explicit continuation and retains completion-destination
labels through independent sprint lookup.

Manual QA with local fixtures or your normal authorized development account:

1. With more than 20 organizations/projects, load more and switch workspaces. Open
   a URL containing off-page `organizationId,projectId,taskId`; refresh and use nav.
2. Search a team larger than 50 members. Page/search assignment and mention selectors;
   retain an off-page selection while changing search. Check counts and last-owner
   controls even if owners are not on the loaded page.
3. As OWNER/ADMIN, page historical invitations; as MEMBER, verify management is hidden.
   Revoke access in an isolated fixture and retry a page: no prior authorization is reused.
4. Check workload with >50 members/tasks: each returned member's aggregate covers all
   their tasks; full-project unassigned totals do not depend on the loaded window.
5. Open a sprint with >20 lifecycle events; load through terminal history, preserving
   chronological order. Check retry after a failed continuation.
6. Check slow requests during scope/search changes, offline/error/retry, keyboard native
   selects/dialog focus, narrow screens, and Dark/Light/System modes.
7. Recheck Kanban aggregate column counts, task deep links, off-page active/selected
   sprints, planning/completion destinations and complete 51-task bulk operations.

Validation uses `node --test --test-concurrency=1 tests/*.test.mjs`, `npx tsc --noEmit`,
`npm run lint`, and Chrome interaction fixtures (set `CHROME_PATH` if needed). New
collection tests cover contract validation, authenticated proxies, member search,
pinned selection, project/organization links, explicit pagination, retries, stale
responses, workload correctness and history order. No running application process
needs to restart for these isolated tests.

### Phase 13 browser headers and CI

See [the hardening report](../docs/PHASE-13-security-hardening.md) for policy details,
CI configuration, tests and deployment checks. Global Next headers now restrict
external origins/embedding, disable MIME sniffing and unused browser capabilities,
and use no-referrer. Production prohibits unsafe-eval; development permits React
stack debugging and local/configured HMR WebSockets. Current PPR/RSC/theme scripts
and styles retain unsafe-inline; this baseline is not a strict XSS policy.
Supabase/API origins are validated without inserting keys into headers. Internal
HTTP server-side backend proxies remain supported. Rebuild/revalidate after changing
public origins. Check effective CDN/proxy headers and real Auth flow before deployment.

The CI runs Node 24 tests (requiring Chrome), lint, TypeScript, production build,
actual preview header checks and npm audit; Gitleaks scans reachable history with
redaction. No production or Supabase credentials are required. To check a built
frontend locally, run `node scripts/verify-production-headers.mjs`; it starts/stops
only its own new preview. Use `PROJECTFLOW_PREVIEW_DIR` to point it at an isolated
build when a development server already owns the normal output directory.


### SEC-003 invitation delivery

Invitation creation retains HTTP 201 and `{invitation,developmentLink}`. Production
success means queued for delivery; the team panel says “Invitation created and queued
for delivery.” The Pending invitation label describes acceptance, not email delivery.
The one-time development link retains its existing “No email sent” label and gates.
Delivery failures are operator-visible through sanitized backend warnings/metrics;
there is no new browser status/resend endpoint. Managers can revoke then create a
fresh invitation after operators resolve a delivery failure. See the backend SEC-003
runbook for encryption prerequisites, idempotency, deployment and recovery.
