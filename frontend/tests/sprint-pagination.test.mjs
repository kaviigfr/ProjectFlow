import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sprintQuery,parseSprintPage} from '../src/lib/sprint-pagination.ts';
import {proxySprints} from '../src/lib/sprint-proxy.ts';
import {sprintPage} from './fixtures/task-pages.mjs';
const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444',at='2026-11-12T00:00:00.123456Z';
const progress={totalTasks:0,completedTasks:0,remainingTasks:0,totalStoryPoints:0,completedStoryPoints:0,remainingStoryPoints:0,completionPercentage:0};
const sprint={id,organizationId:org,projectId:project,name:'Sprint',goal:null,startDate:'2026-11-01',endDate:'2026-11-14',status:'PLANNED',createdBy:null,createdAt:at,updatedAt:at,startedAt:null,completedAt:null,progress};
const scope={organizationId:org,projectId:project,action:'sprints'};
const request=q=>new Request('http://localhost/api/sprints'+(q?'?'+q:''));
function deps(raw,extra={}){const calls=[];return{calls,verifiedSession:async()=>({user:{id},accessToken:'fixture-token'}),fetch:async(url,options)=>{calls.push({url,options});return Response.json(raw)},apiUrl:'http://backend',siteUrl:'http://localhost',...extra};}
test('sprint query normalizes status sets and rejects unsafe limits, cursors and ambiguity',()=>{
 assert.equal(sprintQuery(new URLSearchParams()).limit,20);
 assert.deepEqual(sprintQuery(new URLSearchParams('status=PLANNED,ACTIVE')).statuses,['ACTIVE','PLANNED']);
 for(const limit of [1,20,50])assert.equal(sprintQuery(new URLSearchParams('limit='+limit)).limit,limit);
 for(const q of ['limit=0','limit=51','limit=01','limit=-1','limit=1.5','limit=1&limit=2','status=','status=BAD','status=ACTIVE,ACTIVE','status=PLANNED,','status=ACTIVE&status=PLANNED','cursor=','cursor=A','cursor='+'a'.repeat(1025),'sort=name'])assert.equal(sprintQuery(new URLSearchParams(q)),null,q);
});
test('sprint pages validate scope, status, bounds and active identity without assuming active is on-page',()=>{
 const query=sprintQuery(new URLSearchParams()),page=sprintPage([sprint],org,project,{activeSprintId:other});
 assert.deepEqual(parseSprintPage({...page,privateEmail:'private',items:[{...sprint,token:'private'}]},org,project,query),page);
 for(const patch of [{organizationId:project},{projectId:org},{statuses:['ACTIVE,COMPLETED,PLANNED']},{items:[sprint,sprint]},{items:Array(21).fill(sprint)},{activeSprintId:id},{nextCursor:'!'},{items:[],nextCursor:'bmV4dA'}])assert.equal(parseSprintPage({...page,...patch},org,project,query),null);
 const active={...sprint,status:'ACTIVE',startedAt:at};assert.equal(parseSprintPage(sprintPage([active],org,project),org,project,query).activeSprintId,id);
 assert.equal(parseSprintPage(sprintPage([active],org,project,{activeSprintId:null}),org,project,query),null);
 assert.equal(parseSprintPage(page,org,project,sprintQuery(new URLSearchParams('status=ACTIVE'))),null);
 assert.equal(parseSprintPage([sprint],org,project,query),null);
});
test('proxy forwards validated sprint pagination and retains private bounded response controls',async()=>{
 const page=sprintPage([sprint],org,project,{statuses:['ACTIVE','PLANNED'],activeSprintId:other}),d=deps(page);
 const r=await proxySprints(request('status=PLANNED,ACTIVE&limit=50&cursor=bmV4dA'),scope,d);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),page);assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.ok(d.calls[0].url.endsWith('/sprints?status=PLANNED%2CACTIVE&limit=50&cursor=bmV4dA'));
 assert.equal(d.calls[0].options.cache,'no-store');assert.equal(d.calls[0].options.redirect,'error');assert.ok(d.calls[0].options.signal instanceof AbortSignal);
 for(const q of ['limit=51','status=BAD','cursor=','limit=1&limit=2']){const bad=deps({});assert.equal((await proxySprints(request(q),scope,bad)).status,400);assert.equal(bad.calls.length,0)}
 const missing=deps({}, {verifiedSession:async()=>null});assert.equal((await proxySprints(request(),scope,missing)).status,401);assert.equal(missing.calls.length,0);
 assert.equal((await proxySprints(request(),scope,deps({...page,organizationId:other}))).status,502);
 const single=deps(sprint);assert.equal((await proxySprints(request(),{...scope,sprintId:id},single)).status,200);assert.ok(single.calls[0].url.endsWith('/sprints/'+id));
});
