import assert from 'node:assert/strict';
import {test} from 'node:test';
import {taskQuery,parseTaskPage} from '../src/lib/task-pagination.ts';
import {proxyTasks} from '../src/lib/task-proxy.ts';
import {proxySprints} from '../src/lib/sprint-proxy.ts';
import {taskPage} from './fixtures/task-pages.mjs';
const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const item={id,organizationId:org,projectId:project,title:'Task',description:null,status:'TODO',priority:'MEDIUM',dueDate:null,assigneeId:null,createdBy:id,createdAt:'2026-11-12T00:00:00.123456Z',updatedAt:'2026-11-12T00:00:00Z',sprintId:null,storyPoints:null};
const scope={organizationId:org,projectId:project},query=taskQuery(new URLSearchParams());
const request=q=>new Request('http://localhost/api/tasks'+(q?'?'+q:''));
function deps(raw){const calls=[];return{calls,verifiedSession:async()=>({user:{id},accessToken:'fixture-token'}),fetch:async(url,options)=>{calls.push({url,options});return Response.json(raw)},apiUrl:'http://backend',siteUrl:'http://localhost',development:false};}
test('task pagination rejects malformed limits, cursors, filters and duplicate parameters',()=>{
 assert.equal(query.limit,20);
 for(const n of [1,20,50])assert.equal(taskQuery(new URLSearchParams('limit='+n)).limit,n);
 for(const raw of ['limit=0','limit=51','limit=01','limit=1.2','limit=-1','limit=1&limit=2','cursor=','cursor=A','cursor='+'a'.repeat(1025),'sprint=bad','status=bad','sort=title'])assert.equal(taskQuery(new URLSearchParams(raw)),null,raw);
 assert.equal(taskQuery(new URLSearchParams('sprint=all'),true),null);
});
test('task page validates tenant, filters, counts, page bounds and strips private fields',()=>{
 const raw=taskPage([item],org,project,{counts:{BACKLOG:0,TODO:45,IN_PROGRESS:0,IN_REVIEW:0,DONE:0},nextCursor:'bmV4dA'});
 assert.deepEqual(parseTaskPage({...raw,secret:'private',items:[{...item,token:'private'}]},org,project,query),raw);
 for(const patch of [{organizationId:project},{projectId:org},{sprint:'backlog'},{status:'DONE'},{items:[item,item]},{counts:{...raw.counts,TODO:0}},{counts:{...raw.counts,DONE:-1}},{nextCursor:'!'},{items:[],nextCursor:'bmV4dA'}])assert.equal(parseTaskPage({...raw,...patch},org,project,query),null);
 assert.equal(parseTaskPage({...raw,items:Array(21).fill(item)},org,project,query),null);
 assert.equal(parseTaskPage([item],org,project,query),null);
 assert.equal(parseTaskPage(taskPage([{...item,sprintId:id}],org,project,{sprint:'backlog'}),org,project,{...query,sprint:'backlog'}),null);
 assert.equal(parseTaskPage(taskPage([],org,project,{sprint:'active',appliedSprintId:null}),org,project,{...query,sprint:'active'}).items.length,0);
});
test('task/backlog proxies forward only validated pagination parameters and bounded scoped responses',async()=>{
 const d=deps(taskPage([item],org,project,{sprint:'backlog'}));
 const r=await proxySprints(request('limit=20&status=TODO'),{...scope,action:'backlog'},d);
 // Status must also be acknowledged by the backend response.
 assert.equal(r.status,502);
 const good=deps(taskPage([item],org,project,{sprint:'backlog',status:'TODO'}));
 assert.equal((await proxyTasks(request('limit=20&status=TODO'),{...scope,backlog:true},good)).status,200);
 assert.equal(good.calls[0].url,`http://backend/api/v1/organizations/${org}/projects/${project}/backlog?limit=20&status=TODO`);
 assert.equal(good.calls[0].options.cache,'no-store');assert.equal(good.calls[0].options.redirect,'error');
 const next=deps(taskPage([item],org,project));assert.equal((await proxyTasks(request('limit=50&cursor=bmV4dA'),scope,next)).status,200);
 assert.ok(next.calls[0].url.endsWith('?limit=50&cursor=bmV4dA'));
 for(const q of ['limit=51','sprint=bad','cursor=','limit=1&limit=2']){const bad=deps({});assert.equal((await proxyTasks(request(q),scope,bad)).status,400);assert.equal(bad.calls.length,0)}
 const noAuth=deps({});noAuth.verifiedSession=async()=>null;assert.equal((await proxyTasks(request(),scope,noAuth)).status,401);assert.equal(noAuth.calls.length,0);
 const crossed=deps(taskPage([item],org,org));assert.equal((await proxyTasks(request(),scope,crossed)).status,502);
});
