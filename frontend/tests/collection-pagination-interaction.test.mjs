import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,pause} from './helpers/browser.mjs';
test('member picker searches and pages explicitly, pins off-page selection, retries and ignores stale responses', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {MemberPicker} from '@/components/member-picker';
 const org='11111111-1111-4111-8111-111111111111';const uid=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
 window.people=Array.from({length:61},(_,n)=>({id:uid(n+1),fullName:'Person '+String(n+1).padStart(3,'0'),role:n===60?'OWNER':'MEMBER'}));window.reads=[];window.failMore=true;window.release=null;
 window.fetch=async(url)=>{const u=new URL(url,location.origin);window.reads.push(u.pathname+u.search);const id=u.pathname.split('/members/')[1];if(id)return Response.json(window.people.find(p=>p.id===id));const q=u.searchParams.get('q')||'';const cursor=u.searchParams.get('cursor');if(cursor&&window.failMore){window.failMore=false;return new Response(null,{status:503})};const matches=window.people.filter(p=>p.fullName.toLowerCase().includes(q));const start=cursor?Number(cursor):0;const data={items:matches.slice(start,start+20),nextCursor:start+20<matches.length?String(start+20):null,totalCount:matches.length,memberCount:61,ownerCount:1,q};if(q==='slow')return new Promise(resolve=>window.release=()=>resolve(Response.json(data)));return Response.json(data)};
 function App(){const[value,setValue]=useState(uid(61));return <div className="dashboard"><main style={{width:'100%',padding:20}}><MemberPicker organizationId={org} label="Assignee" value={value} onChange={setValue}/><span id="chosen">{value}</span></main></div>};createRoot(document.getElementById('root')).render(<App/>);
 `);
 const input=async value=>evaluate(`(()=>{const e=document.querySelector('input[type="search"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
 await until(()=>evaluate(`document.querySelector('select')?.textContent.includes('Person 061')`),'off-page selected member missing');
 assert.equal(await evaluate(`document.querySelector('select').options.length`),22);
 assert.equal(await evaluate(`window.reads.some(u=>u.includes('cursor='))`),false);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more members').click()`);
 await until(()=>evaluate(`!!document.querySelector('[role="alert"]')`),'pagination failure missing');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Try again').click()`);
 await until(()=>evaluate(`document.querySelector('select').options.length===42`),'retry lost loaded members');
 await input('slow');await until(()=>evaluate('typeof window.release==="function"'),'stale search not requested');
 await input('person 060');await until(()=>evaluate(`document.querySelector('select')?.textContent.includes('Person 060')`),'member search failed');
 await evaluate('window.release()');await pause(150);
 assert.equal(await evaluate(`document.querySelector('select').textContent.includes('Person 060')`),true);
 assert.equal(await evaluate(`document.querySelector('select').textContent.includes('Person 061')`),true);
 assert.equal(await evaluate(`document.querySelector('select').options.length`),3);
 await evaluate(`const e=document.querySelector('select');e.value=window.people[59].id;e.dispatchEvent(new Event('change',{bubbles:true}))`);
 assert.equal(await evaluate(`document.querySelector('#chosen').textContent`),'22222222-2222-4222-8222-000000000060');
});
test('projects load one bounded page, retry more explicitly and resolve off-page deep links independently', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {ProjectsPanel} from '@/components/projects-panel';
 const org='11111111-1111-4111-8111-111111111111',user='33333333-3333-4333-8333-333333333333',at='2026-11-12T00:00:00Z';const pid=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');window.reads=[];window.fail=true;
 const projects=Array.from({length:61},(_,n)=>({id:pid(n+1),organizationId:org,name:'Project '+(n+1),description:null,status:'ACTIVE',createdBy:user,createdAt:at,updatedAt:at}));
 window.fetch=async(url)=>{const u=new URL(url,location.origin),path=u.pathname;window.reads.push(path+u.search);if(path.endsWith('/members'))return Response.json({items:[],nextCursor:null,totalCount:0,memberCount:0,ownerCount:0,q:''});if(path.endsWith('/tasks'))return Response.json({organizationId:org,projectId:pid(61),sprint:'all',appliedSprintId:null,status:null,items:[],nextCursor:null,counts:{BACKLOG:0,TODO:0,IN_PROGRESS:0,IN_REVIEW:0,DONE:0}});if(path.endsWith('/sprints'))return Response.json({organizationId:org,projectId:pid(61),statuses:['ACTIVE','COMPLETED','PLANNED'],items:[],nextCursor:null,activeSprintId:null});const id=path.split('/projects/')[1];if(id)return Response.json(projects.find(p=>p.id===id));const start=Number(u.searchParams.get('cursor')||0);if(window.failList)return new Response(null,{status:503});if(start&&window.fail){window.fail=false;return new Response(null,{status:503})};return Response.json({items:projects.slice(start,start+20),nextCursor:start+20<projects.length?String(start+20):null,totalCount:61})};
 const root=createRoot(document.getElementById('root'));window.show=(linked=false)=>root.render(<div className="dashboard"><main style={{width:'100%',padding:20}}><ProjectsPanel key={String(linked)} organization={{id:org,name:'Workspace',slug:'workspace',membershipRole:'OWNER'}} initialProjectId={linked?pid(61):undefined}/></main></div>);window.show();
 `);
 await until(()=>evaluate(`document.querySelectorAll('.project-row').length===20`),'first page missing');
 assert.equal(await evaluate(`window.reads.some(u=>u.includes('cursor='))`),false);
 assert.equal(await evaluate(`document.querySelector('.project-list-heading').textContent.includes('61 projects')`),true);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more projects').click()`);await until(()=>evaluate(`!!document.querySelector('.collection-controls [role="alert"]')`),'error missing');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Try again').click()`);await until(()=>evaluate(`document.querySelectorAll('.project-row').length===40`),'more retry missing');
 await evaluate('window.failList=true;window.show(true)');await until(()=>evaluate(`document.querySelector('.task-board')?.textContent.includes('Project 61') || document.querySelector('.board-header')?.textContent.includes('Project 61') || document.body.textContent.includes('Project 61')`),'off-page project link unresolved');
 assert.equal(await evaluate(`window.reads.some(u=>u.endsWith('/projects/22222222-2222-4222-8222-000000000061'))`),true);
});
test('workload pages keep project-wide totals while loading each member’s complete aggregates', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {overview,sprints,org,project}=await import('./fixtures/analytics.mjs');
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {ProjectAnalytics} from '@/components/project-analytics';
 const org='${org}',project='${project}';window.reads=[];const metrics=${JSON.stringify({overview,sprints})};
 window.fetch=async(url)=>{const u=new URL(url,location.origin),kind=u.pathname.split('/').at(-1);window.reads.push(u.pathname+u.search);if(kind!=='workload')return Response.json(metrics[kind]);const start=Number(u.searchParams.get('cursor')||0);return Response.json({organizationId:org,projectId:project,unassignedTasks:51,unassignedOpenTasks:41,totalCount:61,items:Array.from({length:Math.min(20,61-start)},(_,n)=>({userId:'44444444-4444-4444-8444-'+String(start+n+1).padStart(12,'0'),fullName:'Member '+(start+n+1),totalTasks:61,completedTasks:10,activeTasks:51,estimatedActiveTasks:51,remainingStoryPoints:255})),nextCursor:start+20<61?String(start+20):null})};
 createRoot(document.getElementById('root')).render(<div className="dashboard"><ProjectAnalytics organizationId={org} projectId={project} projectName="Project"/></div>);
 `);
 await until(()=>evaluate(`document.querySelector('[aria-labelledby="analytics-workload"] tbody')?.rows.length===20`),'first workload page missing');
 assert.equal(await evaluate(`window.reads.filter(u=>u.includes('cursor=')).length`),0);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more workload').click()`);
 await until(()=>evaluate(`document.querySelector('[aria-labelledby="analytics-workload"] tbody')?.rows.length===40`),'more workload missing');
 const text=await evaluate(`document.querySelector('[aria-labelledby="analytics-workload"]').textContent`);
 assert.ok(text.includes('51 unassigned tasks · 41 outstanding'));assert.ok(text.includes('Showing 40 of 61'));assert.ok(text.includes('255 points'));
});
test('organization switcher retains an off-page deep link while explicitly loading memberships', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {useOrganizationPages} from '@/components/use-organization-pages';import {CollectionControls} from '@/components/collection-controls';
 const oid=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');const orgs=Array.from({length:61},(_,n)=>({id:oid(n+1),name:'Workspace '+(n+1),slug:'workspace-'+(n+1),membershipRole:'MEMBER'}));const resource={status:'ready',data:{items:orgs.slice(0,20),nextCursor:'20',totalCount:61}};window.reads=[];
 window.fetch=async(url)=>{const u=new URL(url,location.origin);window.reads.push(u.pathname+u.search);if(u.pathname!== '/api/organizations')return Response.json(orgs.find(o=>u.pathname.endsWith('/'+o.id)));const start=Number(u.searchParams.get('cursor')||0);return Response.json({items:orgs.slice(start,start+20),nextCursor:start+20<61?String(start+20):null,totalCount:61})};
 function App(){const[id,setId]=useState(oid(61)),[revision,setRevision]=useState(0);const {pages,options}=useOrganizationPages(resource,id,revision);const current=options.find(o=>o.id===id);return <div className="dashboard"><label>Workspace<select value={id} onChange={e=>setId(e.target.value)}>{options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><p id="selected">{current?.name||'Loading linked workspace'}</p><button onClick={()=>setRevision(n=>n+1)}>Refresh</button><CollectionControls page={pages} label="organizations"/></div>};createRoot(document.getElementById('root')).render(<App/>);
 `);
 await until(()=>evaluate(`document.querySelector('#selected')?.textContent==='Workspace 61'`),'off-page workspace unavailable');
 assert.equal(await evaluate('window.reads.length'),1);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more organizations').click()`);
 await until(()=>evaluate('document.querySelector("select").options.length===41'),'organization continuation missing');
 assert.equal(await evaluate(`document.querySelector('#selected').textContent`),'Workspace 61');
 await evaluate(`const e=document.querySelector('select');e.value='11111111-1111-4111-8111-000000000035';e.dispatchEvent(new Event('change',{bubbles:true}))`);
 assert.equal(await evaluate(`document.querySelector('#selected').textContent`),'Workspace 35');
 await until(()=>evaluate(`window.reads.some(u=>u.endsWith('/000000000035')) || window.reads.some(u=>u.endsWith('-000000000035'))`),'selected organization lookup missing');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Refresh').click()`);
 await until(()=>evaluate('document.querySelector("select").options.length===21'),'refresh should reset to one page and pinned selection');
 assert.equal(await evaluate(`document.querySelector('#selected').textContent`),'Workspace 35');
});
test('sprint history appends lifecycle pages in chronological order with explicit retry', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {SprintPlanning} from '@/components/sprint-planning';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',user='44444444-4444-4444-8444-444444444444',at='2026-11-12T00:00:00Z';
 const sprint={id,organizationId:org,projectId:project,name:'History sprint',goal:null,startDate:'2026-11-12',endDate:'2026-11-26',status:'COMPLETED',createdBy:user,createdAt:at,updatedAt:at,startedAt:at,completedAt:at,progress:{totalTasks:61,completedTasks:10,remainingTasks:51,totalStoryPoints:305,completedStoryPoints:50,remainingStoryPoints:255,completionPercentage:16.39}};window.reads=[];window.fail=true;
 const events=Array.from({length:51},(_,n)=>({id:'55555555-5555-4555-8555-'+String(n+1).padStart(12,'0'),sprintId:id,actorId:user,action:n===50?'COMPLETED':'UPDATED',unfinishedAction:n===50?'BACKLOG':null,destinationSprintId:null,movedTasks:n===50?51:0,createdAt:new Date(Date.UTC(2026,10,12,0,n)).toISOString()}));
 window.fetch=async(url)=>{const u=new URL(url,location.origin);window.reads.push(u.pathname+u.search);if(u.pathname.endsWith('/history')){const start=Number(u.searchParams.get('cursor')||0);if(start&&window.fail){window.fail=false;return new Response(null,{status:503})};return Response.json({items:events.slice(start,start+20),nextCursor:start+20<51?String(start+20):null,totalCount:51})};if(u.pathname.endsWith('/sprints'))return Response.json({organizationId:org,projectId:project,statuses:['ACTIVE','COMPLETED','PLANNED'],items:[sprint],nextCursor:null,activeSprintId:null});return Response.json(sprint)};
 createRoot(document.getElementById('root')).render(<div className="dashboard"><SprintPlanning organizationId={org} projectId={project} tasks={[]} members={[]} filter={id} manager={false} revision={0} onFilter={()=>{}} onOpenTask={()=>{}} onTaskChanged={()=>{}} onChanged={()=>{}} onActiveSprint={()=>{}}/></div>);
 `);
 await until(()=>evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Sprint history')`),'selected sprint missing');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Sprint history').click()`);
 await until(()=>evaluate(`document.querySelectorAll('dialog .activity-timeline li').length===20`),'history first page missing');
 assert.equal(await evaluate(`window.reads.filter(u=>u.includes('cursor=')).length`),0);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more history').click()`);await until(()=>evaluate(`!!document.querySelector('dialog [role="alert"]')`),'history error missing');
 await evaluate(`[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Try again').click()`);await until(()=>evaluate(`document.querySelectorAll('dialog .activity-timeline li').length===40`),'history retry missing');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more history').click()`);await until(()=>evaluate(`document.querySelectorAll('dialog .activity-timeline li').length===51`),'history terminal page missing');
 assert.equal(await evaluate(`document.querySelector('dialog .activity-timeline li:last-child').textContent.includes('COMPLETED')`),true);
 assert.equal(await evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Load more history')`),false);
 const times=await evaluate(`[...document.querySelectorAll('dialog .activity-timeline time')].map(t=>t.dateTime)`);assert.deepEqual(times,[...times].sort());
});
test('team uses global owner/member counts and pages historical invitations without loading every record', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {TeamPanel} from '@/components/team-panel';
 const org='11111111-1111-4111-8111-111111111111',uid=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0'),at='2026-11-12T00:00:00Z';window.reads=[];
 const members=Array.from({length:61},(_,n)=>({id:uid(n+1),fullName:'Member '+String(n+1).padStart(3,'0'),role:n===60?'OWNER':'MEMBER'}));
 const invitations=Array.from({length:51},(_,n)=>({id:'33333333-3333-4333-8333-'+String(n+1).padStart(12,'0'),organizationId:org,email:'invite'+(n+1)+'@example.test',role:'MEMBER',createdAt:at,expiresAt:'2026-11-19T00:00:00Z',acceptedAt:n%2===0?at:null,revokedAt:n%2===1?at:null}));
 window.fetch=async(url)=>{const u=new URL(url,location.origin);window.reads.push(u.pathname+u.search);const people=u.pathname.endsWith('/members'),q=(u.searchParams.get('q')||'').toLowerCase(),all=people?members:invitations,matching=people?all.filter(m=>m.fullName.toLowerCase().includes(q)):all,start=Number(u.searchParams.get('cursor')||0);return Response.json({items:matching.slice(start,start+20),totalCount:matching.length,nextCursor:start+20<matching.length?String(start+20):null,...(people?{memberCount:61,ownerCount:1,q}:{})})};
 createRoot(document.getElementById('root')).render(<div className="dashboard"><TeamPanel organization={{id:org,name:'Workspace',slug:'workspace',membershipRole:'OWNER'}} currentUserId={uid(61)}/></div>);
 `);
 await until(()=>evaluate(`document.querySelectorAll('.team-list li').length===40`),'initial member and invite pages missing');
 assert.equal(await evaluate(`document.querySelector('.team-members h3').textContent.includes('61')`),true);
 assert.equal(await evaluate(`window.reads.some(u=>u.includes('cursor='))`),false);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more invitations').click()`);await until(()=>evaluate(`document.querySelectorAll('.team-list li').length===60`),'invitation continuation missing');
 await evaluate(`const e=document.querySelector('#team-search');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Member 061');e.dispatchEvent(new Event('input',{bubbles:true}))`);
 await until(()=>evaluate(`document.querySelector('.team-members').textContent.includes('Last owner')`),'off-page owner search missing');
 assert.equal(await evaluate(`[...document.querySelectorAll('.team-members button')].some(b=>b.textContent.startsWith('Remove'))`),false);
 assert.equal(await evaluate(`document.querySelector('.team-members h3').textContent.includes('61')`),true);
});
