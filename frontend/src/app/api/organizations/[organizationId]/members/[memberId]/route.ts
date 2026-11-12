import { verifiedSession } from "@/lib/auth";
import { proxyTeam } from "@/lib/team-proxy";
type Context = { params: Promise<{ organizationId: string; memberId: string }> };
async function handle(request: Request, context: Context) {
  return proxyTeam(request, await context.params, {
    verifiedSession, fetch, apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
    development: process.env.NODE_ENV === "development",
  });
}
export const PATCH = handle;
export const DELETE = handle;

export const GET = handle;
