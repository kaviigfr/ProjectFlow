import { verifiedSession } from "@/lib/auth";
import { proxyProjects } from "@/lib/project-proxy";

type Context = { params: Promise<{ organizationId: string; projectId: string }> };
async function handle(request: Request, context: Context) {
  return proxyProjects(request, await context.params, {
    verifiedSession, fetch,
    apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  });
}
export const GET = handle;
export const PATCH = handle;
