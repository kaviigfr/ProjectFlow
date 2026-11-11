import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proxyCollaboration } from '../src/lib/collaboration-proxy.ts';
import { parseComment, parseActivity, parseNotification, validateCommentInput, parsePage } from '../src/lib/collaboration.ts';
const org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222',task='33333333-3333-4333-8333-333333333333',user='44444444-4444-4444-8444-444444444444',id='55555555-5555-4555-8555-555555555555',requestId='66666666-6666-4666-8666-666666666666';
const at='2026-11-11T00:00:00Z';
const comment={id,organizationId:org,taskId:task,authorId:user,authorName:'Author',body:'Text',version:1,createdAt:at,updatedAt:at,deletedAt:null};
const activity={id,organizationId:org,taskId:task,actorId:user,actorName:'Author',eventType:'STATUS_CHANGED',fieldName:'status',beforeValue:'TODO',afterValue:'DONE',commentId:null,createdAt:at};
const notification={id,organizationId:org,projectId:project,taskId:task,kind:'MENTION',createdAt:at,readAt:null};
const scope={organizationId:org,projectId:project,taskId:task,resource:'comments'};
const req=(method='GET',body,query='',headers={})=>new Request('http://localhost:3000/api/comments'+query,{method,headers:{origin:'http://localhost:3000','content-type':'application/json',...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
function deps(data,status=200,extra={}){const calls=[];return {calls,verifiedSession:async()=>({user:{id:user},accessToken:'server-only-token'}),fetch:async(url,options)=>{calls.push({url,options});return new Response(status===204?null:JSON.stringify(data),{status})},apiUrl:'http://backend',siteUrl:'http://localhost:3000',...extra};}
test('strict input validation rejects actor fields, blank/long text, invalid request keys and versions',()=>{
 assert.deepEqual(validateCommentInput({body:'Text',requestId},true),{body:'Text',requestId});assert.deepEqual(validateCommentInput({body:'Text',version:1},false),{body:'Text',version:1});
 for(const input of [{body:' ',requestId},{body:'x'.repeat(5001),requestId},{body:'Text',requestId,actorId:user},{body:'Text',requestId:'bad'},{body:'Text',requestId,organizationId:org}])assert.equal(validateCommentInput(input,true),null);
 for(const version of [0,-1,'1',1.5,2147483648])assert.equal(validateCommentInput({body:'Text',version},false),null);
});
test('response parsers enforce scope and remove internal fields',()=>{
 assert.deepEqual(parseComment({...comment,requestHash:'private'},org,task),comment);assert.equal(parseComment(comment,project,task),null);assert.equal(parseComment(comment,org,task,requestId),null);
 assert.deepEqual(parseActivity({...activity,email:'private'},org,task),activity);assert.equal(parseActivity({...activity,eventType:'FORGED'},org,task),null);
 assert.deepEqual(parseNotification({...notification,recipientId:user,body:'private'},org),notification);assert.equal(parseNotification(notification,project),null);
 assert.equal(parsePage({items:[comment],nextCursor:'../../bad'},v=>parseComment(v,org,task)),null);
 assert.equal(parseComment({...comment,deletedAt:at,body:'retained private body'},org,task),null);
});
test('GET pages forward scoped path, safe cursor and JWT with no caching or redirects',async()=>{
 const page={items:[comment],nextCursor:'YWJj'};const d=deps(page);const r=await proxyCollaboration(req('GET',undefined,'?limit=2&before=YWJj'),scope,d);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),page);assert.equal(d.calls[0].url,`http://backend/api/v1/organizations/${org}/projects/${project}/tasks/${task}/comments?limit=2&before=YWJj`);
 assert.equal(d.calls[0].options.headers.Authorization,'Bearer server-only-token');assert.equal(d.calls[0].options.redirect,'error');assert.equal(d.calls[0].options.cache,'no-store');assert.equal(r.headers.get('Cache-Control'),'private, no-store');
});
test('comment POST/PATCH/DELETE preserve creation key, version and safe fields',async()=>{
 const d=deps(comment,201);const r=await proxyCollaboration(req('POST',{body:'Text',requestId}),scope,d);assert.equal(r.status,201);assert.deepEqual(JSON.parse(d.calls[0].options.body),{body:'Text',requestId});
 const patch=deps({...comment,body:'Changed',version:2});assert.equal((await proxyCollaboration(req('PATCH',{body:'Changed',version:1}),{...scope,commentId:id},patch)).status,200);
 const del=deps(null,204);assert.equal((await proxyCollaboration(req('DELETE',undefined,'?version=2'),{...scope,commentId:id},del)).status,204);assert.ok(del.calls[0].url.endsWith('/'+id+'?version=2'));assert.equal(del.calls[0].options.body,undefined);
});
test('activity, notification pages, unread counts and read writes strip private fields',async()=>{
 for(const [resource,item] of [['activity',activity],['notifications',notification]]){const d=deps({items:[{...item,token:'private'}],nextCursor:null});const r=await proxyCollaboration(req(),{...scope,resource},d);assert.deepEqual(await r.json(),{items:[item],nextCursor:null})}
 const d=deps({count:3,email:'private'});assert.deepEqual(await (await proxyCollaboration(req(),{organizationId:org,resource:'unread-count'},d)).json(),{count:3});
 const read=deps(null,204);assert.equal((await proxyCollaboration(req('PATCH'),{organizationId:org,resource:'notifications',notificationId:id},read)).status,204);assert.ok(read.calls[0].url.endsWith(`/notifications/${id}/read`));assert.equal(read.calls[0].options.body,undefined);
});
test('CSRF, unauthenticated requests, injection paths and unsafe pagination never reach upstream',async()=>{
 for(const [request,s,extra] of [[req('POST',{body:'Text',requestId},'',{origin:'https://evil.example'}),scope,{}],[req(),scope,{verifiedSession:async()=>null}],[req(),{...scope,taskId:'../other'},{}],[req('GET',undefined,'?sort=body'),scope,{}],[req('GET',undefined,'?limit=100'),scope,{}],[req('GET',undefined,'?limit=1&limit=2'),scope,{}],[req('GET',undefined,'?before=bad/path'),scope,{}],[req('DELETE'),{...scope,commentId:id},{}]]){
 const d=deps({},200,extra);assert.ok((await proxyCollaboration(request,s,d)).status>=400);assert.equal(d.calls.length,0);
 }
});
test('cross-task and cross-tenant success responses fail closed',async()=>{
 assert.equal((await proxyCollaboration(req(),scope,deps({items:[{...comment,taskId:project}],nextCursor:null}))).status,502);
 assert.equal((await proxyCollaboration(req(),{organizationId:org,resource:'notifications'},deps({items:[{...notification,organizationId:task}],nextCursor:null}))).status,502);
 assert.equal((await proxyCollaboration(req('POST',{body:'Text',requestId}),scope,deps({...comment,authorId:id},201))).status,502);
});
test('ownership, version, expired access and deletion errors remain safe and writes are not retried',async()=>{
 for(const status of [400,401,403,404,409,410]){const d=deps({message:'private content',token:'secret'},status);const r=await proxyCollaboration(req('PATCH',{body:'Text',version:1}),{...scope,commentId:id},d);assert.equal(r.status,status);assert.ok(!(await r.text()).includes('private content'));assert.equal(d.calls.length,1)}
 const d=deps({},200,{fetch:async()=>{throw Error('private content')}});const r=await proxyCollaboration(req(),scope,d);assert.equal(r.status,502);assert.ok(!(await r.text()).includes('private content'));
});
