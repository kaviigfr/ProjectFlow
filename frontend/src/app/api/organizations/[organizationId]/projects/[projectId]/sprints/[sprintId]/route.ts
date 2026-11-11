import { verifiedSession } from "@/lib/auth";
import { proxySprints } from "@/lib/sprint-proxy";
type Context = { params: Promise<{ organizationId: string; projectId: string; sprintId: string }> };
async function handle(request: Request, context: Context) {
  return proxySprints(request, { ...await context.params, action: "sprints" }, {
    verifiedSession, fetch, apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  });
}
export const GET = handle;
export const PATCH = handle;
