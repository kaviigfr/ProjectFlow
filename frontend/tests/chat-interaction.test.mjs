import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserFixture, chromeAvailable, until, clickButton } from './helpers/browser.mjs';
test('Messages sends plain text, fences old scopes and requires refresh after an uncertain result', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {MessagesPanel} from '@/components/messages-panel';
 const org='11111111-1111-4111-8111-111111111111',user='33333333-3333-4333-8333-333333333333',peer='44444444-4444-4444-8444-444444444444',chat='22222222-2222-4222-8222-222222222222';
 const conversation={id:chat,organizationId:org,kind:'DIRECT',name:null,createdAt:'2026-11-17T08:00:00Z'};
 const msg=(id,body,time,senderId=peer)=>({id,conversationId:chat,senderId,body,createdAt:time});
 window.writes=[];window.failSend=false;window.holdHistory=false;window.releaseHistory=null;
 window.messages=[msg('55555555-5555-4555-8555-555555555555','Later','2026-11-17T09:00:00Z'),msg('66666666-6666-4666-8666-666666666666','<img src=x onerror=alert(1)>','2026-11-17T08:00:00Z')];
 window.fetch=async(url,options={})=>{
  if((options.method||'GET')==='POST'){
   window.writes.push({url,body:JSON.parse(options.body)});
   if(url.endsWith('/direct'))return Response.json(conversation,{status:201});
   if(window.failSend)return Response.json({error:'private-upstream-text'},{status:502});
   const message=msg('77777777-7777-4777-8777-777777777777',JSON.parse(options.body).body,'2026-11-17T10:00:00Z',user);window.messages=[message,...window.messages];return Response.json(message,{status:201});
  }
  if(!url.includes(org))return Response.json([]);
  if(url.includes('/members'))return Response.json({items:[{id:user,fullName:'You',role:'OWNER'},{id:peer,fullName:'Taylor',role:'MEMBER'}],nextCursor:null,totalCount:2,memberCount:2,ownerCount:1,q:''});
  if(url.includes('/messages')){if(window.holdHistory)return new Promise(resolve=>window.releaseHistory=()=>resolve(Response.json(window.messages)));return Response.json(window.messages);}
  return Response.json([conversation]);
 };
 const root=createRoot(document.getElementById('root'));window.renderMessages=(id=org)=>root.render(<div className="dashboard"><main style={{width:'100%',padding:20}}><MessagesPanel organization={{id,name:'Test workspace',slug:'test',membershipRole:'OWNER'}} currentUserId={user}/></main></div>);window.renderMessages();
 `);
 await until(()=>evaluate('document.querySelector(".messages-picker select")?.options.length===2'),'members missing');
 assert.equal(await evaluate('document.querySelector(".messages-picker select").textContent.includes("You")'),false);
 await evaluate('(()=>{const s=document.querySelector(".messages-picker select");s.value=s.options[1].value;s.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await clickButton(evaluate,'Open conversation');
 await until(()=>evaluate('document.querySelector(".messages-thread h3")?.textContent==="Taylor"'),'conversation missing');
 await until(()=>evaluate('document.querySelectorAll(".message-bubble").length===2'),'history missing');
 assert.equal(await evaluate('document.querySelector(".message-bubble p").textContent'),'<img src=x onerror=alert(1)>');
 assert.equal(await evaluate('document.querySelectorAll(".messages-history img").length'),0);
 await evaluate('document.querySelector("textarea").focus()');await command('Input.insertText',{text:' Hello from chat '});await clickButton(evaluate,'Send message');
 await until(()=>evaluate('document.querySelectorAll(".message-bubble").length===3'),'sent message missing');
 assert.equal(await evaluate('window.writes.length'),2);assert.deepEqual(await evaluate('window.writes[1].body'),{body:'Hello from chat'});
 await evaluate('window.failSend=true;document.querySelector("textarea").focus()');await command('Input.insertText',{text:'Keep this draft'});await clickButton(evaluate,'Send message');
 await until(()=>evaluate('document.body.textContent.includes("request may have completed")'),'uncertain error missing');
 assert.equal(await evaluate('document.querySelector("textarea").value'),'Keep this draft');
 assert.equal(await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Send message").disabled'),true);
 await evaluate('window.failSend=false');await clickButton(evaluate,'Refresh');
 await until(()=>evaluate('document.querySelectorAll(".message-bubble").length===3'),'refresh missing');
 assert.equal(await evaluate('document.querySelector("textarea").value'),'Keep this draft');
 await command('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=375'));
 await evaluate('document.documentElement.dataset.theme="light"');assert.ok(await evaluate('getComputedStyle(document.querySelector("textarea")).color!==getComputedStyle(document.querySelector("textarea")).backgroundColor'));
 await evaluate('window.holdHistory=true');await clickButton(evaluate,'Refresh');await until(()=>evaluate('typeof window.releaseHistory==="function"'),'pending read missing');
 await evaluate('window.renderMessages("88888888-8888-4888-8888-888888888888")');await until(()=>evaluate('document.body.textContent.includes("No conversations yet")'),'scope reset missing');
 await evaluate('window.releaseHistory()');assert.equal(await evaluate('document.querySelectorAll(".message-bubble").length'),0);assert.equal(await evaluate('!!document.querySelector("textarea")'),false);
});
