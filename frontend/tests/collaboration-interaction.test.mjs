import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import { taskPageFixture } from "./fixtures/task-pages.mjs";
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserFixture,chromeAvailable,until,pause,clickButton } from './helpers/browser.mjs';
test('discussion loads, mentions exact members, deduplicates retries, edits and confirms deletion', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {TaskDiscussion} from '@/components/task-discussion';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',task='33333333-3333-4333-8333-333333333333',user='44444444-4444-4444-8444-444444444444',other='55555555-5555-4555-8555-555555555555',at='2026-11-11T00:00:00Z';
 window.writes=[];window.comments=[];window.events=[];window.fail=0;window.failOnce=false;window.pendingState=false;window.delay=false;window.resolveReads=[];
 window.fetch=async(url,options={})=>{
 const method=options.method||'GET';if(method==='GET'){if(window.delay)return new Promise(resolve=>window.resolveReads.push(()=>resolve(Response.json({items:url.includes('/activity')?window.events:window.comments,nextCursor:null}))));return Response.json({items:url.includes('/activity')?window.events:window.comments,nextCursor:null})}
 const body=options.body?JSON.parse(options.body):null;window.writes.push({url,method,body});
 if(window.fail)return Response.json({error:'denied'},{status:window.fail});if(window.failOnce){window.failOnce=false;throw Error('offline')}
 if(method==='POST'){const comment={id:'66666666-6666-4666-8666-666666666666',organizationId:org,taskId:task,authorId:user,authorName:'Author',body:body.body,version:1,createdAt:at,updatedAt:at,deletedAt:null};window.comments=[comment];window.events=[{id:'77777777-7777-4777-8777-777777777777',organizationId:org,taskId:task,actorId:user,actorName:'Author',eventType:'COMMENT_CREATED',fieldName:null,beforeValue:null,afterValue:null,commentId:comment.id,createdAt:at}];return Response.json(comment,{status:201})}
 if(method==='PATCH'){window.comments=window.comments.map(c=>({...c,body:body.body,version:2}));return Response.json(window.comments[0])}
 window.comments=window.comments.map(c=>({...c,body:null,deletedAt:at,version:3}));return new Response(null,{status:204});
 };
 ${taskPageFixture}
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));window.scope=(id=org,author=user)=>root.render(<div className="dashboard"><main style={{padding:20,width:'100%'}}><TaskDiscussion key={id+author} organizationId={id} projectId={project} taskId={task} userId={author} members={[{id:user,fullName:'Author',role:'OWNER'},{id:other,fullName:'Teammate',role:'MEMBER'}]} onPending={v=>window.pendingState=v}/></main></div>);window.scope();
 `);
 const click=label=>clickButton(evaluate,label);
 const text=async(selector,value)=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await until(()=>evaluate('document.body.textContent.includes("No comments yet")'),'empty comments missing');assert.equal(await evaluate('window.writes.length'),0);
 await text('.comment-composer textarea','Hello');
 await evaluate(`const select=document.querySelector('[aria-label="Mention member"]');select.value='55555555-5555-4555-8555-555555555555';select.dispatchEvent(new Event('change',{bubbles:true}));window.failOnce=true`);
 await click('Post comment');await until(()=>evaluate('!!document.querySelector("[role=alert]")'),'network error missing');
 await click('Post comment');await until(()=>evaluate('document.querySelectorAll(".comment-list li").length===1'),'comment missing');
 assert.equal(await evaluate('window.writes[0].body.requestId===window.writes[1].body.requestId'),true);
 assert.ok((await evaluate('window.writes[1].body.body')).includes('@[55555555-5555-4555-8555-555555555555]'));
 assert.equal(await evaluate('document.querySelector(".comment-mention").textContent'),'@Teammate');
 await until(()=>evaluate('document.body.textContent.includes("added a comment")'),'activity missing');
 await click('Edit comment');await text('.comment-list textarea','Edited plain text <script>alert(1)</script>');
 await evaluate('window.delay=true');
 await click('Save comment');
 await until(()=>evaluate('window.resolveReads.length===2'),'post-edit refresh reads missing');
 assert.equal(await evaluate('document.querySelectorAll(".comment-list li").length'),0);
 await evaluate('window.delay=false;window.resolveReads.splice(0).forEach(resolve=>resolve())');
 await until(()=>evaluate('document.querySelector(".comment-body")?.textContent.includes("Edited plain text")'),'edit missing');assert.equal(await evaluate('window.writes.at(-1).body.version'),1);assert.equal(await evaluate('document.querySelectorAll(".comment-body script").length'),0);
 await click('Delete comment');await click('Cancel deletion');assert.equal(await evaluate('window.writes.filter(w=>w.method==="DELETE").length'),0);
 await click('Delete comment');await click('Confirm delete');await until(()=>evaluate('document.body.textContent.includes("Comment deleted.")'),'delete missing');assert.ok((await evaluate('window.writes.at(-1).url')).endsWith('?version=2'));
 await evaluate(`window.scope('11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555')`);await pause(100);assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent==="Edit comment")'),false);
 // Slow reads from a prior organization cannot populate a new component.
 await evaluate(`window.delay=true;window.scope('88888888-8888-4888-8888-888888888888')`);await until(()=>evaluate('window.resolveReads.length>0'),'delayed reads missing');
 await evaluate(`window.delay=false;window.comments=[];window.events=[];window.scope('99999999-9999-4999-8999-999999999999');window.resolveReads.forEach(resolve=>resolve())`);
 await until(()=>evaluate('document.body.textContent.includes("No comments yet")'),'scope reset failed');assert.equal(await evaluate('document.querySelectorAll(".comment-list li").length'),0);
});
test('notification bell counts, marks read, navigates to exact task and restores dialog focus', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {NotificationBell} from '@/components/notification-bell';
 const org='11111111-1111-4111-8111-111111111111';window.read=false;window.fail=0;window.writes=[];
 window.fetch=async(url,options={})=>{if(options.method==='PATCH'){window.writes.push(url);if(window.fail)return Response.json({}, {status:window.fail});window.read=true;return new Response(null,{status:204})}if(url.includes('unread-count'))return Response.json({count:window.read?0:1});return Response.json({items:[{id:'44444444-4444-4444-8444-444444444444',organizationId:org,projectId:'22222222-2222-4222-8222-222222222222',taskId:'33333333-3333-4333-8333-333333333333',kind:'MENTION',createdAt:'2026-11-11T00:00:00Z',readAt:window.read?'2026-11-11T01:00:00Z':null}],nextCursor:null})};
 ${taskPageFixture}
 ${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<div className="dashboard"><NotificationBell organizationId={org}/></div>);
 `);
 await until(()=>evaluate(`document.querySelector('.notification-bell')?.getAttribute('aria-label')==='Notifications, 1 unread'`),'unread count missing');
 await evaluate(`document.querySelector('.notification-bell').focus();document.querySelector('.notification-bell').click()`);
 await until(()=>evaluate('!!document.querySelector(".notification-list a")'),'notification missing');
 assert.equal(await evaluate('document.querySelector(".notification-list a").getAttribute("href")'),'/dashboard?view=projects&organizationId=11111111-1111-4111-8111-111111111111&projectId=22222222-2222-4222-8222-222222222222&taskId=33333333-3333-4333-8333-333333333333');
 await evaluate(`window.fail=404;[...document.querySelectorAll('button')].find(b=>b.textContent==='Mark as read').click()`);await until(()=>evaluate('!!document.querySelector("[role=alert]")'),'authorization error missing');assert.equal(await evaluate('window.read'),false);
 await evaluate(`window.fail=0;[...document.querySelectorAll('button')].find(b=>b.textContent==='Mark as read').click()`);
 await until(()=>evaluate('document.querySelector(".notification-bell").getAttribute("aria-label")==="Notifications, 0 unread"'),'read count stale');
 for(const mode of ['light','dark']){await evaluate(`document.documentElement.dataset.theme='${mode}'`);assert.equal(await evaluate('getComputedStyle(document.querySelector("dialog")).colorScheme'),mode)}
 await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await until(()=>evaluate('!document.querySelector("dialog")'),'dialog did not close');assert.equal(await evaluate('document.activeElement.className'),'notification-bell');
});

