import { collectionPageFixture } from "./fixtures/collection-pages.mjs";
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserFixture,chromeAvailable,until,clickButton } from './helpers/browser.mjs';
test('Team invite, confirmations, roles, revocation, theme inheritance and organization resets', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate,command}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {TeamPanel} from '@/components/team-panel';
 const org='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222',member='33333333-3333-4333-8333-333333333333';
 window.writes=[];window.mode='OWNER';window.invites=[];window.members=[{id:owner,fullName:'Owner',role:'OWNER'},{id:member,fullName:'Member',role:'MEMBER'}];
 window.fetch=async(url,options={})=>{const method=options.method||'GET';if(method!=='GET'){window.writes.push({url,method,body:options.body?JSON.parse(options.body):null});
 if(method==='POST'){const data={id:'44444444-4444-4444-8444-444444444444',organizationId:org,...JSON.parse(options.body),createdAt:'2026-01-01T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',acceptedAt:null,revokedAt:null};window.invites=[data];return Response.json({invitation:data,developmentLink:null},{status:201})}
 if(method==='PATCH'){const role=JSON.parse(options.body).role;window.members=window.members.map(m=>m.id===member?{...m,role}:m);return Response.json(window.members[1])}
 if(url.includes('/invitations/'))window.invites=[];else window.members=window.members.filter(m=>m.id!==member);return new Response(null,{status:204});}
 return Response.json(url.endsWith('/members')?window.members:window.invites)};
 ${collectionPageFixture}
 const pagedFetch=window.fetch;window.holdInvitations=false;window.releaseInvitations=null;
 window.fetch=(url,options={})=>{
  if(window.holdInvitations&&(options.method||'GET')==='GET'&&new URL(url,location.origin).pathname.endsWith('/invitations'))
   return new Promise(resolve=>{window.releaseInvitations=()=>{window.holdInvitations=false;resolve(pagedFetch(url,options));};});
  return pagedFetch(url,options);
 };
 const root=createRoot(document.getElementById('root'));window.renderTeam=(role='OWNER',id=org)=>{window.mode=role;root.render(<div className="dashboard"><main style={{width:'100%',padding:20}}><TeamPanel key={id+role} organization={{id,name:'Test team',slug:'test',membershipRole:role}} currentUserId={owner}/></main></div>)};window.renderTeam();
 `);
 const click=label=>clickButton(evaluate,label);
 await until(()=>evaluate('document.body.textContent.includes("Last owner")'),'members missing');
 assert.equal(await evaluate('document.querySelectorAll(".team-list .team-row-actions button").length'),3);
 await evaluate(`(()=>{const e=document.querySelector('#invite-email');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'new@example.test');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await click('Create invitation');await until(()=>evaluate('window.writes.length===1'),'invite not sent');
 assert.deepEqual(await evaluate('window.writes[0].body'),{email:'new@example.test',role:'MEMBER'});
 await until(()=>evaluate('document.body.textContent.includes("new@example.test")'),'invitation missing');
 assert.ok(await evaluate('document.body.textContent.includes("Invitation created and queued for delivery.")'));
 await clickButton(evaluate,'Revoke',{prefix:true});
 await until(()=>evaluate('!!document.querySelector("dialog[open]")'),'confirmation missing');await click('Cancel');assert.equal(await evaluate('window.writes.length'),1);
 await clickButton(evaluate,'Remove',{prefix:true});
 await until(()=>evaluate('!!document.querySelector("dialog[open]")'),'removal confirmation missing');
 await evaluate(`document.documentElement.dataset.theme='light'`);assert.equal(await evaluate('getComputedStyle(document.querySelector("dialog")).colorScheme'),'light');
 await evaluate(`document.documentElement.dataset.theme='dark'`);assert.equal(await evaluate('getComputedStyle(document.querySelector("dialog")).colorScheme'),'dark');
 await click('Cancel');
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Change role')&&b.textContent.includes('Member')).click()`);
 await until(()=>evaluate('!!document.querySelector("#member-role")'),'role dialog missing');
 await evaluate(`window.holdInvitations=true;document.querySelector('#member-role').value='ADMIN';document.querySelector('#member-role').dispatchEvent(new Event('change',{bubbles:true}))`);await click('Confirm');
 await until(()=>evaluate('window.writes.length===2'),'role not saved');assert.deepEqual(await evaluate('window.writes[1].body'),{role:'ADMIN'});
 // A dispatched PATCH is not a completed refresh: keep the invitation reload
 // pending so this regression exercises the exact missing-Revoke window from CI.
 await until(()=>evaluate('typeof window.releaseInvitations==="function"'),'invitation reload missing');
 assert.ok(await evaluate('document.body.textContent.includes("Loading invitations")'));
 assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.startsWith("Revoke"))'),false);
 await evaluate('window.releaseInvitations()');
 await until(()=>evaluate('[...document.querySelectorAll(".team-members li")].some(row=>row.textContent.includes("Member")&&row.textContent.includes("ADMIN"))'),'saved member role did not render');
 await clickButton(evaluate,'Revoke',{prefix:true});
 await until(()=>evaluate('!!document.querySelector("dialog[open]")'),'revoke confirmation missing');await click('Confirm');
 await until(()=>evaluate('window.writes.length===3'),'revoke not saved');assert.ok((await evaluate('window.writes[2].url')).includes('/invitations/'));
 await clickButton(evaluate,'Remove',{prefix:true});
 await until(()=>evaluate('!!document.querySelector("dialog[open]")'),'remove confirmation missing');await click('Confirm');
 await until(()=>evaluate('window.writes.length===4'),'remove not saved');assert.ok((await evaluate('window.writes[3].url')).includes('/members/'));
 await evaluate(`window.renderTeam('ADMIN')`);await until(()=>evaluate('!!document.querySelector("#invite-role")'),'admin view missing');
 assert.equal(await evaluate('document.querySelector("#invite-role").options.length'),1);
 assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Change role"))'),false);
 await evaluate(`window.renderTeam('MEMBER')`);await until(()=>evaluate('document.body.textContent.includes("Members can view")'),'member view missing');
 assert.equal(await evaluate('!!document.querySelector("#invite-email")'),false);assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Remove")||b.textContent.includes("Change role"))'),false);
 await evaluate(`window.renderTeam('OWNER','55555555-5555-4555-8555-555555555555')`);
 await until(()=>evaluate('!!document.querySelector("#invite-email")'),'organization reset failed');assert.equal(await evaluate('!!document.querySelector("dialog")'),false);
 await command('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});assert.ok(await evaluate('document.documentElement.scrollWidth<=375'));
});
test('acceptance shows sign-in continuation, verified-email errors, profile setup and explicit success', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {InvitationAcceptance} from '@/components/invitation-acceptance';
 window.signedIn=false;window.code='';window.writes=[];window.fetch=async(url,options={})=>{if(!options.method)return Response.json({hasInvitation:true,signedIn:window.signedIn,email:window.signedIn?'invitee@example.test':null});window.writes.push({url,body:options.body||null});if(url==='/api/users/me')return Response.json({id:'11111111-1111-4111-8111-111111111111'});return window.code?Response.json({code:window.code},{status:window.code==='PROFILE_NOT_FOUND'?404:403}):Response.json({organizationId:'11111111-1111-4111-8111-111111111111'})};
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));let version=0;window.showAccept=()=>root.render(<InvitationAcceptance key={++version}/>);window.showAccept();
 `);
 await until(()=>evaluate(`[...document.querySelectorAll('a')].some(a=>a.getAttribute('href')==='/login?next=invitation')`),'sign in continuation missing');
 assert.equal(await evaluate('window.writes.length'),0);
 await evaluate(`window.signedIn=true;window.code='INVITATION_EMAIL_MISMATCH';window.showAccept()`);
 await until(()=>evaluate('!!document.querySelector("button.primary-button")'),'accept missing');await evaluate(`document.querySelector('button.primary-button').click()`);
 await until(()=>evaluate('document.body.textContent.includes("verify that email")'),'email mismatch missing');
 await evaluate(`window.code='PROFILE_NOT_FOUND';window.showAccept()`);await until(()=>evaluate('!!document.querySelector("button.primary-button")'),'accept missing');await evaluate(`document.querySelector('button.primary-button').click()`);
 await until(()=>evaluate('!!document.querySelector("#invite-name")'),'profile setup missing');
 await evaluate(`window.code='';(()=>{const e=document.querySelector('#invite-name');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Invitee');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await evaluate(`document.querySelector('button.primary-button').click()`);
 await until(()=>evaluate('document.body.textContent.includes("Invitation accepted")'),'accept success missing');
 assert.equal(await evaluate('document.querySelector("a.primary-button").getAttribute("href")'),'/dashboard?view=team&organizationId=11111111-1111-4111-8111-111111111111');
 assert.equal(await evaluate('window.writes.some(w=>w.url.includes("token="))'),false);assert.equal(await evaluate('window.writes.find(w=>w.url==="/api/users/me").body'),JSON.stringify({fullName:'Invitee'}));
});

