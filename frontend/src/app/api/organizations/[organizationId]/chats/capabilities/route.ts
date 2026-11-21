import { verifiedSession } from "@/lib/auth";
import { proxyMessaging } from "@/lib/messaging-proxy";
export async function GET(request:Request,context:{params:Promise<{organizationId:string}>}){return proxyMessaging(request,(await context.params).organizationId,["capabilities"],{verifiedSession,fetch,apiUrl:process.env.NEXT_PUBLIC_API_URL||"http://localhost:8080",siteUrl:process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000"});}
