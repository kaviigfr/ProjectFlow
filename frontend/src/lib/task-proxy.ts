import { collectionQuery, parseMemberPage } from "./collection-pagination.ts";
import { isUuid } from "./projects.ts";
import { parseTask, taskError, validateTaskInput } from "./tasks.ts";
import { taskQuery, parseTaskPage } from "./task-pagination.ts";
type Scope = { organizationId: string; projectId?: string; taskId?: string; members?: boolean; backlog?: boolean };
type Dependencies = { verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>; fetch: typeof fetch; apiUrl: string; siteUrl: string };
const headers = { "Cache-Control": "private, no-store" };
export async function proxyTasks(request: Request, scope: Scope, dependencies: Dependencies) {
  const fail = (status: number) => Response.json({ error: taskError(status) }, { status, headers });
  try {
    const { organizationId, projectId, taskId, members, backlog } = scope;
    if (!isUuid(organizationId) || (!members && (!projectId || !isUuid(projectId))) || (taskId !== undefined && !isUuid(taskId))) return fail(400);
    const method = request.method;
    if (!(method === "GET" || (!members && ((method === "POST" && !taskId) || (method === "PATCH" && taskId))))) return fail(405);
    if (backlog && (members || taskId || method !== "GET")) return fail(405);
    const list = method === "GET" && !members && !taskId;
    const params = new URL(request.url).searchParams;
    const query = list ? taskQuery(params, backlog) : null;
    if ((list && !query) || (members && !collectionQuery(params, true))) return fail(400);
    const mutation = method !== "GET";
    if (mutation && (request.headers.get("origin") !== new URL(dependencies.siteUrl).origin || request.headers.get("sec-fetch-site") === "cross-site")) return fail(403);
    const session = await dependencies.verifiedSession();
    if (!session) return fail(401);
    let body;
    if (mutation) {
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(415);
      let raw: unknown; try { raw = await request.json(); } catch { return fail(400); }
      const input = validateTaskInput(raw, method === "POST"); if (!input) return fail(400);
      body = JSON.stringify(input);
    }
    const path = members ? `/api/v1/organizations/${organizationId}/members` : `/api/v1/organizations/${organizationId}/projects/${projectId}/${backlog ? "backlog" : "tasks"}${taskId ? `/${taskId}` : ""}`;
    const response = await dependencies.fetch(`${dependencies.apiUrl.replace(/\/$/, "")}${path}${(list || members) && params.size ? `?${params}` : ""}`, {
      method, headers: { Authorization: `Bearer ${session.accessToken}`, ...(mutation ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const expected = method === "POST" ? 201 : 200;
    if (response.status !== expected) return fail([400, 401, 403, 404, 409].includes(response.status) ? response.status : 502);
    const raw: unknown = await response.json();
    if (members) { const parsed = parseMemberPage(raw); return parsed ? Response.json(parsed, { headers }) : fail(502); }
    if (method === "GET" && !taskId) {
      const page = parseTaskPage(raw, organizationId, projectId!, query!);
      return page ? Response.json(page, { headers }) : fail(502);
    }
    const task = parseTask(raw, organizationId, projectId!, taskId);
    if (!task || (method === "POST" && task.createdBy !== session.user.id)) return fail(502);
    return Response.json(task, { status: expected, headers });
  } catch { return fail(502); }
}
