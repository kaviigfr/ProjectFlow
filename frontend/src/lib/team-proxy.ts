import { collectionQuery, parseCollection } from "./collection-pagination.ts";
import { isUuid } from "./projects.ts";
import { parseMembers } from "./tasks.ts";
import { isObject, parseInvitation, ROLES, TEAM_CODES, teamMessage } from "./team.ts";
type Scope = { organizationId: string; invitationId?: string; memberId?: string };
type Dependencies = { verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>; fetch: typeof fetch; apiUrl: string; siteUrl: string; development: boolean };
export const teamHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
export function teamFailure(status: number, code: string) { return Response.json({ code, error: teamMessage(code) }, { status, headers: teamHeaders }); }
export const sameOrigin = (request: Request, siteUrl: string) => request.headers.get("origin") === new URL(siteUrl).origin && request.headers.get("sec-fetch-site") !== "cross-site";
export async function upstreamFailure(response: Response) {
  if (response.status === 401) return teamFailure(401, "UNAUTHORIZED");
  const status = [400, 403, 404, 409, 410, 503].includes(response.status) ? response.status : 502;
  let code = "UNAVAILABLE";
  try { const body: unknown = await response.json(); if (isObject(body) && typeof body.code === "string" && TEAM_CODES.includes(body.code)) code = body.code; } catch {}
  return teamFailure(status, code);
}
export async function proxyTeam(request: Request, scope: Scope, deps: Dependencies) {
  try {
    const { organizationId: org, invitationId, memberId } = scope;
    if (!isUuid(org) || (invitationId !== undefined && !isUuid(invitationId)) || (memberId !== undefined && !isUuid(memberId)) || (invitationId && memberId)) return teamFailure(400, "INVALID_INPUT");
    const method = request.method;
    const params = new URL(request.url).searchParams;
    if ((method === "GET" && !memberId && !invitationId) ? !collectionQuery(params) : params.size > 0) return teamFailure(400, "INVALID_INPUT");
    if (!(memberId ? ["GET", "PATCH", "DELETE"] : invitationId ? ["DELETE"] : ["GET", "POST"]).includes(method)) return teamFailure(405, "INVALID_INPUT");
    if (method !== "GET" && !sameOrigin(request, deps.siteUrl)) return teamFailure(403, "TEAM_FORBIDDEN");
    const session = await deps.verifiedSession(); if (!session) return teamFailure(401, "UNAUTHORIZED");
    let body;
    if (method === "POST" || method === "PATCH") {
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return teamFailure(415, "INVALID_INPUT");
      let raw: unknown; try { raw = await request.json(); } catch { return teamFailure(400, "INVALID_INPUT"); }
      if (!isObject(raw) || Object.keys(raw).sort().join(",") !== (memberId ? "role" : "email,role") || !ROLES.includes(raw.role as typeof ROLES[number])) return teamFailure(400, "INVALID_INPUT");
      if (memberId) body = JSON.stringify({ role: raw.role });
      else {
        if (raw.role === "OWNER" || typeof raw.email !== "string" || raw.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.email.trim())) return teamFailure(400, "INVALID_INPUT");
        body = JSON.stringify({ email: raw.email.trim().toLowerCase(), role: raw.role });
      }
    }
    const path = memberId ? `members/${memberId}` : `invitations${invitationId ? `/${invitationId}` : ""}`;
    const response = await deps.fetch(`${deps.apiUrl.replace(/\/$/, "")}/api/v1/organizations/${org}/${path}${params.size ? `?${params}` : ""}`, {
      method, headers: { Authorization: `Bearer ${session.accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body } : {}),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
    });
    const expected = method === "POST" ? 201 : method === "DELETE" ? 204 : 200;
    if (response.status !== expected) return upstreamFailure(response);
    if (expected === 204) return new Response(null, { status: 204, headers: teamHeaders });
    const raw: unknown = await response.json();
    if (memberId) { const members = parseMembers([raw]); return members?.[0]?.id === memberId ? Response.json(members[0], { headers: teamHeaders }) : teamFailure(502, "UNAVAILABLE"); }
    if (method === "GET") {
      const parsed = parseCollection(raw, item => parseInvitation(item, org));
      return parsed ? Response.json(parsed, { headers: teamHeaders }) : teamFailure(502, "UNAVAILABLE");
    }
    if (!isObject(raw)) return teamFailure(502, "UNAVAILABLE");
    const invitation = parseInvitation(raw.invitation, org); if (!invitation) return teamFailure(502, "UNAVAILABLE");
    let developmentLink: string | null = null;
    if (deps.development && typeof raw.developmentLink === "string") {
      const link = new URL(raw.developmentLink);
      if (link.origin === new URL(deps.siteUrl).origin && link.pathname === "/invitations/accept" && /^#token=[A-Za-z0-9_-]{43}$/.test(link.hash) && !link.search && !link.username && !link.password) developmentLink = link.href;
    }
    return Response.json({ invitation, developmentLink }, { status: 201, headers: teamHeaders });
  } catch { return teamFailure(502, "UNAVAILABLE"); }
}
