import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,pause} from './helpers/browser.mjs';
const setup=`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',user='44444444-4444-4444-8444-444444444444',at='2026-11-12T00:00:00Z';
const sid=n=>'55555555-5555-4555-8555-'+String(n).padStart(12,'0');
const zero={totalTasks:0,completedTasks:0,remainingTasks:0,totalStoryPoints:0,completedStoryPoints:0,remainingStoryPoints:0,completionPercentage:0};
window.sprints=Array.from({length:65},(_,i)=>({id:sid(i+1),organizationId:org,projectId:project,name:'Sprint '+(i+1),goal:null,startDate:'2026-11-01',endDate:'2026-11-14',status:i===60?'ACTIVE':i>60?'COMPLETED':'PLANNED',createdBy:user,createdAt:at,updatedAt:at,startedAt:i>=60?at:null,completedAt:i>60?at:null,progress:i===60?{totalTasks:51,completedTasks:1,remainingTasks:50,totalStoryPoints:153,completedStoryPoints:3,remainingStoryPoints:150,completionPercentage:1.96}:zero}));
window.tasks=Array.from({length:51},(_,i)=>({id:'66666666-6666-4666-8666-'+String(i+1).padStart(12,'0'),organizationId:org,projectId:project,title:'Task '+(i+1),description:null,status:i===0?'DONE':'TODO',priority:'MEDIUM',dueDate:null,assigneeId:user,createdBy:user,createdAt:at,updatedAt:at,sprintId:sid(61),storyPoints:3}));
window.requests=[];window.writes=[];window.singleFailure=0;window.delayDetail=false;window.delayList=false;window.pendingDetails=[];window.pendingLists=[];window.historyDestination=null;
window.fetch=async(url,options={})=>{
 const u=new URL(url,location.origin),path=u.pathname,method=options.method||'GET';window.requests.push({url,method});
 const requestOrg=path.split('/')[3],requestProject=path.split('/')[5];
 if(method!=='GET'){
  const body=options.body?JSON.parse(options.body):{};window.writes.push({url,body});
  if(path.endsWith('/complete')){const source=window.sprints.find(s=>path.includes('/'+s.id+'/'));source.status='COMPLETED';source.completedAt=at;window.historyDestination=body.destinationSprintId||null;window.tasks=window.tasks.map(t=>t.sprintId===source.id&&t.status!=='DONE'?{...t,sprintId:body.destinationSprintId||null}:t);return Response.json(source)}
  return Response.json({}, {status:409});
 }
 if(path.endsWith('/members'))return Response.json([{id:user,fullName:'Member',role:'OWNER'}]);
 if(path.endsWith('/sprints')){
  const statuses=(u.searchParams.get('status')||'ACTIVE,COMPLETED,PLANNED').split(',').sort(),rows=requestOrg===org?window.sprints:[],matching=rows.filter(s=>statuses.includes(s.status));
  const start=u.searchParams.has('cursor')?Number(atob(u.searchParams.get('cursor'))):0,limit=Number(u.searchParams.get('limit')||20);
  const data=JSON.parse(JSON.stringify({organizationId:requestOrg,projectId:requestProject,statuses,items:matching.slice(start,start+limit),nextCursor:start+limit<matching.length?btoa(String(start+limit)).replace(/=/g,''):null,activeSprintId:rows.find(s=>s.status==='ACTIVE')?.id||null}));
  if(window.delayList)return new Promise(resolve=>window.pendingLists.push(()=>resolve(Response.json(data))));
  return Response.json(data);
 }
 if(path.endsWith('/history'))return Response.json(window.historyDestination?[{id:'77777777-7777-4777-8777-777777777777',sprintId:sid(61),actorId:user,action:'COMPLETED',unfinishedAction:'SPRINT',destinationSprintId:window.historyDestination,movedTasks:50,createdAt:at}]:[]);
 if(path.includes('/sprints/')){
  if(window.singleFailure)return Response.json({}, {status:window.singleFailure});
  const row=window.sprints.find(s=>path.endsWith('/'+s.id));if(!row)return Response.json({}, {status:404});
  const data=JSON.parse(JSON.stringify(row));if(window.delayDetail)return new Promise(resolve=>window.pendingDetails.push(()=>resolve(Response.json(data))));return Response.json(data);
 }
 if(path.endsWith('/tasks')||path.endsWith('/backlog')){
  const sprint=path.endsWith('/backlog')?'backlog':u.searchParams.get('sprint')||'all',active=window.sprints.find(s=>s.status==='ACTIVE')?.id||null,appliedSprintId=sprint==='active'?active:['all','backlog'].includes(sprint)?null:sprint;
  const rows=(requestOrg===org?window.tasks:[]).filter(t=>sprint==='all'||(sprint==='backlog'?t.sprintId===null:appliedSprintId!==null&&t.sprintId===appliedSprintId)),counts={BACKLOG:0,TODO:0,IN_PROGRESS:0,IN_REVIEW:0,DONE:0};rows.forEach(t=>counts[t.status]++);
  const start=u.searchParams.has('cursor')?Number(atob(u.searchParams.get('cursor'))):0;
  return Response.json({organizationId:requestOrg,projectId:requestProject,sprint,appliedSprintId,status:null,items:rows.slice(start,start+20),nextCursor:start+20<rows.length?btoa(String(start+20)).replace(/=/g,''):null,counts});
 }
 return Response.json({items:[],nextCursor:null});
};
`;
function actions(evaluate){return{
 click:async text=>{await until(()=>evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`),'button not ready: '+text);await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`)},
 select:async(selector,value)=>{await until(()=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});return !!el&&!el.disabled&&[...el.options].some(o=>o.value===${JSON.stringify(value)});})()`),'select not ready: '+selector);await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`)},
};}
test('off-page active/selected sprints and paged destinations retain selections and snapshot history',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,setup+`
 import {SprintPlanning} from '@/components/sprint-planning';
 function App(){const[filter,setFilter]=useState(sid(61)),[revision,setRevision]=useState(0);return <div className="dashboard"><main style={{width:'100%',padding:20}}><SprintPlanning organizationId={org} projectId={project} tasks={window.tasks.slice(1,2)} totalTasks={51} manager={true} members={[]} filter={filter} revision={revision} onFilter={setFilter} onOpenTask={()=>{}} onTaskChanged={()=>{}} onChanged={()=>setRevision(n=>n+1)} onActiveSprint={()=>{}}/></main></div>};${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<App/>);
 `);
 const {click,select}=actions(evaluate);
 await until(()=>evaluate('document.querySelector(".sprint-summary")?.textContent.includes("Sprint 61")'),'off-page selected sprint missing');
 assert.equal(await evaluate('document.querySelector(".sprint-filter select").value'),'55555555-5555-4555-8555-000000000061');
 assert.ok(await evaluate('document.body.textContent.includes("1 / 51 tasks completed")'));
 assert.equal(await evaluate('window.requests.filter(r=>r.url.includes("cursor=")).length'),0);
 await click('Load more sprints');await until(()=>evaluate('document.querySelectorAll(".sprint-filter option").length>=44'),'browse page missing');
 assert.equal(await evaluate('document.querySelector(".sprint-filter select").value'),'55555555-5555-4555-8555-000000000061');
 await select('.sprint-filter select','55555555-5555-4555-8555-000000000002');
 await until(()=>evaluate('document.querySelector(".sprint-summary")?.textContent.includes("Sprint 2")'),'planned selection missing');
 assert.equal(await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Start sprint").disabled'),true);
 await select('.sprint-filter select','active');await until(()=>evaluate('!!document.querySelector(".planning-fields")'),'active planning missing');
 await click('Load more planning destinations');await select('.planning-fields > div:first-child select','55555555-5555-4555-8555-000000000035');
 await click('Load more planning destinations');await until(()=>evaluate('document.querySelectorAll(".planning-fields > div:first-child option").length>=61'),'planning third page missing');
 assert.equal(await evaluate('document.querySelector(".planning-fields > div:first-child select").value'),'55555555-5555-4555-8555-000000000035');
 await click('Complete sprint');await until(()=>evaluate('!!document.querySelector("dialog")'),'completion modal missing');
 await select('dialog select','SPRINT');await click('Load more completion destinations');
 await select('dialog select[id$="-destination"]','55555555-5555-4555-8555-000000000035');
 await click('Load more completion destinations');await until(()=>evaluate('document.querySelectorAll("dialog select[id$=-destination] option").length===61'),'completion third page missing');
 assert.equal(await evaluate('document.querySelector("dialog select[id$=-destination]").value'),'55555555-5555-4555-8555-000000000035');
 assert.equal(await evaluate('[...document.querySelectorAll("dialog select[id$=-destination] option")].some(o=>o.value.endsWith("000000000061"))'),false);
 await click('Confirm completion');await until(()=>evaluate('!document.querySelector("dialog")&&document.body.textContent.includes("Historical snapshot")'),'completed snapshot missing');
 assert.ok(await evaluate('document.body.textContent.includes("1 / 51 tasks completed")'));
 assert.equal(await evaluate('window.writes.at(-1).body.destinationSprintId'),'55555555-5555-4555-8555-000000000035');
 await click('Sprint history');await until(()=>evaluate('document.querySelector("dialog")?.textContent.includes("Moved to Sprint 35")'),'off-page history name missing');
});
test('active identity changes reset task pages; lookup failures and late responses cannot replace the selected scope',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,setup+`
 import {TaskBoard} from '@/components/task-board';
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));window.show=(id=org)=>root.render(<div className="dashboard"><main style={{width:'100%',padding:20}}><TaskBoard organization={{id,name:'Workspace',slug:'workspace',membershipRole:'OWNER'}} project={{id:project,organizationId:id,name:'Project',description:null,status:'ACTIVE',createdBy:user,createdAt:at,updatedAt:at}} currentUserId={user} onBack={()=>{}} onProjectDetails={()=>{}}/></main></div>);window.show();
 `);
 const {click,select}=actions(evaluate);
 await select('.sprint-filter select','active');await until(()=>evaluate('document.querySelectorAll(".task-card").length===20&&document.querySelector(".sprint-summary")?.textContent.includes("Sprint 61")'),'initial active view missing');
 await click('Load more tasks');await until(()=>evaluate('document.querySelectorAll(".task-card").length===40'),'task continuation missing');
 await evaluate(`window.sprints[60].status='COMPLETED';window.sprints[60].completedAt='2026-11-12T00:00:00Z';window.sprints[59].status='ACTIVE';window.sprints[59].startedAt='2026-11-12T00:00:00Z';window.sprints[59].progress={totalTasks:3,completedTasks:1,remainingTasks:2,totalStoryPoints:9,completedStoryPoints:3,remainingStoryPoints:6,completionPercentage:33.33};window.tasks=window.tasks.map((t,i)=>({...t,sprintId:i<3?window.sprints[59].id:null}));`);
 await click('Load more sprints');await until(()=>evaluate('document.querySelectorAll(".task-card").length===3&&document.querySelector(".sprint-summary")?.textContent.includes("Sprint 60")'),'new active view not reconciled');
 assert.ok(await evaluate('document.body.textContent.includes("3 total in this view")'));
 assert.equal(await evaluate('window.requests.filter(r=>r.url.includes("/tasks")).at(-1).url.includes("cursor=")'),false);
 await evaluate('window.singleFailure=401');await select('.sprint-filter select','55555555-5555-4555-8555-000000000001');
 await until(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("Sign in again")'),'lookup failure missing');
 assert.equal(await evaluate('document.querySelector(".sprint-filter select").value'),'55555555-5555-4555-8555-000000000001');
 assert.equal(await evaluate('document.body.textContent.includes("No active sprint.")'),false);
 await evaluate('window.singleFailure=0;window.delayDetail=true');await select('.sprint-filter select','55555555-5555-4555-8555-000000000002');await until(()=>evaluate('window.pendingDetails.length>0'),'delayed lookup missing');
 await evaluate('window.delayDetail=false');await select('.sprint-filter select','55555555-5555-4555-8555-000000000003');await until(()=>evaluate('document.querySelector(".sprint-summary")?.textContent.includes("Sprint 3")'),'new selection missing');
 await evaluate('window.pendingDetails.forEach(resolve=>resolve())');await pause(100);assert.ok(await evaluate('document.querySelector(".sprint-summary").textContent.includes("Sprint 3")'));
 await evaluate('window.delayList=true');await click('Load more sprints');await until(()=>evaluate('window.pendingLists.length>0'),'delayed page missing');
 await evaluate(`window.delayList=false;window.show('88888888-8888-4888-8888-888888888888')`);await until(()=>evaluate('document.body.textContent.includes("No sprints yet")'),'new organization did not load');
 await evaluate('window.pendingLists.forEach(resolve=>resolve())');await pause(100);assert.equal(await evaluate('document.querySelectorAll(".sprint-summary").length'),0);assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),0);
});

