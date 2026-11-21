import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proxyOrganizationActivity,parseOrganizationActivity,activityQuery,activityLink,relativeActivityTime} from '../src/lib/organization-activity.ts';
const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',user='33333333-3333-4333-8333-333333333333',id='44444444-4444-4444-8444-444444444444';
const event={id:'TASK:'+id,organizationId:org,type:'TASK_CREATED',source:'TASK',actorId:user,actorName:'Workspace member',projectId:project,projectName:'Project',taskId:id,taskTitle:'Task',sprintId:null,sprintName:null,createdAt:'2026-11-21T12:00:00Z'};
const page={items:[event],nextCursor:null,totalCount:1};
function deps(raw=page){const calls=[];return {calls,verifiedSession:async()=>({user:{id:user},accessToken:'synthetic-server-token'}),apiUrl:'https://api.test',fetch:async(url,options)=>{calls.push({url,options});return Response.json(raw);}};}
const req=(q='')=>new Request('https://site.test/activity'+q);
test('activity proxy verifies session, scopes URL and strips private fields',async()=>{
 const d=deps({...page,items:[{...event,commentBody:'hidden',token:'hidden'}]});const r=await proxyOrganizationActivity(req(),org,d);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),page);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(d.calls[0].options.headers.Authorization,'Bearer synthetic-server-token');assert.equal(d.calls[0].options.redirect,'error');assert.ok(d.calls[0].options.signal instanceof AbortSignal);
 const missing=deps();missing.verifiedSession=async()=>null;assert.equal((await proxyOrganizationActivity(req(),org,missing)).status,401);assert.equal(missing.calls.length,0);
});
test('query, event scope, source/type, duplicates and filters fail closed',async()=>{
 for(const q of ['?userId='+id,'?type=MEMBER_REMOVED','?type=PROJECT_UPDATED','?actorId=bad','?projectId=bad','?limit=51','?type=TASK_CREATED&type=TASK_EDITED']){const d=deps();assert.equal((await proxyOrganizationActivity(req(q),org,d)).status,400);assert.equal(d.calls.length,0);}
 for(const raw of [{...page,items:[{...event,organizationId:project}]},{...page,items:[event,event],totalCount:2},{...page,items:[{...event,type:'PROJECT_CREATED'}]},{...page,items:[{...event,taskId:null}]},{...page,items:[{...event,source:['TASK']}]}])assert.equal(parseOrganizationActivity(raw,org),null);
 for(const q of ['type=STATUS_CHANGED','actorId='+id,'projectId='+id])assert.equal(parseOrganizationActivity(page,org,new URLSearchParams(q)),null);
 assert.equal(activityQuery(new URLSearchParams('type=TASK_CREATED')).get('type'),'TASK_CREATED');
});
test('safe fallback attribution, actual detail links and relative timestamps',()=>{
 assert.ok(parseOrganizationActivity({...page,items:[{...event,actorId:null,actorName:null}]},org));
 assert.ok(activityLink(event).endsWith('&taskId='+id));
 const sprint={...event,id:'SPRINT:'+id,source:'SPRINT',type:'SPRINT_STARTED',taskId:null,taskTitle:null,sprintId:id,sprintName:'Iteration'};
 assert.ok(parseOrganizationActivity({...page,items:[sprint]},org));assert.ok(activityLink(sprint).includes('projectId='+project));assert.ok(!activityLink(sprint).includes('sprintId='));
 const team={...event,id:'TEAM:'+id,source:'TEAM',type:'INVITATION_ACCEPTED',projectId:null,projectName:null,taskId:null,taskTitle:null};assert.ok(parseOrganizationActivity({...page,items:[team]},org));assert.ok(activityLink(team).includes('view=team'));
 assert.match(relativeActivityTime(event.createdAt,Date.parse('2026-11-21T12:02:00Z')),/2 minutes ago/);
});
test('scanner/provider failures and exceptions never leak upstream details',async()=>{
 for(const status of [400,401,403,404,429,500,302]){const d=deps();d.fetch=async()=>Response.json({error:'synthetic-sensitive-marker'},{status});const r=await proxyOrganizationActivity(req(),org,d);assert.equal(r.status,[400,401,403,404,429].includes(status)?status:502);assert.ok(!(await r.text()).includes('synthetic-sensitive-marker'));}
 const d=deps();d.fetch=async()=>{throw Error('synthetic-sensitive-marker')};assert.equal((await proxyOrganizationActivity(req(),org,d)).status,502);
});
