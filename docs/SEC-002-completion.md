# SEC-002 completion review

Status: implemented locally; ready for manual testing and review. Existing Stage 1,
2A, and 2B work is preserved. No staging, commit, push, deployment, hosted database
access, process restart, migration file, schema, environment or dependency change.

## Final collection contracts

All nine originally unbounded GET collections now apply SQL keyset predicates and
LIMIT after tenant/object authorization and filters. Default limit 20, maximum 50;
read at most limit+1 root records, return at most limit rows with `items,nextCursor`.
No fetch-all or unbounded compatibility endpoint is provided.

`O = /api/v1/organizations/{organizationId}` and
`P = O/projects/{projectId}` below.

| Endpoint | Ordering | Additional contract |
| --- | --- | --- |
| `/api/v1/organizations` | created_at, UUID ASC | caller membership; totalCount |
| `O/projects` | created_at, UUID ASC | totalCount |
| `O/members` | full_name, UUID ASC | optional q; filtered totalCount; global memberCount,ownerCount; q |
| `O/invitations` | created_at, UUID ASC | OWNER/ADMIN; historical records included; totalCount |
| `P/tasks` | created_at, UUID ASC | status/sprint filters; organizationId,projectId,sprint,appliedSprintId,status,counts |
| `P/backlog` | created_at, UUID ASC | sprint_id IS NULL before LIMIT; status filter; task page metadata |
| `P/sprints` | created_at, UUID ASC | normalized status set; organizationId,projectId,statuses,activeSprintId |
| `P/analytics/workload` | eligible member full_name, UUID ASC | organizationId,projectId,totalCount,unassignedTasks,unassignedOpenTasks |
| `P/sprints/{sprintId}/history` | created_at, UUID ASC | chronological lifecycle records; totalCount |

Example traversal: `O/members?q=alex&limit=20`, then the same request plus
`&cursor=<nextCursor>`. A terminal cursor is null. Workload's old `members` field is
now `items`. All six newly migrated collections use `{items,nextCursor,totalCount}`
with the metadata above. Item DTO fields are preserved. The single organization GET
adds membershipRole; a scoped single-member GET resolves off-page selected identities
using only id/fullName/role. The frontend and backend require coordinated rollout.

The shared v1 cursor is canonical unpadded base64url, at most 1024 characters, containing
version/order, SHA-256 canonical resource/filter scope fingerprint, timestamp or name
position, and UUID tie-breaker. It is not signed, encrypted, or an authorization
credential. Limits, query keys, duplicate parameters, search length/control characters,
malformed/version/oversized/cross-scope cursors fail closed. Every page authorizes
current membership/role independently; cursor knowledge never grants access.

## Frontend review

- Server dashboard data and authenticated private/no-store Next proxies parse bounded
  envelopes and allowlist fields. Mutations retain origin/JSON validation.
- Shared collection state requests one page, supports explicit Load more/retry, cancels
  obsolete reads, ignores stale responses and deduplicates continuation IDs.
- Current organization and linked project resolve independently of loaded lists.
  Organization switching/navigation preserve identity; refresh pins off-page selection.
  A linked project can open even when its collection read fails.
- Team searches/pages members and invitations independently; global member/owner counts
  do not depend on loaded rows. Backend last-owner protection remains authoritative.
- Assignee and exact-ID mention controls search/page members and pin off-page selections.
  Existing card fallback names avoid an extra per-card member request.
- Workload pages members before aggregating all their tasks; independent project summaries
  remain accurate. Charts label comparisons of loaded members. History appends in
  chronological order with explicit continuation and completion-destination lookup.
- Dark/Light/System tokens, native keyboard controls, dialogs and responsive layout are
  retained. Existing theme/browser/lifecycle regression tests pass.

## Security and resource review

The six new list reads use repeatable-read transactions for consistent rows and count
metadata. SQL parameters bind filters and cursor boundaries; sorting is server-defined.
Invitations never fetch/return token hashes in list reads and remain manager-only.
History validates scoped sprint existence without computing full current progress.
Workload and sprint pages aggregate in grouped queries only for returned root IDs;
no per-member/per-sprint query loop is introduced. Pagination does not truncate tasks
before aggregate calculations or rewrite completed snapshots.

Sprint completion/unfinished transfer and membership cleanup remain complete and atomic,
with existing locks/audit behavior. Tests include 51-task bulk and concurrent lifecycle
regressions. No statement timeout, pool or rate-limit change was introduced.