test('discussion preserves loading, author restrictions, older pages and authorization failures', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {TaskDiscussion} from '@/components/task-discussion';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',task='33333333-3333-4333-8333-333333333333',user='44444444-4444-4444-8444-444444444444',other='55555555-5555-4555-8555-555555555555',at='2026-11-11T00:00:00Z';
 window.reads=[];window.fail=0;window.delay=true;window.finish=[];window.failWrite=false;window.writeStatus=403;window.version=1;
 const make=(id,author=user)=>({id,organizationId:org,taskId:task,authorId:author,authorName:author===user?'You':'Another member',body:window.version===1?'A plain comment':'Latest server text',version:window.version,createdAt:at,updatedAt:at,deletedAt:null});
 window.fetch=async(url,options={})=>{window.reads.push(url);if(url.includes('/members'))return Response.json([]);if(options.method)return Response.json({}, {status:window.writeStatus});if(window.fail)return Response.json({}, {status:window.fail});const page={items:url.includes('/activity')?[]:url.includes('before=')?[make('77777777-7777-4777-8777-777777777777')]:[make('66666666-6666-4666-8666-666666666666',other)],nextCursor:url.includes('/activity')||url.includes('before=')?null:'YWJj'};if(window.delay)return new Promise(resolve=>window.finish.push(()=>resolve(Response.json(page))));return Response.json(page)};
 ${taskPageFixture}
 ${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<div className="dashboard"><main style={{width:'100%',padding:20}}><TaskDiscussion organizationId={org} projectId={project} taskId={task} userId={user} members={[]} onPending={()=>{}}/></main></div>);
 `);
 await until(()=>evaluate('window.finish?.length===2'),'loading requests missing');assert.ok(await evaluate('document.body.textContent.includes("Loading comments")'));
 await evaluate('window.delay=false;window.finish.forEach(resolve=>resolve())');await until(()=>evaluate('document.querySelectorAll(".comment-list li").length===1'),'first page missing');
 assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent==="Edit comment")'),false);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load older comments').click()`);
 await until(()=>evaluate('document.querySelectorAll(".comment-list li").length===2'),'older page missing');assert.ok(await evaluate('window.reads.some(url=>url.includes("before=YWJj"))'));
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Edit comment').click()`);
 await until(()=>evaluate('!!document.querySelector(".comment-list textarea")'),'edit form missing');
 await evaluate(`(()=>{const el=document.querySelector('.comment-list textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Changed');el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Save comment').click()`);await until(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("author")'),'author error missing');
 await evaluate(`window.writeStatus=409;[...document.querySelectorAll('button')].find(b=>b.textContent==='Save comment').click()`);
 await until(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("changed")'),'version conflict missing');
 await evaluate(`window.version=2;[...document.querySelectorAll('button')].find(b=>b.textContent==='Refresh discussion').click()`);
 await until(()=>evaluate('document.body.textContent.includes("Latest server text")'),'latest comment missing after refresh');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Load older comments').click()`);
 await until(()=>evaluate('document.querySelectorAll(".comment-list li").length===2'),'older comment missing after refresh');
 assert.equal(await evaluate('!!document.querySelector(".comment-list textarea")'),false);
 await evaluate(`window.fail=404;[...document.querySelectorAll('button')].find(b=>b.textContent==='Refresh discussion').click()`);await until(()=>evaluate('document.querySelector("[role=alert]")?.textContent.includes("access has changed")'),'scope error missing');
 assert.equal(await evaluate('document.querySelectorAll(".comment-list li").length'),0);
});

