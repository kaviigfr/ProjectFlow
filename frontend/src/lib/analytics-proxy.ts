import { collectionQuery } from "./collection-pagination.ts";
import { isUuid } from "./projects.ts";
import { analyticsParsers, analyticsError, type AnalyticsKind } from "./analytics.ts";
type Dependencies = { verifiedSession: () => Promise<{ accessToken: string } | null>; fetch: typeof fetch; apiUrl: string };
export async function proxyAnalytics(request: Request, scope: { organizationId: string; projectId: string; kind: AnalyticsKind }, deps: Dependencies) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  const fail = (status: number) => Response.json({ error: analyticsError(status) }, { status, headers });
  try {
    const { organizationId: org, projectId: project, kind } = scope;
    if (!isUuid(org) || !isUuid(project) || !Object.hasOwn(analyticsParsers, kind) || (kind === "workload" ? !collectionQuery(new URL(request.url).searchParams) : new URL(request.url).search)) return fail(400);
    if (request.method !== "GET") return fail(405);
    const session = await deps.verifiedSession(); if (!session) return fail(401);
    const response = await deps.fetch(`${deps.apiUrl.replace(/\/$/, "")}/api/v1/organizations/${org}/projects/${project}/analytics/${kind}${new URL(request.url).search}`, { headers: { Authorization: `Bearer ${session.accessToken}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (response.status !== 200) return fail([400, 401, 403, 404].includes(response.status) ? response.status : 502);
    const parsed = analyticsParsers[kind](await response.json(), org, project);
    return parsed ? Response.json(parsed, { headers }) : fail(502);
  } catch { return fail(502); }
}
