import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseOverview,parseSprintAnalytics,parseWorkload} from '../src/lib/analytics.ts';
import {proxyAnalytics} from '../src/lib/analytics-proxy.ts';
import {org,project,overview,sprints,workload,emptyOverview,emptySprints,emptyWorkload} from './fixtures/analytics.mjs';
const request=(method='GET',query='')=>new Request('http://localhost:3000/api/analytics'+query,{method});
const scope={organizationId:org,projectId:project,kind:'overview'};
function deps(data,status=200,extra={}){const calls=[];return{calls,verifiedSession:async()=>({accessToken:'test-server-token'}),fetch:async(url,options)=>{calls.push({url,options});return Response.json(data,{status})},apiUrl:'http://backend',...extra};}
test('analytics DTOs allowlist fields and preserve missing estimates versus zero',()=>{
 for(const [parse,value] of [[parseOverview,overview],[parseSprintAnalytics,sprints],[parseWorkload,workload],[parseOverview,emptyOverview],[parseSprintAnalytics,emptySprints],[parseWorkload,emptyWorkload]]) {
  assert.deepEqual(parse({...value,privateEmail:'private'},org,project),value);assert.equal(parse(value,project,org),null);
 }
 const zero={...sprints,recentSprints:sprints.recentSprints.map(s=>({...s,completedStoryPoints:0})),averageVelocity:0};assert.equal(parseSprintAnalytics(zero,org,project).averageVelocity,0);
 const missing={...sprints,recentSprints:sprints.recentSprints.map(s=>({...s,scopeStoryPoints:null,completedStoryPoints:null})),averageVelocity:null,velocitySampleSize:0};assert.equal(parseSprintAnalytics(missing,org,project).averageVelocity,null);
 const member={...workload.members[0],email:'secret'};assert.equal('email' in parseWorkload({...workload,members:[member]},org,project).members[0],false);
});
test('invalid aggregates, duplicate members, impossible counts and velocities fail closed',()=>{
 for(const patch of [{totalTasks:-1},{completedTasks:6},{completionPercentage:41},{totalStoryPoints:NaN},{estimatedTasks:0},{inProgressTasks:99},{overdueTasks:4},{asOfDate:'bad'}])assert.equal(parseOverview({...overview,...patch},org,project),null);
 for(const patch of [{averageVelocity:99},{velocitySampleSize:0},{completedSprints:7},{recentSprints:[...sprints.recentSprints,...sprints.recentSprints]},{activeSprint:{...sprints.activeSprint,id:sprints.recentSprints[0].id}}])assert.equal(parseSprintAnalytics({...sprints,...patch},org,project),null);
 assert.equal(parseWorkload({...workload,members:[...workload.members,...workload.members]},org,project),null);
 assert.equal(parseWorkload({...workload,members:[{...workload.members[0],remainingStoryPoints:null}]},org,project),null);
});
test('analytics proxies forward server JWT and return scoped private allowlisted responses',async()=>{
 for(const [kind,value] of [['overview',overview],['sprints',sprints],['workload',workload]]) {
  const d=deps({...value,secret:'do not expose'}),r=await proxyAnalytics(request(),{...scope,kind},d);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),value);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('referrer-policy'),'no-referrer');
  assert.equal(d.calls[0].url,`http://backend/api/v1/organizations/${org}/projects/${project}/analytics/${kind}`);const opts=d.calls[0].options;assert.equal(opts.headers.Authorization,'Bearer test-server-token');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.ok(opts.signal instanceof AbortSignal);
 }
});
test('bad scope, extra queries, unsupported writes and expired auth never reach upstream',async()=>{
 for(const [r,s,extra,expected] of [[request(),{...scope,projectId:'../other'},{},400],[request('GET','?organizationId=other'),scope,{},400],[request('POST'),scope,{},405],[request(),scope,{verifiedSession:async()=>null},401],[request(),{...scope,kind:'constructor'},{},400]]) {const d=deps(overview,200,extra);assert.equal((await proxyAnalytics(r,s,d)).status,expected);assert.equal(d.calls.length,0)}
});
test('cross-project responses, malformed bodies, upstream errors and redirects are safely rejected',async()=>{
 for(const [data,status,expected] of [[{...overview,projectId:org},200,502],[{...overview,organizationId:project},200,502],[{},200,502],[{token:'private error'},500,502],[{},302,502],[{},401,401],[{},403,403],[{},404,404]]) {
  const r=await proxyAnalytics(request(),scope,deps(data,status));assert.equal(r.status,expected);assert.ok(!(await r.text()).includes('private error'));
 }
 assert.equal((await proxyAnalytics(request(),scope,deps({},200,{fetch:async()=>{throw Error('private')}}))).status,502);
});
