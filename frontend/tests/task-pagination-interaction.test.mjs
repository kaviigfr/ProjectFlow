import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import { sprintPageFixture as taskPageFixture } from './fixtures/task-pages.mjs';
import {browserFixture,chromeAvailable,until,pause} from './helpers/browser.mjs';
test('paged Kanban has authoritative counts, explicit continuation, off-page details and stale-scope protection',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {TaskBoard} from '@/components/task-board';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',user='44444444-4444-4444-8444-444444444444',sprintId='55555555-5555-4555-8555-555555555555',at='2026-11-12T00:00:00Z';
 window.items=Array.from({length:45},(_,i)=>({id:'99999999-9999-4999-8999-'+String(i+1).padStart(12,'0'),organizationId:org,projectId:project,title:'Task '+(i+1),description:null,status:i<25?'TODO':'DONE',priority:'MEDIUM',dueDate:null,assigneeId:user,createdBy:user,createdAt:at,updatedAt:at,sprintId:i>=40?sprintId:null,storyPoints:null}));
 const sprint={id:sprintId,organizationId:org,projectId:project,name:'Current sprint',goal:null,startDate:'2026-11-01',endDate:'2026-11-14',status:'ACTIVE',createdBy:user,createdAt:at,updatedAt:at,startedAt:at,completedAt:null,progress:{totalTasks:5,completedTasks:5,remainingTasks:0,totalStoryPoints:0,completedStoryPoints:0,remainingStoryPoints:0,completionPercentage:100}};
 window.requests=[];window.pending=[];window.delay=false;window.failure=0;window.crossed=false;
 window.fetch=async(url,options={})=>{
 const u=new URL(url,location.origin),path=u.pathname,method=options.method||'GET';window.requests.push({url,method});
 if(method==='PATCH'&&path.includes('/tasks/')){const task=window.items.find(t=>path.endsWith('/'+t.id));Object.assign(task,JSON.parse(options.body));return Response.json(task)}
 if(path.endsWith('/members'))return Response.json([{id:user,fullName:'Member',role:'MEMBER'}]);
 if(path.endsWith('/sprints'))return Response.json([sprint]);
 if(path.endsWith('/sprints/'+sprintId))return Response.json(sprint);
 if(path.endsWith('/tasks')||path.endsWith('/backlog')){
 const view=path.endsWith('/backlog')?'backlog':u.searchParams.get('sprint')||'all',filtered=window.items.filter(t=>view==='all'||(view==='backlog'?t.sprintId===null:t.sprintId===sprintId));
 const counts={BACKLOG:0,TODO:0,IN_PROGRESS:0,IN_REVIEW:0,DONE:0};filtered.forEach(t=>counts[t.status]++);
 const start=u.searchParams.has('cursor')?Number(atob(u.searchParams.get('cursor'))):0,items=filtered.slice(start,start+20);
 const data={organizationId:window.crossed?project:org,projectId:project,sprint:view,appliedSprintId:view==='active'||view===sprintId?sprintId:null,status:null,items,nextCursor:start+20<filtered.length?btoa(String(start+20)).replace(/=/g,''):null,counts};
 if(window.failure)return Response.json({}, {status:window.failure});
 if(window.delay)return new Promise(resolve=>window.pending.push(()=>resolve(Response.json(data))));
 return Response.json(data);
 }
 if(path.includes('/tasks/')&&!path.endsWith('/comments')&&!path.endsWith('/activity'))return Response.json(window.items.find(t=>path.endsWith('/'+t.id)));
 return Response.json({items:[],nextCursor:null});
 };
 ${taskPageFixture}
 ${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<div className="dashboard"><main style={{width:'100%',padding:20}}><TaskBoard organization={{id:org,name:'Workspace',slug:'workspace',membershipRole:'OWNER'}} project={{id:project,organizationId:org,name:'Project',description:null,status:'ACTIVE',createdBy:user,createdAt:at,updatedAt:at}} currentUserId={user} onBack={()=>{}} onProjectDetails={()=>{}} initialTaskId={window.items[44].id}/></main></div>);
 `);
 const click=async label=>{await until(()=>evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`),'button missing '+label);await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click()`)};
 const select=async value=>evaluate(`(()=>{const el=document.querySelector('.sprint-filter select');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await until(()=>evaluate('document.querySelectorAll(".task-card").length===20&&document.querySelector("dialog input")?.value==="Task 45"'),'first page or off-page detail missing');
 assert.equal(await evaluate('document.querySelector(".column-todo .column-count").textContent'),'25');
 assert.equal(await evaluate('document.querySelector(".column-done .column-count").textContent'),'20');
 assert.equal(await evaluate('document.querySelectorAll(".column-done .task-card").length'),0);
 await evaluate('document.querySelector("dialog button[aria-label]").click()');
 await pause(150);assert.equal(await evaluate('window.requests.filter(r=>r.url.includes("cursor=")).length'),0);
 await click('Load more tasks');await until(()=>evaluate('document.querySelectorAll(".task-card").length===40'),'next page missing');
 assert.equal(await evaluate('new Set([...document.querySelectorAll(".task-card .task-title-button")].map(b=>b.textContent)).size'),40);
 await evaluate('window.delay=true');await click('Load more tasks');await until(()=>evaluate('window.pending.length===1'),'deferred page missing');
 await evaluate('window.delay=false');await select('backlog');await until(()=>evaluate('document.body.textContent.includes("40 total in this view")&&document.querySelectorAll(".task-card").length===20'),'backlog first page missing');
 await evaluate('window.pending.forEach(resolve=>resolve())');await pause(100);assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),20);
 await click('Load more tasks');await until(()=>evaluate('document.querySelectorAll(".task-card").length===40'),'backlog continuation missing');
 assert.ok(await evaluate('document.querySelector(".planning-task-list").parentElement.textContent.includes("40 loaded")'));
 await evaluate(`[...document.querySelectorAll('.task-card button')].find(b=>b.textContent==='Task 30').click()`);
 await until(()=>evaluate('document.querySelector("dialog input")?.value==="Task 30"'),'loaded task selection missing');
 await evaluate('document.querySelector("dialog button[aria-label]").click()');
 await evaluate('(()=>{const el=[...document.querySelectorAll("select")].find(el=>el.getAttribute("aria-label")==="Move Task 30");el.value="IN_PROGRESS";el.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await until(()=>evaluate('document.querySelector(".column-in_progress .column-count")?.textContent==="1"'),'authoritative counts did not refresh');
 assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),40);
 await select('active');await until(()=>evaluate('document.querySelectorAll(".task-card").length===5&&document.body.textContent.includes("5 total in this view")'),'active filter missing');
 assert.equal(await evaluate('[...document.querySelectorAll("button")].filter(b=>b.textContent==="Load more tasks").length'),0);
 await select('all');await until(()=>evaluate('document.querySelectorAll(".task-card").length===20'),'all first page missing');
 await evaluate('window.failure=401');await click('Load more tasks');await until(()=>evaluate('document.body.textContent.includes("Sign in again")'),'load-more auth error missing');assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),20);
 await evaluate('window.failure=0;window.crossed=true');await click('Load more tasks');await until(()=>evaluate('document.querySelector(".projects-access-note [role=alert]")?.textContent.includes("could")||document.querySelector(".projects-access-note [role=alert]")?.textContent.includes("unavailable")'),'cross-scope error missing');assert.equal(await evaluate('document.querySelectorAll(".task-card").length'),20);
 await evaluate('window.crossed=false;window.failure=500');
 await evaluate('(()=>{const el=[...document.querySelectorAll("select")].find(el=>el.getAttribute("aria-label")==="Move Task 1");el.value="DONE";el.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await until(()=>evaluate('document.body.textContent.includes("counts could not refresh")'),'count failure not labeled');
 assert.equal(await evaluate('document.querySelector(".column-done .column-count").textContent'),'—');
 assert.ok(await evaluate('[...document.querySelectorAll(".column-done .task-title-button")].some(b=>b.textContent==="Task 1")'));

});
