import { verifiedSession } from "@/lib/auth";
import { proxyCollaboration } from "@/lib/collaboration-proxy";
type Context = { params: Promise<{ organizationId: string; notificationId: string }> };
async function handle(request: Request, context: Context) {
  return proxyCollaboration(request, { ...await context.params, resource: "notifications" }, {
    verifiedSession, fetch, apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  });
}
export const PATCH = handle;
