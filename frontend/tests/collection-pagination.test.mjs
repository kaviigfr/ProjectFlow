import assert from 'node:assert/strict';
import {test} from 'node:test';
import {collectionQuery,parseCollection,parseMemberPage,parseOrganization} from '../src/lib/collection-pagination.ts';
import {proxyOrganizations} from '../src/lib/organization-proxy.ts';
import {proxyProjects} from '../src/lib/project-proxy.ts';
import {proxyTasks} from '../src/lib/task-proxy.ts';
import {proxyTeam} from '../src/lib/team-proxy.ts';
import {collectionPage,memberPage} from './fixtures/collection-pages.mjs';
const org='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222';
const organization={id:org,name:'Workspace',slug:'workspace',membershipRole:'OWNER'};
const member={id:user,fullName:'Selected member',role:'MEMBER'};
test('collection contract accepts bounded pages and strict opt-in search',()=>{
 for(const q of ['','limit=1','limit=20','limit=50','cursor=AQAB','q=Selected'])assert.ok(collectionQuery(new URLSearchParams(q),true));
 for(const q of ['limit=0','limit=51','limit=01','limit=-1','limit=','limit=20&limit=20','cursor=','cursor=A=','cursor='+ 'A'.repeat(1025),'offset=20','sort=name','q='+ 'a'.repeat(101),'q=%00'])assert.equal(collectionQuery(new URLSearchParams(q),true),null,q);
 assert.equal(collectionQuery(new URLSearchParams('q=person')),null);
 assert.deepEqual(parseCollection(collectionPage([organization]),parseOrganization),collectionPage([organization]));
 for(const raw of [[organization],{...collectionPage([]),nextCursor:'AQAB'},{...collectionPage([organization]),totalCount:0},{...collectionPage([]),totalCount:1.1},collectionPage(Array(51).fill(organization))])assert.equal(parseCollection(raw,parseOrganization),null);
});
test('member pages preserve authoritative global counts independently of filtered loaded rows',()=>{
 const page={...memberPage([member]),memberCount:61,ownerCount:2,totalCount:30,q:'selected',nextCursor:'AQAB'};
 assert.deepEqual(parseMemberPage({...page,privateToken:'secret'}),page);
 assert.equal(parseMemberPage({...page,ownerCount:62}),null);
 assert.equal(parseMemberPage({...page,totalCount:62}),null);
});
test('organizations proxy forwards bounded queries privately and single off-page lookups with identity verification',async()=>{
 const calls=[];const deps={verifiedSession:async()=>({accessToken:'fixture-jwt'}),apiUrl:'http://backend',fetch:async(url,opts)=>{calls.push({url,opts});return Response.json(url.includes(org)?organization:collectionPage([organization]));}};
 const request=new Request('http://app/api/organizations?limit=1&cursor=AQAB');
 assert.equal((await proxyOrganizations(request,undefined,deps)).status,200);
 assert.equal(calls[0].url,'http://backend/api/v1/organizations?limit=1&cursor=AQAB');assert.equal(calls[0].opts.cache,'no-store');assert.equal(calls[0].opts.redirect,'error');
 assert.deepEqual(await(await proxyOrganizations(new Request('http://app/api/organizations/'+org),org,deps)).json(),organization);
 assert.equal((await proxyOrganizations(request,org,deps)).status,400);
 assert.equal((await proxyOrganizations(new Request('http://app/api/organizations'),undefined,{...deps,verifiedSession:async()=>null})).status,401);
 assert.equal((await proxyOrganizations(new Request('http://app/api/organizations'),org,{...deps,fetch:async()=>Response.json({...organization,id:user})})).status,502);
});
test('project, member and invitation proxies reject malformed collection parameters before contacting backend',async()=>{
 let calls=0;const deps={verifiedSession:async()=>({user:{id:user},accessToken:'fixture-jwt'}),apiUrl:'http://backend',siteUrl:'http://app',development:false,fetch:async()=>{calls++;return Response.json({});}};
 for(const query of ['limit=51','cursor=','limit=1&limit=2','sort=name']) {
  const req=new Request('http://app/api/list?'+query);
  for(const response of [await proxyProjects(req,{organizationId:org},deps),await proxyTasks(req,{organizationId:org,members:true},deps),await proxyTeam(req,{organizationId:org},deps)])assert.equal(response.status,400);
 }
 assert.equal(calls,0);
});
test('member search query and off-page identity endpoint preserve server-side JWT and allowlisted fields',async()=>{
 const calls=[];const deps={verifiedSession:async()=>({user:{id:user},accessToken:'fixture-jwt'}),apiUrl:'http://backend',siteUrl:'http://app',development:false,fetch:async(url,options)=>{calls.push({url,options});return Response.json(url.includes('/members/'+user)?{...member,email:'private'}:{...memberPage([member]),q:'selected'});}};
 const response=await proxyTasks(new Request('http://app/api/list?q=selected&limit=1'),{organizationId:org,members:true},deps);
 assert.equal(response.status,200);assert.ok(calls[0].url.endsWith('/members?q=selected&limit=1'));
 assert.deepEqual(await(await proxyTeam(new Request('http://app/api/member'),{organizationId:org,memberId:user},deps)).json(),member);
 assert.equal(calls[1].options.headers.Authorization,'Bearer fixture-jwt');assert.equal(calls[1].options.cache,'no-store');
});