test('completion discovered by selected-sprint lookup refreshes the active task scope once',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,setup+`
 import {SprintPlanning} from '@/components/sprint-planning';
 const realFetch=window.fetch;let completed=false;window.refreshes=0;
 window.fetch=async(url,options)=>{if(!completed&&url.endsWith('/sprints/'+sid(61))){completed=true;window.sprints[60].status='COMPLETED';window.sprints[60].completedAt=at;}return realFetch(url,options)};
 function App(){const[revision,setRevision]=useState(0),[applied,setApplied]=useState(sid(61));return <div className="dashboard"><SprintPlanning organizationId={org} projectId={project} tasks={[]} totalTasks={0} appliedSprintId={applied} manager={false} members={[]} filter="active" revision={revision} onFilter={()=>{}} onOpenTask={()=>{}} onTaskChanged={()=>{}} onChanged={()=>{}} onActiveSprint={()=>{}} onRefresh={()=>{window.refreshes++;setApplied(null);setRevision(n=>n+1)}}/></div>};${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<App/>);
 `);
 await until(()=>evaluate('window.refreshes===1&&document.body.textContent.includes("No active sprint.")'),'completed active scope did not refresh');
 await pause(100);assert.equal(await evaluate('window.refreshes'),1);assert.equal(await evaluate('document.querySelectorAll(".sprint-summary").length'),0);
});
