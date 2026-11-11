import { isUuid } from "./projects.ts";
import { validInviteToken, isObject } from "./team.ts";
import { sameOrigin, teamFailure, teamHeaders, upstreamFailure } from "./team-proxy.ts";
type Dependencies = { verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>; fetch: typeof fetch; apiUrl: string; siteUrl: string; token: string | undefined };
export async function acceptInvitation(request: Request, deps: Dependencies) {
  try {
    if (!sameOrigin(request, deps.siteUrl)) return teamFailure(403, "TEAM_FORBIDDEN");
    const session = await deps.verifiedSession(); if (!session) return teamFailure(401, "UNAUTHORIZED");
    if (!validInviteToken(deps.token)) return teamFailure(404, "INVITATION_NOT_FOUND");
    // The token comes exclusively from the HttpOnly cookie; no client identity or role input.
    const response = await deps.fetch(`${deps.apiUrl.replace(/\/$/, "")}/api/v1/invitations/accept`, {
      method: "POST", headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ token: deps.token }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 200) return upstreamFailure(response);
    const raw: unknown = await response.json();
    if (!isObject(raw) || typeof raw.organizationId !== "string" || !isUuid(raw.organizationId)) return teamFailure(502, "UNAVAILABLE");
    return Response.json({ organizationId: raw.organizationId }, { headers: teamHeaders });
  } catch { return teamFailure(502, "UNAVAILABLE"); }
}
