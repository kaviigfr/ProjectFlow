import {verifiedSession} from '@/lib/auth';
import {proxyOrganizationActivity} from '@/lib/organization-activity';
export async function GET(request:Request,context:{params:Promise<{organizationId:string}>}){return proxyOrganizationActivity(request,(await context.params).organizationId,{verifiedSession,fetch,apiUrl:process.env.NEXT_PUBLIC_API_URL||'http://localhost:8080'});}
