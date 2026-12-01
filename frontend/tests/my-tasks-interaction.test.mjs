import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,clickButton} from './helpers/browser.mjs';

test('My Tasks groups distinct projects, paginates, filters, opens details and saves status',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {MyTasksPanel} from '@/components/my-tasks-panel';
 const org='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',a='33333333-3333-4333-8333-333333333333',b='44444444-4444-4444-8444-444444444444';
 const task={id:'55555555-5555-4555-8555-555555555555',organizationId:org,projectId:a,title:'First assigned task',description:null,status:'TODO',priority:'HIGH',dueDate:null,assigneeId:user,createdBy:user,createdAt:'2026-11-21T08:00:00Z',updatedAt:'2026-11-21T08:00:00Z',sprintId:null,storyPoints:null};
 window.tasks=[task,{...task,id:'66666666-6666-4666-8666-666666666666',projectId:b,title:'Second assigned task',priority:'LOW'}];window.calls=[];window.fail=false;
 window.fetch=async(url,options={})=>{window.calls.push({url,method:options.method||'GET',body:options.body});
  if(url.includes('/tasks/mine')){if(window.fail)return Response.json({},{status:503});const q=new URL(url,location.origin).searchParams;let rows=window.tasks.filter(t=>(!q.get('status')||t.status===q.get('status'))&&(!q.get('priority')||t.priority===q.get('priority'))&&(!q.get('projectId')||t.projectId===q.get('projectId'))&&(!q.get('q')||t.title.toLowerCase().includes(q.get('q'))));const total=rows.length;if(!q.get('cursor')&&rows.length>1)rows=rows.slice(0,1);else if(q.get('cursor'))rows=rows.slice(1);return Response.json({items:rows.map(task=>({task,projectName:'Same project name',assigneeName:'You',sprintName:null})),nextCursor:total>1&&!q.get('cursor')?'AAAA':null,totalCount:total});}
  if(url.includes('/comments')||url.includes('/activity'))return Response.json({items:[],nextCursor:null});
  if(url.includes('/members'))return Response.json({items:[{id:user,fullName:'You',role:'MEMBER'}],nextCursor:null,totalCount:1,memberCount:1,ownerCount:0,q:''});
  if(url.includes('/tasks/')){const id=url.split('/tasks/')[1];const t=window.tasks.find(t=>t.id===id);if(options.method==='PATCH'){Object.assign(t,JSON.parse(options.body));}return Response.json(t);}
  return Response.json({items:[a,b].map(id=>({id,organizationId:org,name:'Same project name',description:null,status:'ACTIVE',createdBy:user,createdAt:task.createdAt,updatedAt:task.updatedAt})),nextCursor:null,totalCount:2});};
 const root=createRoot(document.getElementById('root'));window.renderScope=(id,refreshVersion=0)=>root.render(<div className="dashboard dashboard--workspace"><div className="dashboard-workspace"><header className="dashboard-topbar">My Tasks</header><main className="dashboard-main"><div className="workspace-route-body"><MyTasksPanel organization={{id,name:'Test workspace',slug:'test',membershipRole:'MEMBER'}} userId={user} refreshVersion={refreshVersion}/></div></main></div></div>);window.renderScope(org);
 `);
 await until(()=>evaluate('document.querySelectorAll(".my-task-row").length===1'),'tasks did not load');
 const readCount=await evaluate('window.calls.filter(c=>c.url.includes("/tasks/mine")).length');await evaluate('window.renderScope("11111111-1111-4111-8111-111111111111",1)');await until(()=>evaluate('window.calls.filter(c=>c.url.includes("/tasks/mine")).length>'+readCount),'workspace refresh did not reach tasks');
 await clickButton(evaluate,'Load more tasks');await until(()=>evaluate('document.querySelectorAll(".my-task-row").length===2'),'next page absent');
 assert.equal(await evaluate('document.querySelectorAll(".my-tasks-group").length'),2,'same project names must not merge different projects');
 await evaluate('(()=>{const s=document.querySelector(".my-task-status select");s.value="DONE";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await until(()=>evaluate('window.calls.some(c=>c.method==="PATCH")&&document.querySelector(".my-task-status select")?.value==="DONE"'),'status update absent');
 assert.deepEqual(await evaluate('JSON.parse(window.calls.find(c=>c.method==="PATCH").body)'),{status:'DONE'});
 await evaluate('document.querySelector(".my-task-title").click()');await until(()=>evaluate('document.querySelector("dialog")?.textContent.includes("Task details")'),'existing details did not open');
 await until(()=>evaluate('document.querySelector("dialog input")?.value==="First assigned task"'),'task detail missing');
 assert.equal(await evaluate('document.querySelector("dialog input").disabled'),true,'member must not edit task title');
 await evaluate('document.querySelector("dialog .dialog-close").click()');
 await evaluate('(()=>{const s=[...document.querySelectorAll(".my-tasks-toolbar label")].find(l=>l.textContent.startsWith("Status")).querySelector("select");s.value="DONE";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await until(()=>evaluate('document.querySelector(".my-tasks-summary")?.textContent.startsWith("1 assigned")'),'status filter absent');
 await evaluate('document.querySelector("input[type=search]").focus()');await command('Input.insertText',{text:'no matching title'});
 await until(()=>evaluate('document.body.textContent.includes("No matching tasks")'),'search empty state missing');
 await command('Emulation.setDeviceMetricsOverride',{width:320,height:600,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=320'));
 await evaluate('document.documentElement.dataset.theme="light"');assert.notEqual(await evaluate('getComputedStyle(document.querySelector(".my-tasks-toolbar input")).color'),await evaluate('getComputedStyle(document.querySelector(".my-tasks-toolbar input")).backgroundColor'));
 await evaluate('window.fail=true');await clickButton(evaluate,'Refresh tasks');await until(()=>evaluate('document.body.textContent.includes("Unable to load tasks")'),'error state absent');
 await evaluate('window.fail=false;window.renderScope("77777777-7777-4777-8777-777777777777")');await until(()=>evaluate('document.querySelectorAll(".my-task-row").length===0'),'old organization rows remained visible');
});
