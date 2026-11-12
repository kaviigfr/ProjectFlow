import { collectionQuery, parseCollection } from "./collection-pagination.ts";
import { sprintQuery, parseSprintPage } from "./sprint-pagination.ts";
import { proxyTasks } from "./task-proxy.ts";
import { isUuid } from "./projects.ts";
import { parseTask } from "./tasks.ts";
import { parseHistory, parseProgress, parseSprint, record, sprintError, validateSprintInput } from "./sprints.ts";
type Scope = { organizationId: string; projectId: string; sprintId?: string; taskId?: string; action: "sprints" | "start" | "complete" | "progress" | "history" | "planning" | "backlog" };
type Dependencies = { verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>; fetch: typeof fetch; apiUrl: string; siteUrl: string };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
export async function proxySprints(request: Request, scope: Scope, deps: Dependencies) {
  const fail = (status: number, code?: string) => Response.json({ error: sprintError(status, code), ...(code ? { code } : {}) }, { status, headers });
  try {
    const { organizationId: org, projectId: project, sprintId, taskId, action } = scope;
    if (action === "backlog" && !sprintId && !taskId) return proxyTasks(request, { organizationId: org, projectId: project, backlog: true }, deps);
    if (!isUuid(org) || !isUuid(project) || (sprintId !== undefined && !isUuid(sprintId)) || (taskId !== undefined && !isUuid(taskId))) return fail(400);
    if ((action === "planning" && (!taskId || sprintId)) || (action !== "planning" && taskId) || (["start", "complete", "progress", "history"].includes(action) && !sprintId) || (action === "backlog" && sprintId)) return fail(400);
    const method = request.method;
    const list = action === "sprints" && !sprintId && method === "GET";
    const params = new URL(request.url).searchParams;
    const query = list ? sprintQuery(params) : null;
    if ((list && !query) || (action === "history" ? !collectionQuery(params) : !list && params.size)) return fail(400);
    const methods = action === "planning" ? ["PATCH"] : action === "start" || action === "complete" ? ["POST"] : action === "sprints" ? sprintId ? ["GET", "PATCH"] : ["GET", "POST"] : ["GET"];
    if (!methods.includes(method)) return fail(405);
    if (method !== "GET" && (request.headers.get("origin") !== new URL(deps.siteUrl).origin || request.headers.get("sec-fetch-site") === "cross-site")) return fail(403);
    const session = await deps.verifiedSession(); if (!session) return fail(401);
    let body;
    if (method !== "GET" && action !== "start") {
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(415);
      let raw: unknown; try { raw = await request.json(); } catch { return fail(400); }
      const input = validateSprintInput(raw, action === "complete" ? "complete" : action === "planning" ? "planning" : method === "POST" ? "create" : "edit"); if (!input) return fail(400); body = JSON.stringify(input);
    }
    const path = action === "planning" ? `/tasks/${taskId}/planning` : action === "backlog" ? "/backlog" : `/sprints${sprintId ? `/${sprintId}` : ""}${["start", "complete", "progress", "history"].includes(action) ? `/${action}` : ""}`;
    const response = await deps.fetch(`${deps.apiUrl.replace(/\/$/, "")}/api/v1/organizations/${org}/projects/${project}${path}${(list || action === "history") && params.size ? `?${params}` : ""}`, { method, headers: { Authorization: `Bearer ${session.accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    const expected = method === "POST" && action === "sprints" ? 201 : 200;
    if (response.status !== expected) {
      const codes = ["ACTIVE_SPRINT_EXISTS", "UNFINISHED_CHOICE_REQUIRED", "DESTINATION_NOT_PLANNED", "SPRINT_COMPLETED", "SPRINT_NOT_PLANNED", "SPRINT_NOT_ACTIVE", "INVALID_COMPLETION_CHOICE"];
      let code: string | undefined; try { const raw: unknown = await response.json(); if (record(raw) && typeof raw.code === "string" && codes.includes(raw.code)) code = raw.code; } catch {}
      return fail([400, 401, 403, 404, 409].includes(response.status) ? response.status : 502, code);
    }
    const raw: unknown = await response.json(); let parsed;
    if (action === "progress") parsed = parseProgress(raw);
    else if (action === "history") parsed = parseCollection(raw, item => parseHistory([item], sprintId!)?.[0] ?? null);
    else if (action === "planning") parsed = parseTask(raw, org, project, taskId);
    else if (list) parsed = parseSprintPage(raw, org, project, query!);
    else parsed = parseSprint(raw, org, project, sprintId);
    if (!parsed || (method === "POST" && action === "sprints" && "createdBy" in parsed && parsed.createdBy !== session.user.id)) return fail(502);
    return Response.json(parsed, { status: expected, headers });
  } catch { return fail(502); }
}
