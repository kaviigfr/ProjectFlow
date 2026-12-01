import { verifiedSession } from "@/lib/auth";
import { proxyChat } from "@/lib/chat-proxy";
type Context = { params: Promise<{ organizationId: string; conversationId: string }> };
async function handle(request: Request, context: Context) {
  return proxyChat(request, await context.params, {
    verifiedSession, fetch,
    apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  });
}
export const GET = handle;
export const POST = handle;