test('notification deep links resolve only authorized projects and return cleanly to project browsing', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {ProjectsPanel} from '@/components/projects-panel';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',task='33333333-3333-4333-8333-333333333333',user='44444444-4444-4444-8444-444444444444',at='2026-11-11T00:00:00Z';
 const p={id:project,organizationId:org,name:'Linked project',description:null,status:'ACTIVE',createdBy:user,createdAt:at,updatedAt:at};
 const data={id:task,organizationId:org,projectId:project,title:'Linked task',description:null,status:'TODO',priority:'MEDIUM',dueDate:null,assigneeId:null,createdBy:user,createdAt:at,updatedAt:at};
 window.fetch=async url=>url.endsWith('/projects')?Response.json([p]):url.endsWith('/members')?Response.json([{id:user,fullName:'Member',role:'MEMBER'}]):url.endsWith('/tasks')?Response.json([data]):url.endsWith('/'+task)?Response.json(data):Response.json({items:[],nextCursor:null});
 ${taskPageFixture}
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));window.renderProjects=(id=project)=>root.render(<div className="dashboard"><main style={{padding:20,width:'100%'}}><ProjectsPanel key={id} organization={{id:org,name:'Workspace',slug:'workspace',membershipRole:'MEMBER'}} currentUserId={user} initialProjectId={id} initialTaskId={task}/></main></div>);window.renderProjects();
 `);
 await until(()=>evaluate('!!document.querySelector("dialog .task-form")'),'linked task did not open');assert.equal(await evaluate('document.querySelector("dialog input").value'),'Linked task');
 await evaluate(`document.querySelector('[aria-label="Close task dialog"]').click()`);await until(()=>evaluate('!document.querySelector("dialog")'),'dialog did not close');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('All projects')).click()`);await until(()=>evaluate('!!document.querySelector(".project-row")'),'back to projects failed');
 await evaluate(`document.querySelector('.project-row').click()`);await until(()=>evaluate('!!document.querySelector(".kanban-board")'),'project did not reopen');assert.equal(await evaluate('!!document.querySelector("dialog")'),false);
 await evaluate(`window.renderProjects('99999999-9999-4999-8999-999999999999')`);await until(()=>evaluate('document.body.textContent.includes("linked project is unavailable")'),'unavailable project state missing');assert.equal(await evaluate('!!document.querySelector("dialog")'),false);
});
