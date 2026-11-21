import { verifiedSession } from "@/lib/auth";
import { proxyMessagingStream } from "@/lib/messaging-stream";
export const maxDuration=60;
export async function GET(request:Request,context:{params:Promise<{organizationId:string}>}){return proxyMessagingStream(request,(await context.params).organizationId,{verifiedSession,fetch,apiUrl:process.env.NEXT_PUBLIC_API_URL||"http://localhost:8080",siteUrl:process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000"});}
