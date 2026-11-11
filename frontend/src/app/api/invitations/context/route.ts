import { cookies } from "next/headers";
import { verifiedSession } from "@/lib/auth";
import { INVITATION_COOKIE, validInviteToken } from "@/lib/invitation-flow";
import { sameOrigin, teamFailure, teamHeaders } from "@/lib/team-proxy";
import { isObject } from "@/lib/team";
const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 3600 };
export async function POST(request: Request) {
  try {
    if (!sameOrigin(request, process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000")) return teamFailure(403, "TEAM_FORBIDDEN");
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return teamFailure(415, "INVALID_INPUT");
    const raw: unknown = await request.json();
    if (!isObject(raw) || Object.keys(raw).join() !== "token" || !validInviteToken(raw.token)) return teamFailure(400, "INVALID_INPUT");
    (await cookies()).set(INVITATION_COOKIE, raw.token, options);
    return Response.json({ captured: true }, { headers: teamHeaders });
  } catch { return teamFailure(400, "INVALID_INPUT"); }
}
export async function GET() {
  const cookie = (await cookies()).get(INVITATION_COOKIE)?.value;
  const session = await verifiedSession();
  return Response.json({ hasInvitation: validInviteToken(cookie), signedIn: !!session, email: session?.user.email || null }, { headers: teamHeaders });
}
