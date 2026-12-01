import {isUuid} from './projects.ts';
import {object,parseCollection} from './collection-pagination.ts';
import {validTaskCursor} from './task-pagination.ts';
export const ACTIVITY_LABELS={TASK_CREATED:'created a task',STATUS_CHANGED:'changed task status',PRIORITY_CHANGED:'changed task priority',ASSIGNEE_CHANGED:'changed task assignment',TASK_EDITED:'updated a task',SPRINT_CHANGED:'changed a task’s sprint',ESTIMATE_CHANGED:'changed a task estimate',SPRINT_CREATED:'created a sprint',SPRINT_UPDATED:'updated a sprint',SPRINT_STARTED:'started a sprint',SPRINT_COMPLETED:'completed a sprint',PROJECT_CREATED:'created a project',INVITATION_ACCEPTED:'accepted a workspace invitation'} as const;
export type OrganizationEvent={id:string;organizationId:string;type:keyof typeof ACTIVITY_LABELS;source:'TASK'|'SPRINT'|'PROJECT'|'TEAM';actorId:string|null;actorName:string|null;projectId:string|null;projectName:string|null;taskId:string|null;taskTitle:string|null;sprintId:string|null;sprintName:string|null;createdAt:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&isUuid(v);
const name=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=150;
export function activityQuery(params:URLSearchParams){
 const result=new URLSearchParams(params);
 for(const [key,value]of params){if(!['limit','cursor','type','projectId','actorId'].includes(key)||params.getAll(key).length!==1)return null;
  if(key==='limit'&&(!/^[1-9][0-9]?$/.test(value)||Number(value)>50)||key==='cursor'&&!validTaskCursor(value)||key==='type'&&!Object.hasOwn(ACTIVITY_LABELS,value)||['projectId','actorId'].includes(key)&&!uuid(value))return null;
  if(['projectId','actorId'].includes(key))result.set(key,value.toLowerCase());
 }return result;
}
export function parseOrganizationActivity(raw:unknown,org:string,q=new URLSearchParams()){
 const page=parseCollection(raw,v=>{
  if(!object(v)||v.organizationId!==org||typeof v.type!=='string'||!Object.hasOwn(ACTIVITY_LABELS,v.type)||(typeof v.source!=='string'||!['TASK','SPRINT','PROJECT','TEAM'].includes(v.source))||typeof v.id!=='string'||!v.id.startsWith(v.source+':')||!uuid(v.id.slice(v.id.indexOf(':')+1))||!(v.actorId===null||uuid(v.actorId))||!(v.actorName===null||name(v.actorName))||!(v.source==='TEAM'?v.projectId===null&&v.projectName===null:uuid(v.projectId)&&name(v.projectName))||!(v.taskId===null||uuid(v.taskId))||!(v.sprintId===null||uuid(v.sprintId))||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt)))return null;
  if(v.source==='TEAM'&&(v.type!=='INVITATION_ACCEPTED'||v.taskId!==null||v.taskTitle!==null||v.sprintId!==null||v.sprintName!==null)||v.source==='TASK'&&(!uuid(v.taskId)||!name(v.taskTitle)||v.sprintId!==null||v.sprintName!==null||!['TASK_CREATED','STATUS_CHANGED','PRIORITY_CHANGED','ASSIGNEE_CHANGED','TASK_EDITED','SPRINT_CHANGED','ESTIMATE_CHANGED'].includes(v.type))||v.source==='SPRINT'&&(!uuid(v.sprintId)||!name(v.sprintName)||v.taskId!==null||v.taskTitle!==null||!['SPRINT_CREATED','SPRINT_UPDATED','SPRINT_STARTED','SPRINT_COMPLETED'].includes(v.type))||v.source==='PROJECT'&&(v.id!=='PROJECT:'+v.projectId||v.type!=='PROJECT_CREATED'||v.taskId!==null||v.taskTitle!==null||v.sprintId!==null||v.sprintName!==null))return null;
  if(q.has('type')&&v.type!==q.get('type')||q.has('projectId')&&v.projectId!==q.get('projectId')||q.has('actorId')&&v.actorId!==q.get('actorId'))return null;
  return {id:v.id,organizationId:org,type:v.type,source:v.source,actorId:v.actorId,actorName:v.actorName,projectId:v.projectId,projectName:v.projectName,taskId:v.taskId,taskTitle:v.taskTitle,sprintId:v.sprintId,sprintName:v.sprintName,createdAt:v.createdAt} as OrganizationEvent;
 });return page&&page.items.length<=Number(q.get('limit')||20)?page:null;
}
export function activityLink(e:OrganizationEvent){if(e.source==='TEAM')return `/dashboard?view=team&organizationId=${e.organizationId}`;const base=`/dashboard?view=projects&organizationId=${e.organizationId}&projectId=${e.projectId}`;return e.taskId?base+'&taskId='+e.taskId:base;}
export function relativeActivityTime(value:string,now:number){const diff=(Date.parse(value)-now)/1000,abs=Math.abs(diff);const [unit,size]=abs<60?['second',1]:abs<3600?['minute',60]:abs<86400?['hour',3600]:['day',86400];return new Intl.RelativeTimeFormat(undefined,{numeric:'auto'}).format(Math.round(diff/Number(size)),unit as Intl.RelativeTimeFormatUnit);}
export async function proxyOrganizationActivity(request:Request,org:string,deps:{verifiedSession:()=>Promise<{user:{id:string};accessToken:string}|null>;fetch:typeof fetch;apiUrl:string}){
 const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};const fail=(status:number)=>Response.json({error:status===401?'Sign in again.':'Activity could not load. Refresh and check workspace access.'},{status,headers});
 try{if(request.method!=='GET')return fail(405);if(!isUuid(org))return fail(400);const q=activityQuery(new URL(request.url).searchParams);if(!q)return fail(400);const session=await deps.verifiedSession();if(!session)return fail(401);
 const response=await deps.fetch(`${deps.apiUrl.replace(/\/$/,'')}/api/v1/organizations/${org}/activity${q.size?'?'+q:''}`,{headers:{Authorization:'Bearer '+session.accessToken},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 if(response.status!==200)return fail([400,401,403,404,429].includes(response.status)?response.status:502);const page=parseOrganizationActivity(await response.json(),org,q);return page?Response.json(page,{headers}):fail(502);
 }catch{return fail(502);}
}
