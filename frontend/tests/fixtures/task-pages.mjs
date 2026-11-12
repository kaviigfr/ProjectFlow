// Upgrade legacy browser mock datasets to the new wire contract. Product code has no array fallback.
export const sprintPageFixture = `
const legacySprintFetch=window.fetch;
window.fetch=async(url,options={})=>{
 const u=new URL(url,location.origin),path=u.pathname;
 if((options.method||'GET')!=='GET'||!path.endsWith('/sprints'))return legacySprintFetch(url,options);
 const response=await legacySprintFetch(path,options);if(!response.ok)return response;
 const raw=await response.json();if(!Array.isArray(raw))return Response.json(raw);
 const statuses=(u.searchParams.get('status')||'ACTIVE,COMPLETED,PLANNED').split(',').sort();
 const matches=raw.filter(s=>statuses.includes(s.status)),start=u.searchParams.has('cursor')?Number(atob(u.searchParams.get('cursor'))):0,limit=Number(u.searchParams.get('limit')||20);
 return Response.json({organizationId:path.split('/')[3],projectId:path.split('/')[5],statuses,items:matches.slice(start,start+limit),nextCursor:start+limit<matches.length?btoa(String(start+limit)).replace(/=/g,''):null,activeSprintId:raw.find(s=>s.status==='ACTIVE')?.id||null});
};
`;
export const taskPageFixture = `
const legacyTaskFetch=window.fetch;
window.fetch=async(url,options={})=>{
 const parsed=new URL(url,location.origin),path=parsed.pathname;
 if((options.method||'GET')!=='GET'||!(/\\/(tasks|backlog)$/.test(path)))return legacyTaskFetch(url,options);
 const response=await legacyTaskFetch(path.replace(/\\/backlog$/,'/tasks'),options);
 if(!response.ok)return response;
 const raw=await response.json();if(!Array.isArray(raw))return Response.json(raw);
 const sprint=path.endsWith('/backlog')?'backlog':parsed.searchParams.get('sprint')||'all';
 const appliedSprintId=sprint==='active'?(window.sprints?.find(s=>s.status==='ACTIVE')?.id||null):['all','backlog'].includes(sprint)?null:sprint;
 const status=parsed.searchParams.get('status'),counts={BACKLOG:0,TODO:0,IN_PROGRESS:0,IN_REVIEW:0,DONE:0};
 const matches=raw.map(t=>({...t,sprintId:t.sprintId??null,storyPoints:t.storyPoints??null})).filter(t=>(!status||t.status===status)&&(sprint==='all'||(sprint==='backlog'?!t.sprintId:appliedSprintId!==null&&t.sprintId===appliedSprintId)));
 matches.forEach(t=>counts[t.status]++);
 const start=parsed.searchParams.has('cursor')?Number(atob(parsed.searchParams.get('cursor'))):0,limit=Number(parsed.searchParams.get('limit')||20),items=matches.slice(start,start+limit);
 return Response.json({organizationId:path.split('/')[3],projectId:path.split('/')[5],sprint,appliedSprintId,status,items,nextCursor:start+limit<matches.length?btoa(String(start+limit)).replace(/=/g,''):null,counts});
 };
${sprintPageFixture}
`;
export function taskPage(items, org, project, extra={}) {
 const counts={BACKLOG:0,TODO:0,IN_PROGRESS:0,IN_REVIEW:0,DONE:0};items.forEach(t=>counts[t.status]++);
 return {organizationId:org,projectId:project,sprint:'all',appliedSprintId:null,status:null,items,nextCursor:null,counts,...extra};
}

export function sprintPage(items, org, project, extra={}) {
 return {organizationId:org,projectId:project,statuses:['ACTIVE','COMPLETED','PLANNED'],items,nextCursor:null,activeSprintId:items.find(s=>s.status==='ACTIVE')?.id||null,...extra};
}
