import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {browserFixture,chromeAvailable,until,clickButton} from './helpers/browser.mjs';

test('full-height messaging sidebar preserves actions, refresh, connection truth and mobile keyboard navigation',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {MessagesPanel} from '@/components/messages-panel';
 const org='11111111-1111-4111-8111-111111111111',chat='22222222-2222-4222-8222-222222222222',user='33333333-3333-4333-8333-333333333333';
 const base={organizationId:org,createdAt:'2026-11-17T08:00:00Z',preview:'',lastActivity:'2026-11-17T08:00:00Z',unreadCount:0,description:'',archived:false,joined:true,canManage:true,revision:1};
 const dm={...base,id:chat,kind:'DIRECT',name:null,displayName:'Taylor',visibility:null,canManage:false};
 const channel={...base,id:'44444444-4444-4444-8444-444444444444',kind:'ORGANIZATION',name:'General',displayName:'General',visibility:'PUBLIC'};
 window.calls=[];window.general=false;window.created=null;
 window.EventSource=class{constructor(){window.stream=this;this.handlers={};queueMicrotask(()=>this.onopen?.());}addEventListener(n,fn){this.handlers[n]=fn;}close(){}};
 window.fetch=async(url,options={})=>{
  window.calls.push({url,method:options.method||'GET'});
  if(url.endsWith('/capabilities'))return Response.json({version:2});
  if(url.endsWith('/default')){window.general=true;return Response.json(channel);}
  if(url.endsWith('/channels')&&options.method==='POST'){const body=JSON.parse(options.body);window.created={...channel,id:'55555555-5555-4555-8555-555555555555',name:body.name,displayName:body.name};return Response.json(window.created,{status:201});}
  if(url.endsWith('/read'))return new Response(null,{status:204});
  if(url.includes('/messages'))return Response.json(Array.from({length:40},(_,i)=>({id:'88888888-8888-4888-8888-'+String(i+1).padStart(12,'0'),conversationId:url.split('/chats/')[1].split('/')[0],senderId:user,body:'A preserved conversation message '+(40-i),createdAt:new Date(Date.UTC(2026,10,17,8,40-i)).toISOString()})));
  if(url.includes('/chats/')&&url.endsWith('/members'))return Response.json([{id:user,fullName:'You',role:'OWNER'},{id:'66666666-6666-4666-8666-666666666666',fullName:'Taylor',role:'MEMBER'}]);
  if(url.includes('/projects'))return Response.json({items:[],nextCursor:null,totalCount:0});
  if(url.includes('/members'))return Response.json({items:[{id:user,fullName:'You',role:'OWNER'}],nextCursor:null,totalCount:1,memberCount:1,ownerCount:1,q:''});
  if(url.includes('browse=true'))return Response.json([{...channel,joined:window.general,canManage:window.general}]);
  return Response.json([dm,...Array.from({length:25},(_,i)=>({...dm,id:'99999999-9999-4999-8999-'+String(i+1).padStart(12,'0'),displayName:'Workspace colleague '+(i+1)})),...(window.general?[channel]:[]),...(window.created?[window.created]:[])]);
 };
 createRoot(document.getElementById('root')).render(<div className="dashboard dashboard--workspace dashboard--messages"><aside className="dashboard-sidebar">Workspace navigation</aside><div className="dashboard-workspace"><header className="dashboard-topbar"><span>Workspace / Messages</span><button>Notifications</button></header><main className="dashboard-main"><div className="mobile-workspace"><label htmlFor="layout-workspace">Workspace</label><select id="layout-workspace"><option>Test workspace</option></select></div><div className="workspace-route-body workspace-route-body--messages"><MessagesPanel organization={{id:org,name:'Test workspace',slug:'test',membershipRole:'OWNER'}} currentUserId={user}/></div></main></div></div>);
 `);
 await until(()=>evaluate('document.querySelectorAll(".messages-actions button").length===2'),'toolbar missing');
 assert.equal(await evaluate('!!document.querySelector(".messages-directory .messages-actions")'),true);
 assert.equal(await evaluate('document.querySelectorAll(".messages-page-heading h1").length'),1);
 assert.equal(await evaluate('!!document.querySelector(".messages-channel-menu summary svg[aria-hidden=true]")'),true);
 await until(()=>evaluate('document.querySelector(".messaging-connection").textContent==="Connected"'),'connected status missing');
 await clickButton(evaluate,'Browse channels');await until(()=>evaluate('document.querySelector(".messages-directory").textContent.includes("General")'),'browse failed');
 assert.equal(await evaluate('[...document.querySelectorAll(".messages-actions button")].find(b=>b.textContent==="Browse channels").getAttribute("aria-pressed")'),'true');
 await clickButton(evaluate,'My conversations');await until(()=>evaluate('document.querySelector(".messages-directory").textContent.includes("Taylor")'),'my conversations failed');
 await evaluate('document.querySelector(".messages-channel-menu summary").click()');await clickButton(evaluate,'Create channel');await until(()=>evaluate('!!document.querySelector("dialog input[name=name]")'),'create dialog absent');
 await evaluate('document.querySelector("dialog input[name=name]").focus()');await command('Input.insertText',{text:'Design room'});
 await evaluate('[...document.querySelectorAll("dialog button")].find(b=>b.textContent.trim()==="Create channel").click()');
 await until(()=>evaluate('document.querySelector(".messages-thread h3")?.textContent==="Design room"'),'channel creation action failed');
 await evaluate('document.querySelector(".messages-channel-menu summary").click()');await clickButton(evaluate,'Open General');await until(()=>evaluate('document.querySelector(".messages-thread h3")?.textContent==="General"'),'general action failed');
 await until(()=>evaluate('document.querySelectorAll(".message-bubble").length===40'),'history did not fill');
 await evaluate('document.querySelector(".message-bubble details summary").click()');
 await clickButton(evaluate,'Reply');
 await command('Input.insertText',{text:'@Tay'});
 await clickButton(evaluate,'Taylor',{prefix:true});
 await until(()=>evaluate('document.querySelector(".messages-composer").textContent.includes("Mentioning: Taylor")'),'mention was not selected');
 await clickButton(evaluate,'Cancel');
 assert.equal(await evaluate('document.querySelector(".messages-composer").textContent.includes("Mentioning: Taylor")'),false);
 await until(()=>evaluate('document.activeElement.tagName==="TEXTAREA"'),'cancel did not return focus to the composer');
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".messages-history")).overflowY'),'auto');
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".messages-directory")).overflowY'),'auto');
 const sidebarTop=await evaluate('document.querySelector(".messages-directory").scrollTop');await evaluate('document.querySelector(".messages-history").scrollTop=0');assert.equal(await evaluate('document.querySelector(".messages-directory").scrollTop'),sidebarTop);
 const before=await evaluate('window.calls.filter(c=>c.url.includes("/messages")).length');await clickButton(evaluate,'Refresh');await until(()=>evaluate('window.calls.filter(c=>c.url.includes("/messages")).length>'+before),'global refresh did not refresh history');
 assert.equal(await evaluate('document.querySelectorAll(".messages-refresh").length'),1);
 await evaluate('window.stream.onerror()');await until(()=>evaluate('document.querySelector(".messaging-connection").textContent==="Reconnecting"'),'reconnecting status absent');
 await evaluate('Object.defineProperty(navigator,"onLine",{value:false,configurable:true});window.dispatchEvent(new Event("offline"))');await until(()=>evaluate('document.querySelector(".messaging-connection").textContent==="Disconnected"'),'offline status absent');
 await evaluate('Object.defineProperty(navigator,"onLine",{value:true,configurable:true});window.dispatchEvent(new Event("online"));window.stream.onopen()');await until(()=>evaluate('document.querySelector(".messaging-connection").textContent==="Connected"'),'recovery status absent');
 if(process.env.PF_MESSAGES_SCREENSHOT_DIR){await command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await mkdir(process.env.PF_MESSAGES_SCREENSHOT_DIR,{recursive:true});const shot=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.PF_MESSAGES_SCREENSHOT_DIR,'messages-dark.png'),Buffer.from(shot.data,'base64'));}
 for(const [width,height] of [[1280,900],[820,640],[375,600],[320,480]]){await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<760});assert.ok(await evaluate('document.documentElement.scrollWidth<='+width),'horizontal overflow at '+width);assert.ok(await evaluate('document.querySelector(".messages-compose-actions button").getBoundingClientRect().bottom<=innerHeight+1'),'composer below viewport at '+width);assert.ok(await evaluate('document.documentElement.scrollHeight<=innerHeight+1'),'page scroll instead of internal scroll at '+width);assert.ok(await evaluate('document.querySelector(".messages-history").clientHeight>20'),'history collapsed at '+width);}
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".messages-directory")).display'),'none');
 await evaluate('document.querySelector(".messages-thread .messages-mobile-back").click()');await until(()=>evaluate('getComputedStyle(document.querySelector(".messages-directory")).display!=="none"'),'mobile back failed');
 await until(()=>evaluate('document.activeElement.getAttribute("aria-pressed")==="true"&&!!document.activeElement.closest(".messages-conversation-list")'),'back navigation focus not restored');
 await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,text:'\r',unmodifiedText:'\r'});await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
 await until(()=>evaluate('getComputedStyle(document.querySelector(".messages-directory")).display==="none"'),'keyboard conversation selection failed');
 await until(()=>evaluate('document.activeElement.tagName==="H3"'),'conversation heading did not receive focus');
 await evaluate('document.documentElement.dataset.theme="light"');assert.ok(await evaluate('(()=>{const e=document.querySelector(".messages-refresh"),s=getComputedStyle(e),c=document.createElement("canvas"),x=c.getContext("2d");c.width=c.height=1;const lum=v=>{x.fillStyle=v;x.fillRect(0,0,1,1);const rgb=[...x.getImageData(0,0,1,1).data].slice(0,3).map(n=>{const a=n/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722};const a=lum(s.color),b=lum(s.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)})()')>=4.5,'refresh label contrast after theme change');if(process.env.PF_MESSAGES_SCREENSHOT_DIR){const shot=await command('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.PF_MESSAGES_SCREENSHOT_DIR,'messages-light-mobile.png'),Buffer.from(shot.data,'base64'));}assert.notEqual(await evaluate('getComputedStyle(document.querySelector("textarea")).color'),await evaluate('getComputedStyle(document.querySelector("textarea")).backgroundColor'));
});
