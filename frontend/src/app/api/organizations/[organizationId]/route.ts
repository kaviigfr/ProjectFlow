import { verifiedSession } from "@/lib/auth";
import { proxyOrganizations } from "@/lib/organization-proxy";
export async function GET(request: Request, context: { params: Promise<{ organizationId: string }> }) {
  return proxyOrganizations(request, (await context.params).organizationId, { verifiedSession, fetch, apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080" });
}
