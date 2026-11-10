import { verifiedSession } from "@/lib/auth";
import { createOrganization } from "@/lib/organization-creation";

export async function POST(request: Request) {
  return createOrganization(request, {
    verifiedSession,
    fetch,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
    apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
  });
}
