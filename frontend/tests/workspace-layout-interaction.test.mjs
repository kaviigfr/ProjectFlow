import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until} from './helpers/browser.mjs';

test('workspace overview uses real scoped counts, responsive sections, theme tokens and reduced motion',{skip:!chromeAvailable,timeout:45000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import {WorkspaceHeader,WorkspaceSectionNavigation} from '@/components/workspace-layout';import {WorkspaceOverview} from '@/components/workspace-overview';
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',u='33333333-3333-4333-8333-333333333333';
 window.calls=[];window.fail=false;
 window.fetch=async(url,options={})=>{window.calls.push({url,method:options.method||'GET'});if(window.fail)return Response.json({},{status:503});const org=url.includes(a)?a:b;
  if(url.includes('/members'))return Response.json({items:[{id:u,fullName:'Workspace member',role:'OWNER'}],nextCursor:null,totalCount:1,memberCount:org===a?8:3,ownerCount:1,q:''});
  return Response.json({items:[{id:'55555555-5555-4555-8555-555555555555',organizationId:org,name:org===a?'First workspace project':'Second workspace project',description:'A real scoped project',status:'ACTIVE',createdBy:u,createdAt:'2026-11-21T08:00:00Z',updatedAt:'2026-11-21T08:00:00Z'}],nextCursor:null,totalCount:org===a?12:5});};
 function App(){const [org,setOrg]=useState(a),[revision,setRevision]=useState(0);return <div className="dashboard dashboard--workspace"><aside className="dashboard-sidebar">ProjectFlow navigation</aside><div className="dashboard-workspace"><header className="dashboard-topbar"><button onClick={()=>setOrg(o=>o===a?b:a)}>Switch workspace</button></header><main className="dashboard-main"><WorkspaceHeader title="Overview" context={org===a?'First workspace':'Second workspace'} actions={<button onClick={()=>setRevision(n=>n+1)}>Refresh workspace</button>}/><div className="workspace-route-body"><WorkspaceOverview organization={{id:org,name:org===a?'First workspace':'Second workspace',slug:'test',membershipRole:'OWNER'}} organizationCount={2} revision={revision}/><WorkspaceSectionNavigation items={[{id:'example-settings',label:'Example settings'}]}/><section id="example-settings"><h2>Settings section</h2></section></div></main></div></div>;}
 createRoot(document.getElementById('root')).render(<App/>);
 `,{headScript:'window.process={env:{}};window.addEventListener("error",e=>window.fixtureError=e.message);'});
 await until(()=>evaluate('document.querySelectorAll(".workspace-kpi strong")[0]?.textContent==="12"'),'project total missing').catch(async e=>{t.diagnostic(await evaluate('JSON.stringify({error:window.fixtureError,text:document.body.textContent.slice(0,500),calls:window.calls?.length})'));throw e;});
 assert.equal(await evaluate('document.querySelectorAll(".workspace-kpi strong")[1].textContent'),'8');
 await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Switch workspace").click()');
 await until(()=>evaluate('document.querySelectorAll(".workspace-kpi strong")[0]?.textContent==="5"'),'scope change missing');
 assert.equal(await evaluate('document.querySelectorAll(".workspace-kpi strong")[1].textContent'),'3');
 assert.equal(await evaluate('document.body.textContent.includes("First workspace project")'),false);
 assert.equal(await evaluate('window.calls.every(c=>c.method==="GET")'),true);
 for(const [width,height] of [[1280,900],[820,700],[375,700],[320,480]]){
  await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<760});
  assert.ok(await evaluate('document.documentElement.scrollWidth<='+width),'horizontal overflow at '+width);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".workspace-route-body")).overflowY'),'auto');
  assert.ok(await evaluate('document.documentElement.scrollHeight<=innerHeight+1'),'outer page scroll');
 }
 await evaluate('document.documentElement.dataset.theme="light"');const light=await evaluate('getComputedStyle(document.querySelector(".workspace-kpi")).backgroundColor');
 await evaluate('document.documentElement.dataset.theme="dark"');assert.notEqual(await evaluate('getComputedStyle(document.querySelector(".workspace-kpi")).backgroundColor'),light);
 await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".dashboard"),"::before").animationName'),'none');
 await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await evaluate('document.querySelector(".workspace-section-navigation a").focus()');assert.equal(await evaluate('getComputedStyle(document.activeElement).outlineStyle'),'solid');
 await evaluate('window.fail=true;[...document.querySelectorAll("button")].find(b=>b.textContent==="Refresh workspace").click()');
 await until(()=>evaluate('document.body.textContent.includes("Projects could not load")'),'error state absent');
 assert.equal(await evaluate('document.querySelectorAll(".workspace-kpi strong")[0].textContent'),'—');
});
