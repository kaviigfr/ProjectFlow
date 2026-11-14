import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import { taskPageFixture } from "./fixtures/task-pages.mjs";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,pause} from './helpers/browser.mjs';
test('project backlog, estimates, sprint creation/start, explicit completion and snapshot share the Kanban', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {TaskBoard} from '@/components/task-board';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',user='44444444-4444-4444-8444-444444444444',at='2026-11-11T00:00:00Z';
 const p={id:project,organizationId:org,name:'Project',description:null,status:'ACTIVE',createdBy:user,createdAt:at,updatedAt:at};
 const item={id:'55555555-5555-4555-8555-555555555555',organizationId:org,projectId:project,title:'Backlog task',description:null,status:'TODO',priority:'HIGH',dueDate:null,assigneeId:user,createdBy:user,createdAt:at,updatedAt:at,sprintId:null,storyPoints:null};
 const empty={totalTasks:0,completedTasks:0,remainingTasks:0,totalStoryPoints:0,completedStoryPoints:0,remainingStoryPoints:0,completionPercentage:0};
 window.tasks=[item];window.sprints=[];window.writes=[];window.fail=0;let tick=0;
 window.fetch=async(url,options={})=>{
 const method=options.method||'GET';
 const metrics=s=>s.status==='COMPLETED'?s.progress:{...empty,totalTasks:window.tasks.filter(t=>t.sprintId===s.id).length,completedTasks:window.tasks.filter(t=>t.sprintId===s.id&&t.status==='DONE').length,remainingTasks:window.tasks.filter(t=>t.sprintId===s.id&&t.status!=='DONE').length,completionPercentage:window.tasks.filter(t=>t.sprintId===s.id).length?window.tasks.filter(t=>t.sprintId===s.id&&t.status==='DONE').length*100/window.tasks.filter(t=>t.sprintId===s.id).length:0,totalStoryPoints:window.tasks.filter(t=>t.sprintId===s.id).reduce((a,t)=>a+(t.storyPoints||0),0),completedStoryPoints:window.tasks.filter(t=>t.sprintId===s.id&&t.status==='DONE').reduce((a,t)=>a+(t.storyPoints||0),0),remainingStoryPoints:window.tasks.filter(t=>t.sprintId===s.id&&t.status!=='DONE').reduce((a,t)=>a+(t.storyPoints||0),0)};
 if(method==='GET'){
  if(url.endsWith('/members'))return Response.json([{id:user,fullName:'Member',role:'OWNER'}]);
  if(url.endsWith('/tasks'))return Response.json(window.tasks);
  if(url.endsWith('/sprints'))return Response.json(window.sprints.map(s=>({...s,progress:metrics(s)})));
  if(url.endsWith('/history'))return Response.json([]);
  if(url.includes('/sprints/')){const s=window.sprints.find(s=>url.endsWith('/'+s.id));return Response.json({...s,progress:metrics(s)})}
  if(url.endsWith('/'+item.id))return Response.json(window.tasks[0]);
  return Response.json({items:[],nextCursor:null});
 }
 const body=options.body?JSON.parse(options.body):null;window.writes.push({url,method,body});if(window.fail)return Response.json({code:'ACTIVE_SPRINT_EXISTS'},{status:window.fail});
 if(method==='PATCH'&&url.endsWith('/'+item.id)){window.tasks[0]={...window.tasks[0],...body};return Response.json(window.tasks[0])}
 if(url.endsWith('/planning')){window.tasks[0]={...window.tasks[0],...body,updatedAt:'2026-11-11T00:00:'+String(++tick).padStart(2,'0')+'Z'};return Response.json(window.tasks[0])}
 if(url.endsWith('/sprints')){const s={id:'33333333-3333-4333-8333-333333333333',organizationId:org,projectId:project,...body,status:'PLANNED',createdBy:user,createdAt:at,updatedAt:at,startedAt:null,completedAt:null,progress:empty};window.sprints.push(s);return Response.json(s,{status:201})}
 const s=window.sprints.find(s=>url.includes('/'+s.id));if(url.endsWith('/start')){s.status='ACTIVE';s.startedAt=at;return Response.json({...s,progress:metrics(s)})}
 if(url.endsWith('/complete')){s.progress=metrics(s);s.status='COMPLETED';s.completedAt=at;window.tasks=window.tasks.map(t=>({...t,sprintId:null}));return Response.json(s)}
 return Response.json(s);
 };
 ${taskPageFixture}
 ${collectionPageFixture}
 // A controlled response proves that selecting All tasks starts a real asynchronous
 // reload. It must show loading first and exactly one card only after this response.
 const scopedFetch=window.fetch;window.holdAllTasks=false;window.releaseAllTasks=null;
 window.fetch=(url,options={})=>{
  const u=new URL(url,location.origin);
  if(window.holdAllTasks&&(options.method||'GET')==='GET'&&u.pathname.endsWith('/tasks')&&!u.searchParams.has('sprint'))
   return new Promise(resolve=>{window.releaseAllTasks=()=>{window.holdAllTasks=false;resolve(scopedFetch(url,options));};});
  return scopedFetch(url,options);
 };
 const root=createRoot(document.getElementById('root'));window.showBoard=(role='OWNER')=>root.render(<div className="dashboard"><main style={{width:'100%',padding:20}}><TaskBoard key={role} organization={{id:org,name:'Workspace',slug:'workspace',membershipRole:role}} project={p} currentUserId={user} onBack={()=>{}} onProjectDetails={()=>{}}/></main></div>);window.showBoard();
 `);
 const click=async text=>{await until(()=>evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`),'button not ready: '+text);return evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`)};
 const select=async(selector,value)=>{await until(()=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});return !!el&&!el.disabled&&[...el.options].some(o=>o.value===${JSON.stringify(value)});})()`),'select not ready: '+selector);return evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`)};
 const field=async(label,value)=>evaluate(`(()=>{const l=[...document.querySelectorAll('dialog label')].find(l=>l.textContent.startsWith(${JSON.stringify(label)})),el=document.getElementById(l.htmlFor);Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await until(()=>evaluate('!!document.querySelector(".sprint-filter select")'),'planning missing');assert.equal(await evaluate('window.writes.length'),0);assert.equal(await evaluate('document.querySelectorAll(".kanban-column").length'),5);
 await select('[aria-label="Board view"]','backlog');await until(()=>evaluate('!!document.querySelector(".planning-fields")'),'backlog planning missing');assert.ok(await evaluate('document.body.textContent.includes("Unestimated")'));
 await select('.planning-fields > div:nth-child(2) select','5');await click('Save plan');await until(()=>evaluate('window.tasks[0].storyPoints===5'),'estimate not saved');
 await click('New sprint');await until(()=>evaluate('!!document.querySelector("dialog")'),'create modal missing');await field('Sprint name','Sprint one');await field('Start date','2027-01-01');await field('End date','2027-01-14');await click('Save sprint');
 await until(()=>evaluate('!document.querySelector("dialog")&&document.body.textContent.includes("Sprint one")'),'sprint not created');
 await select('[aria-label="Board view"]','backlog');await until(()=>evaluate('!!document.querySelector(".planning-fields")'),'backlog missing');await select('.planning-fields > div:first-child select','33333333-3333-4333-8333-333333333333');await click('Save plan');await until(()=>evaluate('window.tasks[0].sprintId!==null'),'assignment not saved');
 await select('[aria-label="Board view"]','33333333-3333-4333-8333-333333333333');await until(()=>evaluate('document.body.textContent.includes("0 / 1 tasks completed")'),'progress missing');assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),1);
 await select('[aria-label="Move Backlog task"]','DONE');await until(()=>evaluate('document.body.textContent.includes("1 / 1 tasks completed")'),'status move did not refresh progress');
 await select('[aria-label="Move Backlog task"]','TODO');await until(()=>evaluate('document.body.textContent.includes("0 / 1 tasks completed")'),'reopened task progress stale');
 await click('Start sprint');await until(()=>evaluate('!!document.querySelector("dialog")'),'start dialog missing');await click('Confirm start');await until(()=>evaluate('!document.querySelector("dialog")&&window.sprints[0].status==="ACTIVE"'),'start not saved');
 await click('Complete sprint');await until(()=>evaluate('!!document.querySelector("dialog")'),'complete dialog missing');assert.equal(await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Confirm completion").disabled'),true);
 await evaluate(`(()=>{const label=[...document.querySelectorAll('dialog label')].find(l=>l.textContent.includes('unfinished tasks'));const el=document.getElementById(label.htmlFor);el.value='BACKLOG';el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await click('Confirm completion');await until(()=>evaluate('!document.querySelector("dialog")&&window.sprints[0].status==="COMPLETED"'),'completion missing');
 assert.deepEqual(await evaluate('window.writes.at(-1).body'),{unfinishedAction:'BACKLOG'});await until(()=>evaluate('document.body.textContent.includes("Historical snapshot")'),'historical snapshot missing');assert.ok(await evaluate('document.body.textContent.includes("0 / 1 tasks completed")'));assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),0);
 for(const mode of ['light','dark']){await evaluate(`document.documentElement.dataset.theme='${mode}'`);assert.equal(await evaluate('getComputedStyle(document.querySelector(".sprint-planning")).colorScheme'),mode)}
 await select('[aria-label="Board view"]','active');await until(()=>evaluate('document.body.textContent.includes("No active sprint")'),'empty active sprint state missing');assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),0);
 await evaluate('window.holdAllTasks=true');
 await select('[aria-label="Board view"]','all');
 await until(()=>evaluate('typeof window.releaseAllTasks==="function"'),'all-tasks request missing');
 assert.ok(await evaluate('!!document.querySelector(".project-list-skeleton")'),'all-tasks loading state missing');
 assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),0);
 await evaluate('window.releaseAllTasks()');
 await until(()=>evaluate('!document.querySelector(".project-list-skeleton")&&document.querySelectorAll(".task-card").length===1'),'all-tasks view did not reload its task');
 assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),1);await evaluate(`document.querySelector('[aria-label="View task Backlog task"]').click()`);await until(()=>evaluate('!!document.querySelector(".task-form")'),'existing task dialog failed');await evaluate(`document.querySelector('[aria-label="Close task dialog"]').click()`);
 await evaluate(`window.showBoard('MEMBER')`);await until(()=>evaluate('!!document.querySelector(".sprint-filter select")'),'member view missing');assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent==="New sprint")'),false);
 await command('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.querySelector(".sprint-planning").getBoundingClientRect().width<=375'));
});

test('completion requires valid planned destination and presents backend conflicts without fake success', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {SprintPlanning} from '@/components/sprint-planning';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',dest='55555555-5555-4555-8555-555555555555',at='2026-11-11T00:00:00Z';
 const base={organizationId:org,projectId:project,goal:'Goal',startDate:'2027-01-01',endDate:'2027-01-14',createdBy:null,createdAt:at,updatedAt:at,completedAt:null,progress:{totalTasks:2,completedTasks:1,remainingTasks:1,totalStoryPoints:8,completedStoryPoints:5,remainingStoryPoints:3,completionPercentage:50}};
 const s={...base,id,name:'Active sprint',status:'ACTIVE',startedAt:at},planned={...base,id:dest,name:'Next sprint',status:'PLANNED',startedAt:null};window.writes=[];window.changed=0;
 window.fetch=async(url,options={})=>{if(options.method){window.writes.push(JSON.parse(options.body));return Response.json({code:'DESTINATION_NOT_PLANNED'},{status:409})}return Response.json(url.endsWith('/sprints')?[s,planned]:s)};
 ${taskPageFixture}
 ${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<div className="dashboard"><SprintPlanning organizationId={org} projectId={project} tasks={[]} members={[]} manager={true} filter={id} onFilter={()=>{}} onActiveSprint={()=>{}} onOpenTask={()=>{}} onTaskChanged={()=>{}} onChanged={()=>window.changed++}/></div>);
 `);
 await until(()=>evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent==="Complete sprint")'),'active controls missing');await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Complete sprint').click()`);await until(()=>evaluate('!!document.querySelector("dialog")'),'confirmation missing');
 await evaluate(`document.querySelector('dialog select').value='SPRINT';document.querySelector('dialog select').dispatchEvent(new Event('change',{bubbles:true}))`);await until(()=>evaluate('document.querySelectorAll("dialog select").length===2'),'destination selector missing');assert.equal(await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Confirm completion").disabled'),true);
 await until(()=>evaluate(`!!document.querySelectorAll("dialog select")[1]?.querySelector('option[value="55555555-5555-4555-8555-555555555555"]')`),'planned destination did not load');
 assert.equal(await evaluate('document.querySelectorAll("dialog select")[1].options.length'),2);
 await evaluate(`const el=document.querySelectorAll('dialog select')[1];el.value='55555555-5555-4555-8555-555555555555';el.dispatchEvent(new Event('change',{bubbles:true}))`);
 await until(()=>evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent==="Confirm completion"&&!b.disabled)'),'completion did not enable after choosing a destination');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Confirm completion').click()`);
 await until(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("planned sprint")'),'destination conflict missing');assert.equal(await evaluate('window.changed'),0);assert.deepEqual(await evaluate('window.writes[0]'),{unfinishedAction:'SPRINT',destinationSprintId:'55555555-5555-4555-8555-555555555555'});assert.ok(await evaluate('!!document.querySelector("dialog")'));
});

