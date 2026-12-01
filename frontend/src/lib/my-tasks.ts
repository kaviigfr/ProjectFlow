import {isUuid} from './projects.ts';
import {parseTask,TASK_STATUSES,TASK_PRIORITIES,type Task} from './tasks.ts';
import {parseCollection,object} from './collection-pagination.ts';
import {validTaskCursor} from './task-pagination.ts';
export type MyTask={id:string;task:Task;projectName:string;assigneeName:string;sprintName:string|null};
export function myTasksQuery(params:URLSearchParams){
 const keys=['limit','cursor','q','status','priority','projectId','sprint','sort'];
 for(const [k,v]of params){if(!keys.includes(k)||params.getAll(k).length!==1)return null;
  if(k==='limit'&&(!/^[1-9][0-9]?$/.test(v)||Number(v)>50)||k==='cursor'&&!validTaskCursor(v)||k==='q'&&(v.length>100||/[\x00-\x1f\x7f-\x9f]/.test(v))||k==='status'&&!TASK_STATUSES.includes(v as Task['status'])||k==='priority'&&!TASK_PRIORITIES.includes(v as Task['priority'])||k==='projectId'&&!isUuid(v)||k==='sprint'&&!['all','none'].includes(v)&&!isUuid(v)||k==='sort'&&!['CREATED_ASC','CREATED_DESC','NAME_ASC'].includes(v))return null;
 }
 const result=new URLSearchParams(params);for(const key of ['projectId','sprint']){const value=result.get(key);if(value&&isUuid(value))result.set(key,value.toLowerCase());}return result;
}
export function parseMyTasks(raw:unknown,org:string,user:string,query=new URLSearchParams()){
 const page=parseCollection(raw,v=>{
  if(!object(v)||!object(v.task)||typeof v.task.projectId!=='string'||!isUuid(v.task.projectId))return null;
  const task=parseTask(v.task,org,v.task.projectId);
  if(!task||task.sprintId===undefined||task.assigneeId!==user||typeof v.projectName!=='string'||!v.projectName.trim()||v.projectName.length>150||typeof v.assigneeName!=='string'||!v.assigneeName.trim()||v.assigneeName.length>150||!(v.sprintName===null||typeof v.sprintName==='string'&&v.sprintName.length<=150))return null;
  if(query.has('status')&&task.status!==query.get('status')||query.has('priority')&&task.priority!==query.get('priority')||query.has('projectId')&&task.projectId!==query.get('projectId')||query.get('sprint')==='none'&&task.sprintId!==null||query.has('sprint')&&!['all','none'].includes(query.get('sprint')!)&&task.sprintId!==query.get('sprint'))return null;
  if(task.sprintId===null?v.sprintName!==null:typeof v.sprintName!=='string'||!v.sprintName.trim())return null;
  return {id:task.id,task,projectName:v.projectName,assigneeName:v.assigneeName,sprintName:v.sprintName} as MyTask;
 });
 return page&&page.items.length<=Number(query.get('limit')||20)?page:null;
}
export async function proxyMyTasks(request:Request,org:string,deps:{verifiedSession:()=>Promise<{user:{id:string};accessToken:string}|null>;fetch:typeof fetch;apiUrl:string}){
 const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
 const fail=(status:number)=>Response.json({error:status===401?'Sign in again.':'My Tasks could not load. Refresh and check your workspace access.'},{status,headers});
 try{
  if(request.method!=='GET')return fail(405);if(!isUuid(org))return fail(400);const q=myTasksQuery(new URL(request.url).searchParams);if(!q)return fail(400);
  const session=await deps.verifiedSession();if(!session)return fail(401);
  const response=await deps.fetch(`${deps.apiUrl.replace(/\/$/,'')}/api/v1/organizations/${org}/tasks/mine${q.size?'?'+q:''}`,{headers:{Authorization:`Bearer ${session.accessToken}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(response.status!==200)return fail([400,401,403,404,429].includes(response.status)?response.status:502);
  const page=parseMyTasks(await response.json(),org,session.user.id,q);return page?Response.json(page,{headers}):fail(502);
 }catch{return fail(502);}
}