Residual capacity risks: exact COUNT/GROUP BY operations still scan scoped work; name
search/sort and workload eligibility can become expensive in large tenants. Existing
indexes are reused. Large atomic bulk operations still incur proportional locks,
audit, memory and WAL costs. Measure representative isolated query plans/load before
proposing indexes, quotas or timeouts. Separate requests traverse live state, not one
cross-request snapshot; names, membership and lifecycle changes can require refresh.
No live-load or hosted query-plan claim is made by these fixture tests.

## Validation

| Check | Result |
| --- | --- |
| Full backend `./mvnw -o test` | 153 passed; 0 failures/errors/skips |
| Full frontend `node --test --test-concurrency=1 tests/*.test.mjs` | 134 passed; 0 failures/skips; Chrome interactions included |
| TypeScript `npx tsc --noEmit` | Passed |
| ESLint `npm run lint` | Passed |
| `git diff --check` | Passed |
| Changed-file credential-pattern and protected-path review | No credentials flagged; no env/migration/auth config/lockfile changes |

Backend fixtures use disposable local PostgreSQL Testcontainers; browser fixtures use
isolated localhost servers/Chrome, without restarting existing application processes.
Full test logs are in ignored `backend/target/sec002-*-final.log`. Production build was
not requested for this scope and was not run against the existing development output.

New tests cover all six collections' default/max/terminal boundaries, timestamp/name
UUID ties, malformed/oversized parameters, cross-resource/project/tenant/filter/user
cursors, member search/counts/lookup, manager-only historical invitations, last-owner
and revocation behavior, full 61-task workload aggregation, chronological history,
off-page selections/links, explicit loading, retries and stale-response rejection.
Existing task/backlog/sprint/authentication/analytics/invitation regressions remain green.

## Changed file manifest (cumulative local SEC-002 work)

