import { collectionPage } from "./fixtures/collection-pages.mjs";
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { proxyTeam } from '../src/lib/team-proxy.ts';
import { acceptInvitation } from '../src/lib/accept-invitation.ts';
import { captureInvitationScript, invitationDestination } from '../src/lib/invitation-flow.ts';
import { invitationState, parseInvitation, validInviteToken } from '../src/lib/team.ts';
const org='11111111-1111-4111-8111-111111111111', id='22222222-2222-4222-8222-222222222222', user='33333333-3333-4333-8333-333333333333';
const invitation={id,organizationId:org,email:'invitee@example.test',role:'MEMBER',createdAt:'2026-01-01T00:00:00Z',expiresAt:'2099-01-08T00:00:00Z',acceptedAt:null,revokedAt:null};
const token='a'.repeat(43), link='http://localhost:3000/invitations/accept#token='+token;
const request=(method='GET',body,headers={})=>new Request('http://localhost:3000/api/team',{method,headers:{origin:'http://localhost:3000','content-type':'application/json',...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
function deps(response,status=200,extra={}){const calls=[];return {calls,verifiedSession:async()=>({user:{id:user},accessToken:'server-jwt'}),fetch:async(url,options)=>{calls.push({url,options});return new Response(status===204?null:JSON.stringify(response),{status})},apiUrl:'http://backend',siteUrl:'http://localhost:3000',development:false,...extra};}
test('invitation state and allowlisted parsing omit hashes, identities and tokens',()=>{
 const parsed=parseInvitation({...invitation,tokenHash:'secret',createdBy:user,token},org);
 assert.deepEqual(parsed,invitation);assert.equal(parseInvitation(invitation,id),null);
 assert.equal(invitationState(invitation),'Pending');assert.equal(invitationState({...invitation,expiresAt:'2020-01-01'}),'Expired');
 assert.equal(invitationState({...invitation,acceptedAt:'2026-01-02'}),'Accepted');assert.equal(invitationState({...invitation,revokedAt:'2026-01-02'}),'Revoked');
 for(const value of ['',null,'a'.repeat(42),'<script>'])assert.equal(validInviteToken(value),false);
});
test('list and create use verified JWT, normalized email, scoped URL, no redirects or cache',async()=>{
 const d=deps(collectionPage([invitation]));const r=await proxyTeam(request(),{organizationId:org},d);assert.equal(r.status,200);assert.deepEqual(await r.json(),collectionPage([invitation]));
 assert.equal(d.calls[0].url,`http://backend/api/v1/organizations/${org}/invitations`);assert.equal(d.calls[0].options.headers.Authorization,'Bearer server-jwt');assert.equal(d.calls[0].options.cache,'no-store');assert.equal(d.calls[0].options.redirect,'error');
 const c=deps({invitation,developmentLink:link,token},201);const created=await proxyTeam(request('POST',{email:' INVITEE@example.test ',role:'MEMBER'}),{organizationId:org},c);
 assert.deepEqual(JSON.parse(c.calls[0].options.body),{email:'invitee@example.test',role:'MEMBER'});assert.deepEqual(await created.json(),{invitation,developmentLink:null});
});
test('development link is exposed only in development and only for configured site',async()=>{
 for(const [development,developmentLink,expected] of [[false,link,null],[true,link,link],[true,'https://evil.example/invitations/accept#token='+token,null],[true,'http://localhost:3000/other#token='+token,null]]){
  const d=deps({invitation,developmentLink},201,{development});const r=await proxyTeam(request('POST',{email:'invitee@example.test',role:'MEMBER'}),{organizationId:org},d);assert.equal((await r.json()).developmentLink,expected);
 }
});
test('member mutations and revocation forward only scoped fields',async()=>{
 const d=deps({id:user,fullName:'Member',role:'ADMIN',email:'private'});const r=await proxyTeam(request('PATCH',{role:'ADMIN'}),{organizationId:org,memberId:user},d);
 assert.deepEqual(await r.json(),{id:user,fullName:'Member',role:'ADMIN'});assert.deepEqual(JSON.parse(d.calls[0].options.body),{role:'ADMIN'});
 for(const scope of [{organizationId:org,memberId:user},{organizationId:org,invitationId:id}]){const d=deps(null,204);assert.equal((await proxyTeam(request('DELETE'),scope,d)).status,204);assert.equal(d.calls[0].options.body,undefined)}
});
test('CSRF, missing sessions, path injection, privileged bodies and role forgery fail before upstream',async()=>{
 const cases=[[request('POST',{email:'a@example.test',role:'OWNER'}),{organizationId:org},{}],[request('POST',{email:'a@example.test',role:'MEMBER',createdBy:user}),{organizationId:org},{}],[request('PATCH',{role:'ADMIN',userId:id}),{organizationId:org,memberId:user},{}],[request(),{organizationId:'../admin'},{}],[request('DELETE',undefined,{origin:'https://evil.example'}),{organizationId:org,memberId:user},{}],[request(),{organizationId:org},{verifiedSession:async()=>null}]];
 for(const [r,s,e] of cases){const d=deps([],200,e);assert.ok((await proxyTeam(r,s,d)).status>=400);assert.equal(d.calls.length,0)}
});
test('cross-tenant and mismatched member responses fail closed',async()=>{
 for(const [raw,scope]of [[[ {...invitation,organizationId:id}],{organizationId:org}],[{id,fullName:'Other',role:'MEMBER'},{organizationId:org,memberId:user}]]){
  assert.equal((await proxyTeam(request(scope.memberId?'PATCH':'GET',scope.memberId?{role:'MEMBER'}:undefined),scope,deps(raw))).status,502);
 }
});
test('safe backend errors preserve expiry, used, permissions and last-owner states without diagnostics',async()=>{
 for(const [status,code] of [[410,'INVITATION_UNAVAILABLE'],[409,'INVITATION_USED'],[403,'TEAM_FORBIDDEN'],[409,'LAST_OWNER'],[503,'INVITATION_DELIVERY_UNAVAILABLE']]){
  const r=await proxyTeam(request(),{organizationId:org},deps({code,message:'secret '+token},status));assert.equal(r.status,status);assert.equal((await r.clone().json()).code,code);assert.ok(!(await r.text()).includes(token));
 }
});
test('acceptance uses only HttpOnly token and verified session; ignores user-supplied identity/role/token',async()=>{
 const d=deps({organizationId:org,token,private:'secret'},200,{token});const r=await acceptInvitation(request('POST',{token:'forged',role:'OWNER',userId:id}),d);
 assert.deepEqual(await r.json(),{organizationId:org});assert.deepEqual(JSON.parse(d.calls[0].options.body),{token});assert.equal(d.calls[0].options.headers.Authorization,'Bearer server-jwt');
});
test('acceptance rejects missing context, expired auth and cross-origin requests without upstream',async()=>{
 for(const extra of [{token:undefined},{token,verifiedSession:async()=>null}]){const d=deps({},200,extra);assert.ok((await acceptInvitation(request('POST'),d)).status>=400);assert.equal(d.calls.length,0)}
 const d=deps({},200,{token});assert.equal((await acceptInvitation(request('POST',undefined,{origin:'https://evil.example'}),d)).status,403);assert.equal(d.calls.length,0);
});
test('acceptance has safe actionable error codes and never automatically retries',async()=>{
 const d=deps({code:'INVITATION_EMAIL_MISMATCH',message:'secret'},403,{token});const r=await acceptInvitation(request('POST'),d);assert.equal(r.status,403);assert.equal((await r.json()).code,'INVITATION_EMAIL_MISMATCH');assert.equal(d.calls.length,1);
 const n=deps({},200,{token,fetch:async()=>{throw Error('secret '+token)}});assert.equal((await acceptInvitation(request('POST'),n)).status,502);
});
test('fragment capture strips history before POST and never places token in a URL or global',async()=>{
 const events=[],window={};
 vm.runInNewContext(captureInvitationScript,{window,location:{hash:'#token='+token},history:{replaceState:(...a)=>events.push(['history',...a])},URLSearchParams,fetch:async(url,options)=>{events.push(['fetch',url,options]);return {ok:true}}});
 assert.equal(await window.__projectflowInvitationCapture,true);assert.equal(events[0][0],'history');assert.equal(events[0][3],'/invitations/accept');assert.equal(events[1][1],'/api/invitations/context');assert.deepEqual(JSON.parse(events[1][2].body),{token});assert.equal(Object.keys(window).length,1);
});
test('login and registration continuation is a fixed local allowlist',()=>{
 assert.equal(invitationDestination('invitation'),'/invitations/accept');for(const value of ['https://evil.example','//evil.example','/admin',null])assert.equal(invitationDestination(value),'/dashboard');
});

test('malformed fragments clear history and block stale invitation continuation',async()=>{
 const window={},events=[];
 vm.runInNewContext(captureInvitationScript,{window,location:{hash:'#token=bad'},history:{replaceState:(...a)=>events.push(a)},URLSearchParams,Promise,fetch:()=>{throw Error('must not fetch')}});
 assert.equal(await window.__projectflowInvitationCapture,false);assert.equal(events[0][2],'/invitations/accept');
});
