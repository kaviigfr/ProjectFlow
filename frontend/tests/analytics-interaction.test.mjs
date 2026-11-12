import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import { taskPageFixture } from "./fixtures/task-pages.mjs";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserFixture,chromeAvailable,until,pause} from './helpers/browser.mjs';
import {org,project,overview,sprints,workload,emptyOverview,emptySprints,emptyWorkload} from './fixtures/analytics.mjs';
test('analytics renders live metrics, accessible trends and workload across themes, loading, errors and scope changes',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {ProjectAnalytics} from '@/components/project-analytics';
 const values=${JSON.stringify({overview,sprints,workload})},empty=${JSON.stringify({overview:emptyOverview,sprints:emptySprints,workload:emptyWorkload})};
 window.mode='normal';window.calls=[];window.pending=[];
 window.fetch=async(url,options)=>{window.calls.push({url,cache:options.cache});const org=url.split('/')[3],project=url.split('/')[5],kind=url.split('/').at(-1),mode=window.mode;
 if(mode==='defer')return new Promise(resolve=>window.pending.push(()=>resolve(Response.json({...values[kind],organizationId:org,projectId:project}))));
 if(typeof mode==='number')return Response.json({error:'safe'},{status:mode});
 const data=mode==='empty'?empty[kind]:values[kind];return Response.json({...data,organizationId:org,projectId:mode==='mismatch'?'99999999-9999-4999-8999-999999999999':project});};
 ${taskPageFixture}
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));window.show=(org='${org}',project='${project}')=>root.render(<div className="dashboard"><main style={{minWidth:0,padding:20}}><ProjectAnalytics organizationId={org} projectId={project} projectName={project==='${project}'?'Project Alpha':'Project Beta'}/></main></div>);window.show();
 `);
 const text=()=>evaluate('document.body.textContent');
 const click=async label=>{await until(()=>evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent===${JSON.stringify(label)}&&!b.disabled)`),'missing button '+label);await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`)};
 await until(()=>evaluate('!!document.querySelector(".analytics-metrics")'),'analytics missing');
 for(const label of ['Total tasks','40%','13 points','Needs attention','8 completed points / sprint','2 / 3 tasks completed','Scope points','Completed points','Member','5 points','not employee productivity rankings'])assert.ok((await text()).includes(label),label);
 assert.equal(await evaluate('document.querySelectorAll("table caption").length'),2);assert.equal(await evaluate('document.querySelectorAll("progress[aria-label]").length'),2);
 const colors=[];for(const theme of ['dark','light']) {await evaluate(`document.documentElement.dataset.theme='${theme}'`);colors.push(await evaluate('getComputedStyle(document.querySelector(".analytics-metrics dd")).color'));assert.ok(await evaluate('getComputedStyle(document.querySelector(".analytics-track")).backgroundColor!=="rgba(0, 0, 0, 0)"'));}assert.notEqual(colors[0],colors[1]);
 await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.querySelector(".analytics-view").getBoundingClientRect().width<=390'));
 await evaluate('window.mode="defer"');await click('Refresh analytics');await until(()=>evaluate('document.body.textContent.includes("Loading project analytics")'),'loading missing');assert.equal(await evaluate('document.querySelectorAll(".analytics-metrics").length'),0);await until(()=>evaluate('window.pending.length===3'),'requests missing');
 await evaluate(`window.mode='empty';window.show('${project}','${org}')`);await until(()=>evaluate('document.body.textContent.includes("No tasks yet")'),'empty missing');assert.ok((await text()).includes('No completed sprints yet'));assert.ok((await text()).includes('No assigned tasks'));assert.ok((await text()).includes('No estimates'));
 await evaluate('window.pending.forEach(resolve=>resolve())');await pause(100);assert.ok((await text()).includes('No tasks yet'));assert.ok((await text()).includes('Project Beta'));
 for(const [mode,label] of [[401,'Sign in again'],[404,'no longer have access'],[500,'could not be loaded'],['mismatch','could not be loaded']]) {await evaluate(`window.mode=${JSON.stringify(mode)}`);await click('Refresh analytics');await until(()=>evaluate('!!document.querySelector("[role=alert]")'),'error missing');assert.ok((await text()).includes(label));assert.equal(await evaluate('document.querySelectorAll(".analytics-metrics").length'),0);}
 await evaluate('window.mode="normal"');await click('Try again');await until(()=>evaluate('!!document.querySelector(".analytics-metrics")'),'retry failed');assert.ok(await evaluate('window.calls.every(c=>c.cache==="no-store")'));
});

test('project dashboard navigation opens analytics and returns to the existing Kanban',{skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {ProjectsPanel} from '@/components/projects-panel';
 const values=${JSON.stringify({overview,sprints,workload})},org='${org}',project='${project}',at='2026-11-12T00:00:00Z';
 const p={id:project,organizationId:org,name:'Project Alpha',description:null,status:'ACTIVE',createdBy:'44444444-4444-4444-8444-444444444444',createdAt:at,updatedAt:at};
 window.fetch=async(url)=>{if(url.includes('/analytics/'))return Response.json(values[url.split('/').at(-1)]);if(url.endsWith('/projects'))return Response.json([p]);return Response.json([])};
 ${taskPageFixture}
 ${collectionPageFixture}
 createRoot(document.getElementById('root')).render(<div className="dashboard"><main style={{width:'100%',padding:20}}><ProjectsPanel organization={{id:org,name:'Workspace',slug:'workspace',membershipRole:'MEMBER'}} initialProjectId={project}/></main></div>);
 `);
 await until(()=>evaluate('document.querySelectorAll(".kanban-column").length===5'),'Kanban missing');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Analytics').click()`);
 await until(()=>evaluate('!!document.querySelector(".analytics-metrics")'),'Analytics navigation failed');
 assert.equal(await evaluate('document.querySelector(".project-view-nav [aria-current]").textContent'),'Analytics');
 assert.equal(await evaluate('document.querySelectorAll(".kanban-column").length'),0);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Board').click()`);
 await until(()=>evaluate('document.querySelectorAll(".kanban-column").length===5'),'Board navigation failed');
});
