import { collectionPage } from "./fixtures/collection-pages.mjs";
import { taskPage, sprintPage } from "./fixtures/task-pages.mjs";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSprint,parseProgress,parseHistory,validateSprintInput} from '../src/lib/sprints.ts';
import {proxySprints} from '../src/lib/sprint-proxy.ts';
import {parseTask} from '../src/lib/tasks.ts';
const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',user='44444444-4444-4444-8444-444444444444',taskId='55555555-5555-4555-8555-555555555555',at='2026-11-11T00:00:00Z';
const progress={totalTasks:2,completedTasks:1,remainingTasks:1,totalStoryPoints:8,completedStoryPoints:5,remainingStoryPoints:3,completionPercentage:50};
const sprint={id,organizationId:org,projectId:project,name:'Sprint one',goal:null,startDate:'2027-01-01',endDate:'2027-01-14',status:'PLANNED',createdBy:user,createdAt:at,updatedAt:at,startedAt:null,completedAt:null,progress};
const task={id:taskId,organizationId:org,projectId:project,title:'Task',description:null,status:'TODO',priority:'MEDIUM',dueDate:null,assigneeId:null,createdBy:user,createdAt:at,updatedAt:at,sprintId:null,storyPoints:null};
const req=(method='GET',body,headers={})=>new Request('http://localhost:3000/api/sprints',{method,headers:{origin:'http://localhost:3000','content-type':'application/json',...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
const scope={organizationId:org,projectId:project,action:'sprints'};
function deps(data,status=200,extra={}){const calls=[];return {calls,verifiedSession:async()=>({user:{id:user},accessToken:'server-token'}),fetch:async(url,options)=>{calls.push({url,options});return Response.json(data,{status})},apiUrl:'http://backend',siteUrl:'http://localhost:3000',...extra};}
test('sprint validation enforces fields, dates, finite estimates and explicit completion destinations',()=>{
 assert.deepEqual(validateSprintInput({name:' Sprint ',startDate:'2027-01-01',endDate:'2027-01-14'},'create'),{name:'Sprint',startDate:'2027-01-01',endDate:'2027-01-14'});
 for(const body of [{name:' ',startDate:'2027-01-01',endDate:'2027-01-14'},{name:'Sprint',startDate:'2027-02-30',endDate:'2027-03-01'},{name:'Sprint',startDate:'2027-02-01',endDate:'2027-01-01'},{name:'Sprint',startDate:'2027-01-01',endDate:'2027-01-14',role:'OWNER'}])assert.equal(validateSprintInput(body,'create'),null);
 for(const points of [0,4,-1,22,2.5,'5'])assert.equal(validateSprintInput({storyPoints:points},'planning'),null);
 assert.deepEqual(validateSprintInput({sprintId:null,storyPoints:null},'planning'),{sprintId:null,storyPoints:null});assert.equal(validateSprintInput({sprintId:id,actorId:user},'planning'),null);
 assert.equal(validateSprintInput({unfinishedAction:'SPRINT'},'complete'),null);assert.equal(validateSprintInput({unfinishedAction:'BACKLOG',destinationSprintId:id},'complete'),null);assert.deepEqual(validateSprintInput({},'complete'),{});
});
test('progress and scoped sprint/history responses are validated and stripped',()=>{
 assert.deepEqual(parseProgress(progress),progress);assert.equal(parseProgress({...progress,totalTasks:0}),null);assert.equal(parseProgress({...progress,completionPercentage:NaN}),null);assert.equal(parseProgress({...progress,completionPercentage:100}),null);
 assert.deepEqual(parseSprint({...sprint,token:'private'},org,project),sprint);assert.equal(parseSprint(sprint,project,org),null);assert.equal(parseSprint({...sprint,status:'ACTIVE'},org,project),null);
 const h={id,sprintId:id,actorId:user,action:'COMPLETED',unfinishedAction:'BACKLOG',destinationSprintId:null,movedTasks:1,createdAt:at};assert.deepEqual(parseHistory([{...h,email:'private'}],id),[h]);assert.equal(parseHistory([{...h,sprintId:project}],id),null);
 assert.deepEqual(parseTask(task,org,project),task);assert.equal(parseTask({...task,storyPoints:4},org,project),null);assert.equal(parseTask({...task,sprintId:'bad'},org,project),null);
});
test('sprint list and create forward verified JWT and scoped allowlisted fields without cache or redirects',async()=>{
 const d=deps(sprintPage([sprint],org,project));const r=await proxySprints(req(),scope,d);assert.deepEqual(await r.json(),sprintPage([sprint],org,project));assert.equal(d.calls[0].url,`http://backend/api/v1/organizations/${org}/projects/${project}/sprints`);assert.equal(d.calls[0].options.headers.Authorization,'Bearer server-token');assert.equal(d.calls[0].options.cache,'no-store');assert.equal(d.calls[0].options.redirect,'error');
 const input={name:'Sprint',goal:null,startDate:'2027-01-01',endDate:'2027-01-14'},c=deps(sprint,201);assert.equal((await proxySprints(req('POST',input),scope,c)).status,201);assert.deepEqual(JSON.parse(c.calls[0].options.body),input);
});
test('start, completion, partial planning, progress, history and backlog use correct paths',async()=>{
 for(const action of ['start','complete']){const d=deps(sprint);const r=await proxySprints(req('POST',action==='complete'?{unfinishedAction:'BACKLOG'}:undefined),{...scope,sprintId:id,action},d);assert.equal(r.status,200);assert.ok(d.calls[0].url.endsWith(`/sprints/${id}/${action}`));if(action==='start')assert.equal(d.calls[0].options.body,undefined)}
 const d=deps({...task,sprintId:id,storyPoints:5});assert.equal((await proxySprints(req('PATCH',{storyPoints:5}),{...scope,action:'planning',taskId},d)).status,200);assert.deepEqual(JSON.parse(d.calls[0].options.body),{storyPoints:5});
 assert.deepEqual(await(await proxySprints(req(),{...scope,action:'progress',sprintId:id},deps(progress))).json(),progress);
 assert.deepEqual(await(await proxySprints(req(),{...scope,action:'history',sprintId:id},deps(collectionPage([])))).json(),collectionPage([]));
 assert.deepEqual(await(await proxySprints(req(),{...scope,action:'backlog'},deps(taskPage([task],org,project,{sprint:'backlog'})))).json(),taskPage([task],org,project,{sprint:'backlog'}));assert.equal((await proxySprints(req(),{...scope,action:'backlog'},deps([{...task,sprintId:id}]))).status,502);
});
test('CSRF, missing auth, privileged fields and bad scope never reach upstream',async()=>{
 const cases=[[req('POST',{}, {origin:'https://evil.example'}),scope,{}],[req(),scope,{verifiedSession:async()=>null}],[req(),{...scope,projectId:'../admin'},{}],[req(),{...scope,action:'history'},{}],[req('PATCH',{storyPoints:5}),{...scope,action:'planning'},{}],[req('PATCH',{storyPoints:5,role:'OWNER'}),{...scope,action:'planning',taskId},{}],[req('POST',{name:'Sprint',startDate:'2027-01-01',endDate:'2027-01-14',createdBy:user}),scope,{}]];
 for(const [request,s,extra] of cases){const d=deps({},200,extra);assert.ok((await proxySprints(request,s,d)).status>=400);assert.equal(d.calls.length,0)}
});
test('cross-tenant responses and creator mismatches fail closed',async()=>{
 assert.equal((await proxySprints(req(),scope,deps([{...sprint,organizationId:project}]))).status,502);
 assert.equal((await proxySprints(req(),{...scope,sprintId:id},deps({...sprint,id:project}))).status,502);
 assert.equal((await proxySprints(req('POST',{name:'Sprint',startDate:'2027-01-01',endDate:'2027-01-14'}),scope,deps({...sprint,createdBy:id},201))).status,502);
});
test('safe lifecycle conflicts are actionable and writes never retry automatically',async()=>{
 for(const code of ['ACTIVE_SPRINT_EXISTS','UNFINISHED_CHOICE_REQUIRED','DESTINATION_NOT_PLANNED','SPRINT_COMPLETED']){const d=deps({code,message:'private payload'},409);const r=await proxySprints(req('POST',{}),{...scope,sprintId:id,action:'complete'},d);assert.equal(r.status,409);assert.equal((await r.clone().json()).code,code);assert.ok(!(await r.text()).includes('private payload'));assert.equal(d.calls.length,1)}
 const d=deps({},200,{fetch:async()=>{throw Error('secret')}});assert.equal((await proxySprints(req(),scope,d)).status,502);
});
