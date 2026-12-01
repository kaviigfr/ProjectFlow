import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proxyMessaging} from '../src/lib/messaging-proxy.ts';
import {proxyMessagingStream} from '../src/lib/messaging-stream.ts';
import {parseMessage} from '../src/lib/chat.ts';
import {normalizeMemberSearch,conversationLabel,memberLabel,sameMessageGroup} from '../src/lib/messaging-ui.ts';
const org='11111111-1111-4111-8111-111111111111',chat='22222222-2222-4222-8222-222222222222',user='33333333-3333-4333-8333-333333333333',peer='44444444-4444-4444-8444-444444444444',id='55555555-5555-4555-8555-555555555555';
const message={id,conversationId:chat,senderId:user,body:'Hello',createdAt:'2026-11-17T08:00:00Z',senderName:'Taylor',editedAt:null,deletedAt:null,version:1,replyTo:null,replyBody:null,replySenderName:null,reactions:[],mentions:[]};
const request=(method='GET',body,query='',origin='https://app.example.test')=>new Request('https://app.example.test/api/chats'+query,{method,headers:{origin,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
function dependencies(data=message,status=200){const calls=[];return {calls,verifiedSession:async()=>({user:{id:user},accessToken:'synthetic-only-server-token'}),fetch:async(url,options)=>{calls.push({url,options});return status===204?new Response(null,{status}):Response.json(data,{status});},apiUrl:'https://backend.example.test',siteUrl:'https://app.example.test'};}
test('member labels normalize search and distinguish duplicate names without displaying UUIDs',()=>{
 assert.equal(normalizeMemberSearch('  TAYLOR  \t Smith  '),'taylor smith');
 const a=memberLabel({id:user,fullName:'Taylor',role:'MEMBER'}),b=memberLabel({id:peer,fullName:'Taylor',role:'MEMBER'});
 assert.notEqual(a,b);assert.ok(!a.includes(user));assert.equal(conversationLabel({kind:'DIRECT',name:null}),'Direct conversation');
 assert.equal(sameMessageGroup(message,{...message,createdAt:'2026-11-17T08:03:00Z'}),true);
 assert.equal(sameMessageGroup(message,{...message,senderId:peer}),false);
 assert.equal(sameMessageGroup(message,{...message,createdAt:'2026-11-17T09:00:00Z'}),false);
});
test('new mutations require verified session and same origin before contacting backend',async()=>{
 for(const segments of [['channels'],[chat,'members'],[chat,'messages',id,'reactions'],[chat,'read']]){
  const d=dependencies();d.verifiedSession=async()=>{throw Error('must not run');};
  assert.equal((await proxyMessaging(request('POST',{},'','https://other.test'),org,segments,d)).status,403);assert.equal(d.calls.length,0);
 }
 const d=dependencies();d.verifiedSession=async()=>null;
 assert.equal((await proxyMessaging(request(),org,[chat,'messages',id],d)).status,401);assert.equal(d.calls.length,0);
});
test('channel and advanced payloads reject privilege injection and invalid pagination',async()=>{
 for(const [method,segments,body,query] of [
  ['POST',['channels'],{name:'test',description:'',visibility:'INTERNET'},''],
  ['POST',[chat,'members'],{userId:peer,role:'OWNER'},''],
  ['POST',[chat,'messages'],{body:'Hello',requestId:id,mentions:[peer,peer]},''],
  ['POST',[chat,'messages',id,'reactions'],{emoji:'bad',remove:false},''],
  ['PATCH',[chat,'messages',id],{body:'Hi',version:0},''],
  ['DELETE',[chat,'messages',id],undefined,''],
  ['GET',[chat,'messages'],undefined,'?before=bad'],
  ['GET',[],undefined,'?browse=true&browse=false'],
 ]){const d=dependencies();assert.equal((await proxyMessaging(request(method,body,query),org,segments,d)).status,400);assert.equal(d.calls.length,0);}
});
test('retry identity, reply and mentions reach server unchanged; tokens stay server-side',async()=>{
 const d=dependencies({...message,privateKey:'synthetic-hidden'},201),body={body:' Hello ',requestId:id,replyTo:peer,mentions:[peer]};
 const r=await proxyMessaging(request('POST',body),org,[chat,'messages'],d);
 assert.equal(r.status,201);assert.deepEqual(JSON.parse(d.calls[0].options.body),{...body,body:'Hello'});
 assert.equal(d.calls[0].options.headers.Authorization,'Bearer synthetic-only-server-token');assert.equal(d.calls[0].options.redirect,'error');
 assert.deepEqual(await r.json(),message);assert.equal(r.headers.get('cache-control'),'private, no-store');
});
test('tombstones, reaction uniqueness and scoped responses fail closed',async()=>{
 assert.ok(parseMessage({...message,body:null,deletedAt:'2026-11-18T00:00:00Z',version:2},chat));
 assert.equal(parseMessage({...message,deletedAt:'2026-11-18T00:00:00Z'},chat),null);
 const reaction={emoji:'👍',count:1,mine:true};assert.equal(parseMessage({...message,reactions:[reaction,reaction]},chat),null);
 const d=dependencies({...message,conversationId:peer});assert.equal((await proxyMessaging(request(),org,[chat,'messages',id],d)).status,502);
});
test('read-through and versioned delete preserve exact acknowledgement semantics',async()=>{
 const d=dependencies(null,204);assert.equal((await proxyMessaging(request('POST',{through:id}),org,[chat,'read'],d)).status,204);
 assert.deepEqual(JSON.parse(d.calls[0].options.body),{through:id});
 const deleted={...message,body:null,deletedAt:'2026-11-18T00:00:00Z',version:3},deletion=dependencies(deleted);
 const result=await proxyMessaging(request('DELETE',undefined,'?version=2'),org,[chat,'messages',id],deletion);
 assert.equal(result.status,200);assert.deepEqual(await result.json(),deleted);assert.ok(deletion.calls[0].url.endsWith('?version=2'));
});
test('SSE authenticates server-side, streams without buffering and propagates abort',async()=>{
 const d=dependencies();let options;
 d.fetch=async(url,opts)=>{options=opts;assert.ok(url.endsWith('/chats/events'));return new Response('event: change\ndata: {"typing":[]}\n\n',{headers:{'content-type':'text/event-stream'}});};
 const controller=new AbortController();const r=await proxyMessagingStream(new Request('https://app.example.test/events',{signal:controller.signal}),org,d);
 assert.equal(r.status,200);assert.equal(r.headers.get('x-accel-buffering'),'no');assert.ok(!(await r.text()).includes('synthetic-only-server-token'));
 assert.equal(options.headers.Authorization,'Bearer synthetic-only-server-token');controller.abort();assert.equal(options.signal.aborted,true);
});
test('SSE rejects unauthenticated, cross-site, malformed and unsafe upstream responses',async()=>{
 for(const [req,scope,status] of [[request('GET',undefined,'?token=x'),org,400],[request('GET'), 'bad',400],[new Request('https://app.example.test/events',{headers:{'sec-fetch-site':'cross-site'}}),org,403]]){
  const d=dependencies();assert.equal((await proxyMessagingStream(req,scope,d)).status,status);assert.equal(d.calls.length,0);
 }
 const d=dependencies({token:'synthetic-hidden'},200);assert.equal((await proxyMessagingStream(request(),org,d)).status,502);
 d.verifiedSession=async()=>null;assert.equal((await proxyMessagingStream(request(),org,d)).status,401);
});