- Modified: `backend/README.md`
- Modified: `backend/src/main/java/com/projectflow/backend/analytics/AnalyticsController.java`
- Modified: `backend/src/main/java/com/projectflow/backend/analytics/AnalyticsService.java`
- Modified: `backend/src/main/java/com/projectflow/backend/organization/OrganizationController.java`
- Modified: `backend/src/main/java/com/projectflow/backend/organization/OrganizationRepository.java`
- Modified: `backend/src/main/java/com/projectflow/backend/organization/OrganizationService.java`
- Modified: `backend/src/main/java/com/projectflow/backend/project/ProjectController.java`
- Modified: `backend/src/main/java/com/projectflow/backend/project/ProjectRepository.java`
- Modified: `backend/src/main/java/com/projectflow/backend/project/ProjectService.java`
- Modified: `backend/src/main/java/com/projectflow/backend/sprint/SprintController.java`
- Modified: `backend/src/main/java/com/projectflow/backend/sprint/SprintService.java`
- Modified: `backend/src/main/java/com/projectflow/backend/task/TaskController.java`
- Modified: `backend/src/main/java/com/projectflow/backend/task/TaskRepository.java`
- Modified: `backend/src/main/java/com/projectflow/backend/task/TaskService.java`
- Modified: `backend/src/main/java/com/projectflow/backend/team/TeamController.java`
- Modified: `backend/src/main/java/com/projectflow/backend/team/TeamService.java`
- Modified: `backend/src/test/java/com/projectflow/backend/AnalyticsIntegrationTests.java`
- Modified: `backend/src/test/java/com/projectflow/backend/ProfileOrganizationTests.java`
- Modified: `backend/src/test/java/com/projectflow/backend/ProjectIntegrationTests.java`
- Modified: `backend/src/test/java/com/projectflow/backend/SprintIntegrationTests.java`
- Modified: `backend/src/test/java/com/projectflow/backend/TaskIntegrationTests.java`
- Modified: `backend/src/test/java/com/projectflow/backend/TeamIntegrationTests.java`
- Modified: `frontend/README.md`
- Modified: `frontend/src/app/api/organizations/[organizationId]/members/[memberId]/route.ts`
- Modified: `frontend/src/app/api/organizations/route.ts`
- Modified: `frontend/src/components/dashboard-shell.tsx`
- Modified: `frontend/src/components/project-analytics.tsx`
- Modified: `frontend/src/components/projects-panel.tsx`
- Modified: `frontend/src/components/sprint-planning.tsx`
- Modified: `frontend/src/components/task-board.tsx`
- Modified: `frontend/src/components/task-dialog.tsx`
- Modified: `frontend/src/components/task-discussion.tsx`
- Modified: `frontend/src/components/team-panel.tsx`
- Modified: `frontend/src/lib/analytics-proxy.ts`
- Modified: `frontend/src/lib/analytics.ts`
- Modified: `frontend/src/lib/dashboard-data.ts`
- Modified: `frontend/src/lib/project-proxy.ts`
- Modified: `frontend/src/lib/sprint-proxy.ts`
- Modified: `frontend/src/lib/task-proxy.ts`
- Modified: `frontend/src/lib/team-proxy.ts`
- Modified: `frontend/tests/analytics-interaction.test.mjs`
- Modified: `frontend/tests/analytics.test.mjs`
- Modified: `frontend/tests/collaboration-interaction.test.mjs`
- Modified: `frontend/tests/dashboard-data.test.mjs`
- Modified: `frontend/tests/fixtures/analytics.mjs`
- Modified: `frontend/tests/projects-interaction.test.mjs`
- Modified: `frontend/tests/projects.test.mjs`
- Modified: `frontend/tests/sprints-interaction.test.mjs`
- Modified: `frontend/tests/sprints.test.mjs`
- Modified: `frontend/tests/tasks-interaction.test.mjs`
- Modified: `frontend/tests/tasks.test.mjs`
- Modified: `frontend/tests/team-interaction.test.mjs`
- Modified: `frontend/tests/team.test.mjs`
- Created: `backend/src/main/java/com/projectflow/backend/pagination/CollectionPage.java`
- Created: `backend/src/main/java/com/projectflow/backend/pagination/CollectionRequest.java`
- Created: `backend/src/main/java/com/projectflow/backend/pagination/CursorCodec.java`
- Created: `backend/src/main/java/com/projectflow/backend/pagination/CursorScope.java`
- Created: `backend/src/main/java/com/projectflow/backend/pagination/Page.java`
- Created: `backend/src/main/java/com/projectflow/backend/pagination/PageRequest.java`
- Created: `backend/src/main/java/com/projectflow/backend/sprint/SprintListRequest.java`
- Created: `backend/src/main/java/com/projectflow/backend/task/TaskListRequest.java`
- Created: `backend/src/test/java/com/projectflow/backend/CollectionPaginationIntegrationTests.java`
- Created: `backend/src/test/java/com/projectflow/backend/PaginationTests.java`
- Created: `backend/src/test/java/com/projectflow/backend/SprintPaginationIntegrationTests.java`
- Created: `backend/src/test/java/com/projectflow/backend/TaskPaginationIntegrationTests.java`
- Created: `docs/SEC-002-completion.md`
- Created: `frontend/src/app/api/organizations/[organizationId]/route.ts`
- Created: `frontend/src/components/collection-controls.tsx`
- Created: `frontend/src/components/member-picker.tsx`
- Created: `frontend/src/components/use-collection-pages.ts`
- Created: `frontend/src/components/use-organization-pages.ts`
- Created: `frontend/src/components/use-sprint-pages.ts`
- Created: `frontend/src/lib/collection-pagination.ts`
- Created: `frontend/src/lib/organization-proxy.ts`
- Created: `frontend/src/lib/sprint-pagination.ts`
- Created: `frontend/src/lib/task-pagination.ts`
- Created: `frontend/tests/collection-pagination-interaction.test.mjs`
- Created: `frontend/tests/collection-pagination.test.mjs`
- Created: `frontend/tests/fixtures/collection-pages.mjs`
- Created: `frontend/tests/fixtures/task-pages.mjs`
- Created: `frontend/tests/sprint-pagination-interaction.test.mjs`
- Created: `frontend/tests/sprint-pagination.test.mjs`
- Created: `frontend/tests/task-pagination-interaction.test.mjs`
- Created: `frontend/tests/task-pagination.test.mjs`

## Git summary

84 files: 53 modified tracked files and 31 new files; 3,002 insertions and 312 deletions, including untracked file contents. Nothing staged.

All changes remain unstaged on main, preserving the existing baseline and local work.
Manual test steps and integration details: [backend README](../backend/README.md#phase-13b2--sec-002-remaining-collections-and-final-review)
and [frontend README](../frontend/README.md#sec-002-remaining-collections).
