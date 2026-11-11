import { cookies } from "next/headers";
import { verifiedSession } from "@/lib/auth";
import { acceptInvitation } from "@/lib/accept-invitation";
import { INVITATION_COOKIE } from "@/lib/invitation-flow";
export async function POST(request: Request) {
  const jar = await cookies();
  const response = await acceptInvitation(request, { verifiedSession, fetch,
    token: jar.get(INVITATION_COOKIE)?.value, apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  });
  if (response.ok || response.status === 410 || (response.status === 409 && (await response.clone().json()).code === "INVITATION_USED")) jar.delete(INVITATION_COOKIE);
  return response;
}