test('expired, used, already-member and unauthorized acceptance states are actionable', {skip:!chromeAvailable,timeout:60000},async t=>{
 const {evaluate}=await browserFixture(t,`
 import React from 'react';import {createRoot} from 'react-dom/client';import {InvitationAcceptance} from '@/components/invitation-acceptance';
 window.code='INVITATION_UNAVAILABLE';window.fetch=async(url,options={})=>!options.method?Response.json({hasInvitation:true,signedIn:true,email:'test@example.test'}):Response.json({code:window.code},{status:409});
 ${collectionPageFixture}
 const root=createRoot(document.getElementById('root'));let version=0;window.showAccept=()=>root.render(<InvitationAcceptance key={++version}/>);window.showAccept();
 `);
 await until(()=>evaluate('typeof window.showAccept==="function"'),'acceptance fixture not ready');
 for(const [code,text] of [['INVITATION_UNAVAILABLE','expired'],['INVITATION_USED','already been accepted'],['ALREADY_MEMBER','already a member'],['UNAUTHORIZED','Sign in to continue']]){
  await evaluate(`window.code=${JSON.stringify(code)};window.showAccept()`);
  await until(()=>evaluate('!!document.querySelector("button.primary-button")'),'accept missing');
  await evaluate(`document.querySelector('button.primary-button').click()`);
  await until(()=>evaluate(`document.body.textContent.includes(${JSON.stringify(text)})`),'terminal state missing');
  assert.equal(await evaluate('!!document.querySelector("button.primary-button")'),false);
 }
});
