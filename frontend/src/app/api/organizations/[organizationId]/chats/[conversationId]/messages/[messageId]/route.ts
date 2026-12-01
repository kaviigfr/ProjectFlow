import { verifiedSession } from "@/lib/auth";
import { proxyMessaging } from "@/lib/messaging-proxy";
type Context={params:Promise<{organizationId:string;conversationId:string;messageId:string}>};
async function handle(request:Request,context:Context){const p=await context.params;return proxyMessaging(request,p.organizationId,[p.conversationId,'messages',p.messageId],{verifiedSession,fetch,apiUrl:process.env.NEXT_PUBLIC_API_URL||"http://localhost:8080",siteUrl:process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000"});}
export const PATCH=handle;
export const DELETE=handle;
export const GET=handle;
