import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proxyMyTasks,myTasksQuery,parseMyTasks} from '../src/lib/my-tasks.ts';
const org='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',project='33333333-3333-4333-8333-333333333333',id='44444444-4444-4444-8444-444444444444';
const task={id,organizationId:org,projectId:project,title:'Assigned work',description:null,status:'TODO',priority:'HIGH',dueDate:null,assigneeId:user,createdBy:user,createdAt:'2026-11-21T08:00:00Z',updatedAt:'2026-11-21T08:00:00Z',sprintId:null,storyPoints:null};
const item={task,projectName:'Project',assigneeName:'You',sprintName:null},page={items:[item],nextCursor:null,totalCount:1};
const req=(query='')=>new Request('https://site.test/api/tasks'+query);
function deps(raw=page){const calls=[];return {calls,verifiedSession:async()=>({user:{id:user},accessToken:'synthetic-server-token'}),apiUrl:'https://api.test',fetch:async(url,options)=>{calls.push({url,options});return Response.json(raw);}};}
test('My Tasks proxy verifies identity, keeps token server-side and projects only scoped data',async()=>{
 const d=deps({...page,secret:'hidden',items:[{...item,secret:'hidden',task:{...task,secret:'hidden'}}]});const r=await proxyMyTasks(req(),org,d);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{...page,items:[{...item,id}]});assert.equal(r.headers.get('cache-control'),'private, no-store');
 assert.equal(d.calls[0].options.headers.Authorization,'Bearer synthetic-server-token');assert.equal(d.calls[0].options.redirect,'error');assert.equal(d.calls[0].options.cache,'no-store');assert.ok(d.calls[0].options.signal instanceof AbortSignal);
});
test('invalid scopes, methods and query injection cannot reach backend',async()=>{
 for(const q of ['?userId='+id,'?status=NOPE','?priority=NOPE','?projectId=bad','?sprint=bad','?sort=DROP','?limit=51','?status=TODO&status=DONE','?q=%00']){const d=deps();assert.equal((await proxyMyTasks(req(q),org,d)).status,400);assert.equal(d.calls.length,0);}
 const d=deps();assert.equal((await proxyMyTasks(req(),'bad',d)).status,400);assert.equal((await proxyMyTasks(new Request('https://site.test',{method:'POST'}),org,d)).status,405);
 d.verifiedSession=async()=>null;assert.equal((await proxyMyTasks(req(),org,d)).status,401);assert.equal(d.calls.length,0);
});
test('other users, tenants, duplicate tasks and mismatched filters fail closed',()=>{
 for(const raw of [{...page,items:[{...item,task:{...task,assigneeId:id}}]},{...page,items:[{...item,task:{...task,organizationId:id}}]},{...page,items:[item,item],totalCount:2}])assert.equal(parseMyTasks(raw,org,user),null);
 for(const q of ['status=DONE','priority=LOW','projectId='+id,'sprint='+id])assert.equal(parseMyTasks(page,org,user,new URLSearchParams(q)),null);
 assert.ok(parseMyTasks(page,org,user,new URLSearchParams('sprint=none')));assert.equal(myTasksQuery(new URLSearchParams('sort=NAME_ASC')).get('sort'),'NAME_ASC');
});
test('upstream failures and exceptions never disclose provider content or credentials',async()=>{
 for(const status of [400,401,403,404,429,500,302]){const d=deps();d.fetch=async()=>Response.json({error:'synthetic-sensitive-marker'},{status});const r=await proxyMyTasks(req(),org,d);assert.equal(r.status,[400,401,403,404,429].includes(status)?status:502);assert.ok(!(await r.text()).includes('synthetic-sensitive-marker'));}
 const d=deps();d.fetch=async()=>{throw Error('synthetic-sensitive-marker')};assert.equal((await proxyMyTasks(req(),org,d)).status,502);
});
