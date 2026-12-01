import { verifiedSession } from "@/lib/auth";
import { proxyCollaboration } from "@/lib/collaboration-proxy";
export async function PATCH(request:Request,context:{params:Promise<{organizationId:string}>}){return proxyCollaboration(request,{...await context.params,resource:"read-all"},{verifiedSession,fetch,apiUrl:process.env.NEXT_PUBLIC_API_URL||"http://localhost:8080",siteUrl:process.env.NEXT_PUBLIC_SITE_URL||"http://localhost:3000"});}
