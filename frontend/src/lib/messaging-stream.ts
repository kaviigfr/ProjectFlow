import { isUuid } from "./projects.ts";
import type { MessagingDeps } from "./messaging-proxy.ts";
export async function proxyMessagingStream(request:Request,org:string,deps:MessagingDeps){
 const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"};
 const fail=(status:number)=>Response.json({error:"Live messaging is unavailable."},{status,headers});
 try{
  if(!isUuid(org)||new URL(request.url).searchParams.size)return fail(400);
  if(request.headers.get('sec-fetch-site')==='cross-site')return fail(403);
  const session=await deps.verifiedSession();if(!session)return fail(401);
  const response=await deps.fetch(`${deps.apiUrl.replace(/\/$/,'')}/api/v1/organizations/${org}/chats/events`,{headers:{Authorization:`Bearer ${session.accessToken}`,Accept:'text/event-stream'},cache:'no-store',redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(40000)])});
  if(response.status!==200||!response.headers.get('content-type')?.startsWith('text/event-stream')||!response.body)return fail([401,403,404,429].includes(response.status)?response.status:502);
  return new Response(response.body,{headers:{...headers,'Content-Type':'text/event-stream','X-Accel-Buffering':'no'}});
 }catch{return fail(502);}
}
