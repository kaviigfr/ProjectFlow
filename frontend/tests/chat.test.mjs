import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proxyChat } from '../src/lib/chat-proxy.ts';
import { parseConversations, parseMessages, chronological } from '../src/lib/chat.ts';
const org='11111111-1111-4111-8111-111111111111', chat='22222222-2222-4222-8222-222222222222', user='33333333-3333-4333-8333-333333333333', peer='44444444-4444-4444-8444-444444444444', id='55555555-5555-4555-8555-555555555555';
const conversation={id:chat,organizationId:org,kind:'DIRECT',name:null,createdAt:'2026-11-17T08:00:00Z'};
const message={id,conversationId:chat,senderId:user,body:'Hello <script>not HTML</script>',createdAt:'2026-11-17T08:00:00Z'};
const req=(method='GET',body,headers={})=>new Request('https://app.example.test/api/chats',{method,headers:{origin:'https://app.example.test','content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
function deps(data=[],status=200,extra={}) {
 const calls=[];let sessions=0;
 return {calls,get sessions(){return sessions},verifiedSession:async()=>{sessions++;return {user:{id:user},accessToken:'synthetic-server-token'}},fetch:async(url,options)=>{calls.push({url,options});return Response.json(data,{status})},apiUrl:'https://backend.example.test',siteUrl:'https://app.example.test',...extra};
}
test('chat lists are org scoped, verified server-side, no-store and project only public fields',async()=>{
 const d=deps([{...conversation,accessToken:'should-not-leak'}]);const r=await proxyChat(req(),{organizationId:org},d);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),[conversation]);assert.equal(d.sessions,1);
 assert.equal(d.calls[0].url,`https://backend.example.test/api/v1/organizations/${org}/chats`);
 assert.equal(d.calls[0].options.headers.Authorization,'Bearer synthetic-server-token');assert.equal(d.calls[0].options.cache,'no-store');assert.equal(d.calls[0].options.redirect,'error');assert.ok(d.calls[0].options.signal instanceof AbortSignal);
 assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('referrer-policy'),'no-referrer');
});
test('all operations reject missing/rejected sessions without upstream calls',async()=>{
 for(const [method,scope,body] of [['GET',{},undefined],['POST',{direct:true},{recipientId:peer}],['GET',{conversationId:chat},undefined],['POST',{conversationId:chat},{body:'hello'}]]){
  const d=deps([],200,{verifiedSession:async()=>null});const r=await proxyChat(req(method,body),{organizationId:org,...scope},d);assert.equal(r.status,401);assert.equal(d.calls.length,0);assert.equal(r.headers.get('cache-control'),'private, no-store');
 }
});
test('mutations deny foreign/missing origin and cross-site metadata before session lookup',async()=>{
 for(const headers of [{origin:'https://evil.example.test'},{origin:''},{'sec-fetch-site':'cross-site'}]){
  const d=deps(conversation,201);assert.equal((await proxyChat(req('POST',{recipientId:peer},headers),{organizationId:org,direct:true},d)).status,403);assert.equal(d.calls.length,0);assert.equal(d.sessions,0);
 }
});
test('invalid UUIDs, unsupported query, scope and methods never reach backend',async()=>{
 for(const [request,scope] of [[req(),{organizationId:'bad'}],[req(),{organizationId:org,conversationId:'../bad'}],[req(),{organizationId:org,direct:true,conversationId:chat}],[req('POST',{}),{organizationId:org}],[new Request('https://app.example.test/api/chats?cursor=x'),{organizationId:org}]]){
  const d=deps();assert.ok([400,405].includes((await proxyChat(request,scope,d)).status));assert.equal(d.calls.length,0);
 }
});
test('strict direct request shape rejects self, malformed UUIDs and forged ownership',async()=>{
 for(const body of [{recipientId:user},{recipientId:user.toUpperCase()},{recipientId:'bad'},{recipientId:peer,organizationId:org},{recipientId:peer,senderId:user},{}]){
  const d=deps(conversation,201);assert.equal((await proxyChat(req('POST',body),{organizationId:org,direct:true},d)).status,400);assert.equal(d.calls.length,0);
 }
 const d=deps(conversation,201);const r=await proxyChat(req('POST',{recipientId:peer}),{organizationId:org,direct:true},d);assert.equal(r.status,201);assert.deepEqual(JSON.parse(d.calls[0].options.body),{recipientId:peer});assert.ok(d.calls[0].url.endsWith('/chats/direct'));
});
test('messages require JSON, valid bounded body and no sender/tenant fields',async()=>{
 for(const body of [{body:''},{body:'  \n '},{body:'x'.repeat(4001)},{body:12},{body:'hi',senderId:peer},{body:'hi',conversationId:chat},{}]){
  const d=deps(message,201);assert.equal((await proxyChat(req('POST',body),{organizationId:org,conversationId:chat},d)).status,400);assert.equal(d.calls.length,0);
 }
 const d=deps(message,201);assert.equal((await proxyChat(req('POST',{body:' Hello '},{'content-type':'text/plain'}),{organizationId:org,conversationId:chat},d)).status,415);
 const bad=new Request('https://app.example.test/api/chats',{method:'POST',headers:{origin:'https://app.example.test','content-type':'application/json'},body:'{'});
 assert.equal((await proxyChat(bad,{organizationId:org,conversationId:chat},d)).status,400);
 const sent=await proxyChat(req('POST',{body:' Hello '}),{organizationId:org,conversationId:chat},d);assert.equal(sent.status,201);assert.deepEqual(JSON.parse(d.calls[0].options.body),{body:'Hello'});
});
test('responses reject cross-tenant/scope, wrong sender, malformed lists and duplicate IDs',async()=>{
 for(const raw of [[{...conversation,organizationId:peer}],[conversation,conversation],Array(101).fill(conversation),[{...conversation,createdAt:'bad'}]])assert.equal(parseConversations(raw,org),null);
 for(const raw of [[{...message,conversationId:peer}],[message,message],Array(51).fill(message),[{...message,body:'x'.repeat(4001)}]])assert.equal(parseMessages(raw,chat),null);
 const wrong=deps({...message,senderId:peer},201);assert.equal((await proxyChat(req('POST',{body:'Hi'}),{organizationId:org,conversationId:chat},wrong)).status,502);
 const group=deps({...conversation,kind:'ORGANIZATION',name:'Workspace'},201);assert.equal((await proxyChat(req('POST',{recipientId:peer}),{organizationId:org,direct:true},group)).status,502);
});
test('messages data is allowlisted and displayed chronologically without mutating wire order',async()=>{
 const later={...message,id:peer,createdAt:'2026-11-17T09:00:00Z'};
 const d=deps([{...later,privateKey:'not-public'},message]);const r=await proxyChat(req(),{organizationId:org,conversationId:chat},d);
 assert.deepEqual(await r.json(),[later,message]);const source=[later,message];assert.deepEqual(chronological(source),[message,later]);assert.deepEqual(source,[later,message]);
});
test('upstream errors, redirects, unexpected success and exceptions are sanitized and not cached',async()=>{
 for(const status of [400,401,403,404,409,429,500,302,200]){
  const d=deps({error:'synthetic-secret-marker',token:'synthetic-secret-marker'},status);const r=await proxyChat(req('POST',{recipientId:peer}),{organizationId:org,direct:true},d);
  assert.equal(r.status,[400,401,403,404,409,429].includes(status)?status:502);assert.ok(!(await r.text()).includes('synthetic-secret-marker'));assert.equal(r.headers.get('cache-control'),'private, no-store');
 }
 for(const extra of [{fetch:async()=>{throw Error('synthetic-secret-marker')}},{verifiedSession:async()=>{throw Error('synthetic-secret-marker')}}]){
  const r=await proxyChat(req(),{organizationId:org},deps([],200,extra));assert.equal(r.status,502);assert.ok(!(await r.text()).includes('synthetic-secret-marker'));
 }
});

test('conversation kinds match V8 without inventing a group creation contract',()=>{
 assert.ok(parseConversations([{...conversation,kind:'ORGANIZATION',name:'Workspace'}],org));
 assert.ok(parseConversations([{...conversation,kind:'PROJECT',name:'Project'}],org));
 assert.equal(parseConversations([{...conversation,kind:'GROUP',name:'Unsupported'}],org),null);
 assert.equal(parseConversations([{...conversation,name:'Invalid direct name'}],org),null);
});

test('chronological order preserves PostgreSQL sub-millisecond ordering',()=>{
 const newer={...message,id:chat,createdAt:'2026-11-17T08:00:00.000002Z'};
 const older={...message,id:peer,createdAt:'2026-11-17T08:00:00.000001Z'};
 assert.deepEqual(chronological([newer,older]),[older,newer]);
});
