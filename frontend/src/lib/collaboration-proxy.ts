import { isUuid } from "./projects.ts";
import { collaborationError, object, parseActivity, parseComment, parseNotification, parsePage, validateCommentInput } from "./collaboration.ts";
type Scope = { organizationId: string; projectId?: string; taskId?: string; resource: "comments" | "activity" | "notifications" | "unread-count" | "read-all"; commentId?: string; notificationId?: string };
type Dependencies = { verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>; fetch: typeof fetch; apiUrl: string; siteUrl: string };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
export async function proxyCollaboration(request: Request, scope: Scope, deps: Dependencies) {
  const fail = (status: number) => Response.json({ error: collaborationError(status) }, { status, headers });
  try {
    const { organizationId: org, projectId, taskId, resource, commentId, notificationId } = scope;
    const taskResource = resource === "comments" || resource === "activity";
    if (!isUuid(org) || (taskResource && (!projectId || !isUuid(projectId) || !taskId || !isUuid(taskId))) || (commentId !== undefined && !isUuid(commentId)) || (notificationId !== undefined && !isUuid(notificationId))) return fail(400);
    const method = request.method;
    const allowed = resource === "read-all" ? ["PATCH"] : resource === "activity" || resource === "unread-count" ? ["GET"] : resource === "notifications" ? notificationId ? ["PATCH"] : ["GET"] : commentId ? ["PATCH", "DELETE"] : ["GET", "POST"];
    if (!allowed.includes(method)) return fail(405);
    if (method !== "GET" && (request.headers.get("origin") !== new URL(deps.siteUrl).origin || request.headers.get("sec-fetch-site") === "cross-site")) return fail(403);
    const query = new URL(request.url).searchParams, params = new URLSearchParams();
    const list = method === "GET" && resource !== "unread-count";
    if ([...query.keys()].some(k => !(list ? ["limit", "before"] : method === "DELETE" ? ["version"] : []).includes(k)) || [...new Set(query.keys())].some(k => query.getAll(k).length !== 1)) return fail(400);
    if (list) {
      if (query.has("limit")) { const n = query.get("limit")!; if (!/^\d+$/.test(n) || Number(n) < 1 || Number(n) > 50) return fail(400); params.set("limit", n); }
      if (query.has("before")) { const before = query.get("before")!; if (!/^[A-Za-z0-9_-]{1,200}$/.test(before)) return fail(400); params.set("before", before); }
    }
    if (method === "DELETE") { const n = query.get("version") || ""; if (!/^\d+$/.test(n) || Number(n) < 1 || Number(n) > 2147483647) return fail(400); params.set("version", n); }
    const session = await deps.verifiedSession(); if (!session) return fail(401);
    let body;
    if (method === "POST" || (method === "PATCH" && resource === "comments")) {
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(415);
      let raw: unknown; try { raw = await request.json(); } catch { return fail(400); }
      const input = validateCommentInput(raw, method === "POST"); if (!input) return fail(400); body = JSON.stringify(input);
    }
    const path = taskResource ? `/projects/${projectId}/tasks/${taskId}/${resource}${commentId ? `/${commentId}` : ""}` : `/notifications${resource === "read-all" ? "/read-all" : resource === "unread-count" ? "/unread-count" : notificationId ? `/${notificationId}/read` : ""}`;
    const response = await deps.fetch(`${deps.apiUrl.replace(/\/$/, "")}/api/v1/organizations/${org}${path}${params.size ? `?${params}` : ""}`, {
      method, headers: { Authorization: `Bearer ${session.accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const expected = method === "POST" ? 201 : method === "DELETE" || notificationId || resource === "read-all" ? 204 : 200;
    if (response.status !== expected) return fail([400, 401, 403, 404, 409, 410].includes(response.status) ? response.status : 502);
    if (expected === 204) return new Response(null, { status: 204, headers });
    const raw: unknown = await response.json();
    if (resource === "unread-count") return object(raw) && Number.isSafeInteger(raw.count) && Number(raw.count) >= 0 ? Response.json({ count: raw.count }, { headers }) : fail(502);
    const parse = (v: unknown) => resource === "comments" ? parseComment(v, org, taskId!, commentId) : resource === "activity" ? parseActivity(v, org, taskId!) : parseNotification(v, org);
    const parsed = list ? parsePage(raw, parse) : parse(raw);
    if (!parsed || (method === "POST" && "authorId" in parsed && parsed.authorId !== session.user.id)) return fail(502);
    return Response.json(parsed, { status: expected, headers });
  } catch { return fail(502); }
}
