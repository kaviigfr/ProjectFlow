import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import { taskPageFixture } from "./fixtures/task-pages.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { browserFixture, chromeAvailable, until, pause } from "./helpers/browser.mjs";

test("Kanban forms, keyboard and drag moves, permissions, failures and scope resets", { skip: !chromeAvailable && "Set CHROME_PATH for browser tests", timeout: 60000 }, async t => {
  const { evaluate } = await browserFixture(t, `
    import React, {StrictMode} from 'react';import {createRoot} from 'react-dom/client';
    import {TaskBoard} from '@/components/task-board';
    const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',user='44444444-4444-4444-8444-444444444444';
    const task={id:'33333333-3333-4333-8333-333333333333',organizationId:org,projectId:project,title:'Assigned task',description:'Details',status:'BACKLOG',priority:'MEDIUM',dueDate:'2027-03-01',assigneeId:user,createdBy:user,createdAt:'2026-11-10T00:00:00Z',updatedAt:'2026-11-10T00:00:00Z'};
    window.testErrors=[];window.requests=[];window.data=[task,{...task,id:'55555555-5555-4555-8555-555555555555',title:'Unassigned task',assigneeId:null}];
    window.failMove=0;window.delayRead=false;window.oldReads=[];
    window.addEventListener('error',e=>window.testErrors.push(e.message));
    window.fetch=async(url,options={})=>{
      const method=options.method||'GET';window.requests.push({url,method,body:options.body?JSON.parse(options.body):null});
      if(url.endsWith('/members'))return Response.json([{id:user,fullName:'Test member',role:'MEMBER'}]);
      if(method==='GET' && url.endsWith('/tasks')){
        if(window.delayRead)return new Promise(resolve=>window.oldReads.push(()=>resolve(Response.json(window.data))));
        return Response.json(url.includes(project)?window.data:[]);
      }
      if(method==='GET')return Response.json(window.data.find(t=>url.endsWith('/'+t.id)));
      if(window.failMove)return Response.json({error:'Denied'},{status:window.failMove});
      const fields=JSON.parse(options.body);
      if(method==='POST'){const created={...task,...fields,id:'66666666-6666-4666-8666-666666666666'};window.data.push(created);return Response.json(created,{status:201});}
      const current=window.data.find(t=>url.endsWith('/'+t.id));Object.assign(current,fields);return Response.json(current);
    };
    ${taskPageFixture}
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));
    window.testScope=(role='OWNER',scopeOrg=org,scopeProject=project)=>root.render(<StrictMode><div className='dashboard'><TaskBoard key={scopeOrg+scopeProject+role} organization={{id:scopeOrg,name:'Test workspace',slug:'test',membershipRole:role}} project={{id:scopeProject,organizationId:scopeOrg,name:'Test project',description:null,status:'ACTIVE',createdBy:user,createdAt:task.createdAt,updatedAt:task.updatedAt}} currentUserId={user} onBack={()=>{}} onProjectDetails={()=>{}} /></div></StrictMode>);
    window.testScope();
  `);
  const click = async text => evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(${JSON.stringify(text)})).click()`);
  const setField = async (label, value) => evaluate(`(()=>{const label=[...document.querySelectorAll('dialog label')].find(l=>l.textContent.startsWith(${JSON.stringify(label)}));const el=document.getElementById(label.htmlFor);const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  await until(() => evaluate(`document.querySelectorAll('.task-card').length===2`), "Task cards did not load");
  assert.equal(await evaluate(`document.querySelectorAll('.kanban-column').length`), 5);
  await click("New Task"); await pause(200);
  assert.equal(await evaluate(`!!document.querySelector('dialog:modal')`), true);
  await click("Cancel"); await until(() => evaluate(`!document.querySelector('dialog')`), "Cancel failed");
  assert.equal(await evaluate(`window.requests.filter(r=>r.method==='POST').length`), 0);
  await click("New Task"); await setField("Title", "Created task");
  await click("Create task"); await until(() => evaluate(`document.querySelectorAll('.task-card').length===3 && !document.querySelector('dialog')`), "Created task was not displayed");
  const created = await evaluate(`window.requests.find(r=>r.method==='POST').body`);
  assert.equal(created.status, "BACKLOG"); assert.equal(created.priority, "MEDIUM"); assert.equal(created.title, "Created task");
  await evaluate(`document.querySelector('[aria-label="Move Assigned task"]').value='TODO';document.querySelector('[aria-label="Move Assigned task"]').dispatchEvent(new Event('change',{bubbles:true}))`);
  await until(() => evaluate(`document.querySelector('.column-todo').textContent.includes('Assigned task')`), "Keyboard move did not persist");
  assert.deepEqual(await evaluate(`window.requests.filter(r=>r.method==='PATCH').at(-1).body`), { status: "TODO" });
  const beforeWrongDrop = await evaluate(`window.requests.filter(r=>r.method==='PATCH').length`);
  await evaluate(`(()=>{const dt=new DataTransfer();dt.setData('application/x-projectflow-task',JSON.stringify({organizationId:'77777777-7777-4777-8777-777777777777',projectId:'22222222-2222-4222-8222-222222222222',taskId:'33333333-3333-4333-8333-333333333333'}));document.querySelector('.column-done').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));})()`);
  await pause(50);
  assert.equal(await evaluate(`window.requests.filter(r=>r.method==='PATCH').length`), beforeWrongDrop);
  await evaluate(`(()=>{const dt=new DataTransfer();dt.setData('application/x-projectflow-task',JSON.stringify({organizationId:'11111111-1111-4111-8111-111111111111',projectId:'22222222-2222-4222-8222-222222222222',taskId:'33333333-3333-4333-8333-333333333333'}));document.querySelector('.column-done').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));})()`);
  await until(() => evaluate(`document.querySelector('.column-done').textContent.includes('Assigned task')`), "Drag drop did not persist");
  await evaluate(`document.querySelector('[aria-label="View task Assigned task"]').click()`);
  await until(() => evaluate(`!!document.querySelector('dialog textarea')`), "Task detail did not load");
  await setField("Description", ""); await setField("Due date", ""); await setField("Assignee", "");
  await click("Save changes"); await until(() => evaluate(`!document.querySelector('dialog')`), "Task edit did not close");
  assert.deepEqual(await evaluate(`window.requests.filter(r=>r.method==='PATCH').at(-1).body`), { description: null, dueDate: null, assigneeId: null });
  // Restore fixture assignment for the MEMBER scenario; no live mutation occurs.
  await evaluate(`window.data[0].assigneeId='44444444-4444-4444-8444-444444444444';window.testScope('MEMBER')`);
  await until(() => evaluate(`document.querySelector('[aria-label="Move Assigned task"]')?.disabled===false`), "Assigned member controls missing");
  assert.equal(await evaluate(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('New Task'))`), false);
  assert.equal(await evaluate(`document.querySelector('[aria-label="Move Unassigned task"]').disabled`), true);
  await evaluate(`document.querySelector('[aria-label="View task Assigned task"]').click()`);
  await until(() => evaluate(`!!document.querySelector('dialog textarea')`), "Member details missing");
  assert.equal(await evaluate(`document.querySelector('dialog textarea').disabled`), true);
  await setField("Status", "IN_REVIEW"); await click("Save changes");
  await until(() => evaluate(`!document.querySelector('dialog') && document.querySelector('.column-in_review').textContent.includes('Assigned task')`), "Member status update failed");
  assert.deepEqual(await evaluate(`window.requests.filter(r=>r.method==='PATCH').at(-1).body`), { status: "IN_REVIEW" });
  await evaluate(`window.failMove=403;document.querySelector('[aria-label="Move Assigned task"]').value='DONE';document.querySelector('[aria-label="Move Assigned task"]').dispatchEvent(new Event('change',{bubbles:true}))`);
  await until(() => evaluate(`document.querySelector('.project-error')?.textContent.includes('403')`), "Permission failure missing");
  assert.equal(await evaluate(`document.querySelector('.column-in_review').textContent.includes('Assigned task')`), true);
  assert.equal(await evaluate(`document.querySelector('[aria-label="Move Assigned task"]').disabled`), true);
  // Deliberately ignore abort in the stub to prove old scope reads cannot populate a new board.
  await evaluate(`window.delayRead=true;window.testScope('ADMIN')`);
  await until(() => evaluate(`window.oldReads.length>0`), "Delayed old scope read not captured");
  await evaluate(`window.delayRead=false;window.testScope('OWNER','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888888')`);
  await until(() => evaluate(`document.querySelectorAll('.kanban-column').length===5 && document.querySelectorAll('.task-card').length===0`), "New scope did not load independently");
  await evaluate(`window.oldReads.forEach(resolve=>resolve())`); await pause(100);
  assert.equal(await evaluate(`document.querySelectorAll('.task-card').length`), 0);
  assert.deepEqual(await evaluate(`window.testErrors`), []);
});
