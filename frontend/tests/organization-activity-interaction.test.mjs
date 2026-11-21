import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,clickButton} from './helpers/browser.mjs';

test('organization feed filters, paginates, attributes actors and fences organization changes',{skip:!chromeAvailable,timeout:45000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {OrganizationActivityFeed} from '@/components/organization-activity-feed';
 const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',actor='33333333-3333-4333-8333-333333333333',task='44444444-4444-4444-8444-444444444444';
 const event={id:'TASK:'+task,organizationId:org,type:'STATUS_CHANGED',source:'TASK',actorId:actor,actorName:'Taylor',projectId:project,projectName:'Project',taskId:task,taskTitle:'Scoped task',sprintId:null,sprintName:null,createdAt:new Date(Date.now()-120000).toISOString()};
 window.calls=[];window.fail=false;window.hold=false;window.release=null;
 window.fetch=async(url)=>{window.calls.push(url);
  if(url.includes('/activity')){if(window.hold)return new Promise(resolve=>window.release=()=>resolve(Response.json({items:[event],nextCursor:null,totalCount:1})));if(window.fail)return Response.json({error:'hidden'},{status:503});if(!url.includes(org))return Response.json({items:[],nextCursor:null,totalCount:0});const q=new URL(url,location.origin).searchParams;if(q.get('type')&&q.get('type')!==event.type)return Response.json({items:[],nextCursor:null,totalCount:0});return Response.json({items:q.get('cursor')?[{...event,id:'TASK:55555555-5555-4555-8555-555555555555',actorId:null,actorName:null}]:[event],nextCursor:q.get('cursor')?null:'AAAA',totalCount:2});}
  if(url.includes('/members'))return Response.json({items:[{id:actor,fullName:'Taylor',role:'MEMBER'}],nextCursor:null,totalCount:1,memberCount:1,ownerCount:0,q:''});
  return Response.json({items:[{id:project,organizationId:org,name:'Project',description:null,status:'ACTIVE',createdBy:actor,createdAt:event.createdAt,updatedAt:event.createdAt}],nextCursor:null,totalCount:1});};
 const root=createRoot(document.getElementById('root'));window.renderFeed=id=>root.render(<div className="dashboard dashboard--workspace"><div className="dashboard-workspace"><header className="dashboard-topbar">Overview</header><main className="dashboard-main"><div className="workspace-route-body"><OrganizationActivityFeed organization={{id,name:'Workspace',slug:'test',membershipRole:'MEMBER'}} revision={0}/></div></main></div></div>);window.renderFeed(org);
 `);
 await until(()=>evaluate('document.querySelectorAll(".organization-activity-list li").length===1'),'feed missing');
 assert.ok(await evaluate('document.querySelector(".organization-activity-list").textContent.includes("Taylor")'));
 assert.ok(await evaluate('document.querySelector(".organization-activity-list a").href.includes("taskId=")'));
 await until(()=>evaluate('document.querySelector(".organization-activity-list time").textContent.includes("ago")'),'relative timestamp missing');
 assert.equal(await evaluate('[...document.querySelectorAll(".activity-filters option")].some(o=>o.value==="INVITATION_ACCEPTED")'),false);
 await clickButton(evaluate,'Load more activity');await until(()=>evaluate('document.querySelectorAll(".organization-activity-list li").length===2'),'page missing');assert.ok(await evaluate('document.body.textContent.includes("Unknown actor")'));
 await evaluate('(()=>{const s=document.querySelector(".activity-filters select");s.value="PROJECT_CREATED";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await until(()=>evaluate('document.body.textContent.includes("No recorded activity matches")'),'filter empty state missing');
 await evaluate('window.fail=true');await clickButton(evaluate,'Refresh activity');await until(()=>evaluate('document.body.textContent.includes("Unable to load activity")'),'error state absent');
 for(const width of [1280,375,320]){await command('Emulation.setDeviceMetricsOverride',{width,height:600,deviceScaleFactor:1,mobile:width<760});assert.ok(await evaluate('document.documentElement.scrollWidth<='+width));}
 await evaluate('document.documentElement.dataset.theme="light"');assert.notEqual(await evaluate('getComputedStyle(document.querySelector(".activity-filters select")).color'),await evaluate('getComputedStyle(document.querySelector(".activity-filters select")).backgroundColor'));
 await evaluate('window.fail=false;window.hold=true');await clickButton(evaluate,'Refresh activity');await until(()=>evaluate('typeof window.release==="function"'),'pending fetch absent');
 await evaluate('window.hold=false;window.renderFeed("66666666-6666-4666-8666-666666666666")');await until(()=>evaluate('document.body.textContent.includes("No recorded activity matches")'),'scope reset absent');await evaluate('window.release()');assert.equal(await evaluate('document.querySelectorAll(".organization-activity-list li").length'),0);
});
