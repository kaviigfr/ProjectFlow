import { isUuid } from "./projects.ts";
import { object } from "./collection-pagination.ts";
import { sameOrigin } from "./team-proxy.ts";
import { chatError, parseConversation, parseConversations, parseMessage, parseMessages } from "./chat.ts";
export type MessagingDeps={verifiedSession:()=>Promise<{user:{id:string};accessToken:string}|null>;fetch:typeof fetch;apiUrl:string;siteUrl:string};
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"};
const allowed=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const uuid=(v:unknown):v is string=>typeof v==="string"&&isUuid(v);
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&!!v.trim()&&v.length<=max;
export async function proxyMessaging(request:Request,org:string,segments:string[],deps:MessagingDeps){
 const method=request.method,mutation=method!=="GET";const fail=(s:number)=>Response.json({error:chatError(s,mutation)},{status:s,headers});
 try{
  if(!isUuid(org)||segments.some(x=>!x||x.includes('/')||x.includes('%')))return fail(400);
  const [c,action,id,extra]=segments;const conv=uuid(c)?c:undefined;
  let methods:string[]=[],kind="",empty=false;
  if(!segments.length){methods=['GET'];kind='conversations';}
  else if(segments.length===1&&c==='capabilities'){methods=['GET'];kind='capabilities';}
  else if(segments.length===1&&c==='direct'){methods=['POST'];kind='direct';}
  else if(segments.length===1&&c==='channels'){methods=['POST'];kind='channel';}
  else if(segments.length===1&&c==='default'){methods=['POST'];kind='conversation';empty=true;}
  else if(conv&&segments.length===1){methods=['GET','PATCH'];kind='channelEdit';}
  else if(conv&&segments.length===2&&['join','leave','read','typing'].includes(action)){methods=['POST'];kind=action==='join'?'conversation':'empty';empty=action!=='read';}
  else if(conv&&action==='members'&&segments.length===2){methods=['GET','POST'];kind='members';}
  else if(conv&&action==='members'&&segments.length===3&&uuid(id)){methods=['DELETE'];kind='empty';empty=true;}
  else if(conv&&action==='messages'&&segments.length===2){methods=['GET','POST'];kind='messages';}
  else if(conv&&action==='messages'&&segments.length===3&&uuid(id)){methods=['GET','PATCH','DELETE'];kind='message';empty=method==='DELETE';}
  else if(conv&&action==='messages'&&segments.length===4&&uuid(id)&&extra==='reactions'){methods=['POST'];kind='reaction';}
  else return fail(400);
  if(!methods.includes(method))return fail(405);
  if(mutation&&!sameOrigin(request,deps.siteUrl))return fail(403);
  const query=new URL(request.url).searchParams,params=new URLSearchParams();
  const keys=method==='GET'?(kind==='conversations'?['q','before','browse']:kind==='messages'?['q','before']:kind==='members'?['after']:[]):method==='DELETE'&&kind==='message'?['version']:[];
  for(const [key,value]of query){if(!keys.includes(key)||query.getAll(key).length!==1)return fail(400);if(['before','after'].includes(key)&&!uuid(value))return fail(400);if(key==='q'&&(value.length>100||/[\x00-\x1f\x7f-\x9f]/.test(value)))return fail(400);if(key==='browse'&&!['true','false'].includes(value))return fail(400);if(key==='version'&&(!/^[1-9][0-9]{0,8}$/.test(value)))return fail(400);params.set(key,value);}
  if(method==='DELETE'&&kind==='message'&&!params.has('version'))return fail(400);
  const session=await deps.verifiedSession();if(!session)return fail(401);
  let body:Record<string,unknown>|undefined;
  if(mutation&&!empty){
   if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return fail(415);
   let raw:unknown;try{raw=await request.json();}catch{return fail(400);}if(!object(raw))return fail(400);body=raw;
   if(kind==='direct'){if(!allowed(raw,['recipientId'])||!uuid(raw.recipientId)||raw.recipientId.toLowerCase()===session.user.id.toLowerCase())return fail(400);}
   else if(kind==='messages'){
    if(!allowed(raw,['body','requestId','replyTo','mentions'])||!text(raw.body,4000)||raw.requestId!==undefined&&!uuid(raw.requestId)||raw.replyTo!==undefined&&raw.replyTo!==null&&!uuid(raw.replyTo)||raw.mentions!==undefined&&(!Array.isArray(raw.mentions)||raw.mentions.length>20||!raw.mentions.every(uuid)||new Set(raw.mentions).size!==raw.mentions.length))return fail(400);
    body={...raw,body:raw.body.trim()};
   }else if(kind==='message'){if(!allowed(raw,['body','version'])||!text(raw.body,4000)||!Number.isSafeInteger(raw.version)||Number(raw.version)<1)return fail(400);}
   else if(kind==='reaction'){if(!allowed(raw,['emoji','remove'])||!['👍','❤️','😂','🎉','👀','✅'].includes(String(raw.emoji))||typeof raw.remove!=='boolean')return fail(400);}
   else if(kind==='channel'){if(!allowed(raw,['name','description','visibility','projectId'])||!text(raw.name,150)||typeof raw.description!=='string'||raw.description.length>1000||!['PUBLIC','PRIVATE'].includes(String(raw.visibility))||raw.projectId!==undefined&&raw.projectId!==null&&!uuid(raw.projectId))return fail(400);}
   else if(kind==='channelEdit'){if(!allowed(raw,['name','description','archive'])||!text(raw.name,150)||typeof raw.description!=='string'||raw.description.length>1000||typeof raw.archive!=='boolean')return fail(400);}
   else if(kind==='members'){if(!allowed(raw,['userId'])||!uuid(raw.userId))return fail(400);}
   else if(action==='read'){if(!allowed(raw,['through'])||raw.through!==null&&!uuid(raw.through))return fail(400);}
   else return fail(400);
  }
  const path=segments.length?'/'+segments.join('/'):'';
  const response=await deps.fetch(`${deps.apiUrl.replace(/\/$/,'')}/api/v1/organizations/${org}/chats${path}${params.size?'?'+params:''}`,{method,headers:{Authorization:`Bearer ${session.accessToken}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  const noContent=kind==='empty'||kind==='members'&&mutation;
  const expected=noContent?204:['direct','channel'].includes(kind)||kind==='messages'&&method==='POST'?201:200;
  if(response.status!==expected)return fail([400,401,403,404,409,410,429,503].includes(response.status)?response.status:502);
  if(noContent)return new Response(null,{status:204,headers});
  const raw:unknown=await response.json();let data:unknown;
  if(kind==='capabilities')data=object(raw)&&raw.version===2?{version:2}:null;
  else if(kind==='conversations')data=parseConversations(raw,org);
  else if(['direct','channel','conversation','channelEdit'].includes(kind))data=parseConversation(raw,org);
  else if(kind==='messages')data=mutation?parseMessage(raw,conv!):parseMessages(raw,conv!);
  else if(kind==='members')data=Array.isArray(raw)&&raw.length<=50&&raw.every(x=>object(x)&&uuid(x.id)&&text(x.fullName,150)&&['OWNER','ADMIN','MEMBER'].includes(String(x.role)))?raw.map(x=>({id:x.id,fullName:x.fullName,role:x.role})):null;
  else data=parseMessage(raw,conv!);
  if(kind==='members'&&Array.isArray(data)&&new Set(data.map(x=>x.id)).size!==data.length)return fail(502);
  if(!data||kind==='channel'&&object(data)&&data.kind==='DIRECT'||kind==='direct'&&object(data)&&data.kind!=='DIRECT'||kind==='messages'&&method==='POST'&&object(data)&&data.senderId!==session.user.id||conv&&['channelEdit','conversation'].includes(kind)&&object(data)&&data.id!==conv||['message','reaction'].includes(kind)&&object(data)&&data.id!==id)return fail(502);
  return Response.json(data,{status:expected,headers});
 }catch{return fail(502);}
}
