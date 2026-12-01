import {verifiedSession} from '@/lib/auth';
import {proxyMyTasks} from '@/lib/my-tasks';
export async function GET(request:Request,context:{params:Promise<{organizationId:string}>}){
 return proxyMyTasks(request,(await context.params).organizationId,{verifiedSession,fetch,apiUrl:process.env.NEXT_PUBLIC_API_URL||'http://localhost:8080'});
}
