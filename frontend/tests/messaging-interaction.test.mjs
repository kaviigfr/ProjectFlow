import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,clickButton} from './helpers/browser.mjs';

test('messaging shares authenticated streams, deduplicates events, reconnects and closes on unmount',{skip:!chromeAvailable,timeout:45000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {useMessagingEvents} from '@/components/use-messaging-events';
 window.streams=[];window.streamCloseCount=0;window.addEventListener('error',e=>window.fixtureError=e.message);
 window.EventSource=class{constructor(url){this.url=url;this.handlers={};window.streams.push(this);queueMicrotask(()=>this.onopen?.());}addEventListener(name,fn){this.handlers[name]=fn;}close(){window.streamCloseCount++;}};
 function Probe(){const s=useMessagingEvents('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333');return <output>{JSON.stringify(s)}</output>;}
 const root=createRoot(document.getElementById('root'));root.render(<><Probe/><Probe/></>);window.unmountProbes=()=>root.unmount();
 window.change=(id,typing=[])=>window.streams.at(-1).handlers.change({lastEventId:id,data:JSON.stringify({typing})});
 `);
 await until(()=>evaluate('document.querySelectorAll("output").length===2&&JSON.parse(document.querySelector("output").textContent).connected'),'stream did not open').catch(async error=>{t.diagnostic(await evaluate('JSON.stringify({error:window.fixtureError,streams:window.streams?.length,outputs:[...document.querySelectorAll("output")].map(e=>e.textContent),text:document.body.textContent.slice(0,500)})'));throw error;});
 assert.equal(await evaluate('window.streams.length'),1);
 await evaluate('window.change("first")');await until(()=>evaluate('JSON.parse(document.querySelector("output").textContent).revision===2'),'event missing');
 await evaluate('window.change("first")');assert.equal(await evaluate('JSON.parse(document.querySelector("output").textContent).revision'),2);
 await evaluate('window.change("bad",[{conversationId:"invalid",name:"private"}])');assert.equal(await evaluate('JSON.parse(document.querySelector("output").textContent).revision'),2);
 await evaluate('window.streams[0].onerror()');await until(()=>evaluate('window.streams.length===2&&JSON.parse(document.querySelector("output").textContent).connected'),'reconnect missing');
 assert.equal(await evaluate('JSON.parse(document.querySelector("output").textContent).revision'),3);
 await evaluate('window.unmountProbes()');assert.equal(await evaluate('window.streamCloseCount'),2);
});

test('upgraded message history receives live updates and preserves retry keys and safe rendering',{skip:!chromeAvailable,timeout:45000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {MessagesPanel} from '@/components/messages-panel';
 const org='11111111-1111-4111-8111-111111111111',chat='22222222-2222-4222-8222-222222222222',user='33333333-3333-4333-8333-333333333333',peer='44444444-4444-4444-8444-444444444444';
 const c={id:chat,organizationId:org,kind:'DIRECT',name:null,createdAt:'2026-11-17T08:00:00Z',displayName:'Taylor',preview:'Hello',lastActivity:'2026-11-17T08:00:00Z',unreadCount:1,visibility:null,description:'',archived:false,joined:true,canManage:false,revision:1};
 const m={id:'55555555-5555-4555-8555-555555555555',conversationId:chat,senderId:peer,body:'Hello',createdAt:'2026-11-17T08:00:00Z',senderName:'Taylor',editedAt:null,deletedAt:null,version:1,replyTo:null,replyBody:null,replySenderName:null,reactions:[],mentions:[]};
 window.messages=[m];window.sends=[];window.fail=true;window.stream=null;
 window.EventSource=class{constructor(){this.handlers={};window.stream=this;queueMicrotask(()=>this.onopen?.());}addEventListener(n,fn){this.handlers[n]=fn;}close(){}};
 window.fetch=async(url,opts={})=>{
  if(url.endsWith('/capabilities'))return Response.json({version:2});
  if(url.endsWith('/read')||url.endsWith('/typing'))return new Response(null,{status:204});
  if(url.includes('/messages')&&opts.method==='POST'){window.sends.push(JSON.parse(opts.body));if(window.fail)return Response.json({error:'unavailable'},{status:502});return Response.json({...m,id:'66666666-6666-4666-8666-666666666666',senderId:user,body:JSON.parse(opts.body).body},{status:201});}
  if(url.includes('/messages'))return Response.json(window.messages);
  if(url.endsWith('/chats/'+chat+'/members'))return Response.json([{id:user,fullName:'You',role:'OWNER'},{id:peer,fullName:'Taylor',role:'MEMBER'}]);
  if(url.includes('/members'))return Response.json({items:[{id:user,fullName:'You',role:'OWNER'},{id:peer,fullName:'Taylor',role:'MEMBER'}],nextCursor:null,totalCount:2,memberCount:2,ownerCount:1,q:''});
  return Response.json([c]);
 };
 window.incoming=()=>{window.messages=[{...m,id:'77777777-7777-4777-8777-777777777777',body:'<script>plain text</script>',createdAt:'2026-11-17T09:00:00Z'},m];window.stream.handlers.change({lastEventId:'new-message',data:'{"typing":[]}'});};
 createRoot(document.getElementById('root')).render(<div className="dashboard"><main style={{width:'100%',padding:20}}><MessagesPanel organization={{id:org,name:'Test workspace',slug:'test',membershipRole:'OWNER'}} currentUserId={user}/></main></div>);
 `);
 await until(()=>evaluate('!!document.querySelector(".messages-conversation-list button")'),'conversation absent');
 await evaluate('document.querySelector(".messages-conversation-list button").click()');
 await until(()=>evaluate('document.querySelectorAll(".message-bubble").length===1'),'history absent');
 await evaluate('window.incoming()');await until(()=>evaluate('document.querySelectorAll(".message-bubble").length===2'),'live update absent');
 assert.equal(await evaluate('document.querySelectorAll(".messages-history script").length'),0);
 await evaluate('window.stream.handlers.change({lastEventId:"new-message",data:"{\\"typing\\":[]}"})');assert.equal(await evaluate('document.querySelectorAll(".message-bubble").length'),2);
 await evaluate('document.querySelector("textarea").focus()');await command('Input.insertText',{text:'A stable retry'});await clickButton(evaluate,'Send message');
 await until(()=>evaluate('window.sends.length===1&&!document.querySelector("textarea").disabled'),'failed send did not settle');
 await evaluate('window.fail=false');await clickButton(evaluate,'Send message');await until(()=>evaluate('window.sends.length===2'),'retry missing');
 assert.equal(await evaluate('window.sends[0].requestId===window.sends[1].requestId'),true);
 await until(()=>evaluate('document.querySelector("textarea").value===""'),'composer did not clear');
 await command('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=375'));
});
