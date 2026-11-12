import { isUuid } from "./projects.ts";
import { collectionQuery, parseCollection, parseOrganization } from "./collection-pagination.ts";
type Dependencies = { verifiedSession: () => Promise<{ accessToken: string } | null>; fetch: typeof fetch; apiUrl: string };
export async function proxyOrganizations(request: Request, id: string | undefined, deps: Dependencies) {
  const headers = { "Cache-Control": "private, no-store" };
  const fail = (status: number) => Response.json({ error: "Unable to load organizations." }, { status, headers });
  try {
    const params = new URL(request.url).searchParams;
    if (request.method !== "GET") return fail(405);
    if (id ? !isUuid(id) || params.size : !collectionQuery(params)) return fail(400);
    const session = await deps.verifiedSession(); if (!session) return fail(401);
    const response = await deps.fetch(`${deps.apiUrl.replace(/\/$/, "")}/api/v1/organizations${id ? `/${id}` : ""}${params.size ? `?${params}` : ""}`, { headers: { Authorization: `Bearer ${session.accessToken}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (response.status !== 200) return fail([400,401,403,404].includes(response.status) ? response.status : 502);
    const raw: unknown = await response.json(); const parsed = id ? parseOrganization(raw) : parseCollection(raw, parseOrganization);
    if (!parsed || id && "id" in parsed && parsed.id !== id) return fail(502);
    return Response.json(parsed, { headers });
  } catch { return fail(502); }
}
