import { verifiedSession } from "@/lib/auth";
import { proxyAnalytics } from "@/lib/analytics-proxy";
type Context = { params: Promise<{ organizationId: string; projectId: string }> };
export async function GET(request: Request, context: Context) {
  return proxyAnalytics(request, { ...await context.params, kind: "overview" }, { verifiedSession, fetch, apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080" });
}
