import { isUuid, parseProject, projectErrorMessage, validateProjectInput } from "./projects.ts";

type Dependencies = {
  verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>;
  fetch: typeof fetch; apiUrl: string; siteUrl: string;
};
const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => Response.json({ error: projectErrorMessage(status) }, { status, headers });
export async function proxyProjects(request: Request, params: { organizationId: string; projectId?: string }, dependencies: Dependencies) {
  try {
    const { organizationId, projectId } = params;
    if (!isUuid(organizationId) || (projectId !== undefined && !isUuid(projectId))) return fail(400);
    const method = request.method;
    if (!(method === "GET" || (method === "POST" && !projectId) || (method === "PATCH" && projectId))) return fail(405);
    const mutation = method !== "GET";
    if (mutation && (request.headers.get("origin") !== new URL(dependencies.siteUrl).origin || request.headers.get("sec-fetch-site") === "cross-site")) {
      return Response.json({ error: "A same-origin request is required." }, { status: 403, headers });
    }
    const session = await dependencies.verifiedSession();
    if (!session) return fail(401);
    let body: string | undefined;
    if (mutation) {
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(415);
      let raw: unknown;
      try { raw = await request.json(); } catch { return fail(400); }
      const input = validateProjectInput(raw, method === "POST" ? "create" : "patch");
      if (!input) return fail(400);
      body = JSON.stringify(input);
    }
    const path = `/api/v1/organizations/${organizationId}/projects${projectId ? `/${projectId}` : ""}`;
    const response = await dependencies.fetch(`${dependencies.apiUrl.replace(/\/$/, "")}${path}`, {
      method, headers: { Authorization: `Bearer ${session.accessToken}`, ...(mutation ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const expected = method === "POST" ? 201 : 200;
    if (response.status !== expected) return fail([400, 401, 403, 404, 409].includes(response.status) ? response.status : 502);
    const raw: unknown = await response.json();
    if (method === "GET" && !projectId) {
      if (!Array.isArray(raw)) return fail(502);
      const projects = raw.map(item => parseProject(item, organizationId));
      if (projects.some(item => item === null)) return fail(502);
      return Response.json(projects, { headers });
    }
    const project = parseProject(raw, organizationId, projectId);
    if (!project || (method === "POST" && project.createdBy !== session.user.id)) return fail(502);
    return Response.json(project, { status: expected, headers });
  } catch { return fail(502); }
}