test('planning loading, empty, expired-session and organization-reset states are isolated', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {SprintPlanning} from '@/components/sprint-planning';
 window.fail=0;window.delayed=true;window.finish=[];window.fetch=async()=>window.fail?Response.json({}, {status:window.fail}):window.delayed?new Promise(resolve=>window.finish.push(()=>resolve(Response.json([])))):Response.json([]);
 ${taskPageFixture}
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));window.show=(org='11111111-1111-4111-8111-111111111111')=>root.render(<div className="dashboard"><SprintPlanning key={org} organizationId={org} projectId="22222222-2222-4222-8222-222222222222" tasks={[]} members={[]} manager={false} filter="backlog" onFilter={()=>{}} onActiveSprint={()=>{}} onOpenTask={()=>{}} onTaskChanged={()=>{}} onChanged={()=>{}}/></div>);window.show();
 `);
 await until(()=>evaluate('window.finish?.length>0'),'loading request missing');assert.ok(await evaluate('document.body.textContent.includes("Loading sprint planning")'));
 await evaluate('window.delayed=false;window.finish.forEach(resolve=>resolve())');await until(()=>evaluate('document.body.textContent.includes("No sprints yet")'),'empty state missing');
 await evaluate(`window.fail=401;window.show('99999999-9999-4999-8999-999999999999')`);await until(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("Sign in again")'),'expired session missing');assert.equal(await evaluate('!!document.querySelector(".sprint-filter")'),false);await pause(30);
});
