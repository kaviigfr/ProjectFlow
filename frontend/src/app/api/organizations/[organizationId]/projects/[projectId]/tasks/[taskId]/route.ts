import { verifiedSession } from "@/lib/auth";
import { proxyTasks } from "@/lib/task-proxy";

type Context = { params: Promise<{ organizationId: string; projectId: string; taskId: string }> };
async function handle(request: Request, context: Context) {
  return proxyTasks(request, { ...await context.params }, {
    verifiedSession, fetch,
    apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  });
}
export const GET = handle;
export const PATCH = handle;
