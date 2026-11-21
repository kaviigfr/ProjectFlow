import assert from 'node:assert/strict';
import { test } from 'node:test';
import { passwordAuthentication, confirmationDestination, authSiteOrigin, confirmationNotice } from '../src/lib/auth-flow.ts';

const id = '11111111-1111-4111-8111-111111111111';
const marker = 'SYNTHETIC_PRIVATE_PROVIDER_DETAIL';
function form(overrides = {}) {
  const data = new FormData();
  for (const [k,v] of Object.entries({email:'person@example.test',password:'synthetic-password',confirmation:'synthetic-password',fullName:'Example Person',...overrides})) data.set(k,v);
  return data;
}
function fixture(result = {data:{session:null},error:null}, options = {}) {
  const calls=[];
  return {calls,deps:{configured:true,production:false,siteUrl:'http://localhost:3000',createClient:async()=>({auth:{
    signUp:async input=>{calls.push(['signup',input]);return result;},
    signInWithPassword:async input=>{calls.push(['login',input]);return result;},
  }}),...options}};
}
test('signup submits existing metadata/PKCE callback contract without changing confirmation policy', async()=>{
  const {calls,deps}=fixture();
  assert.deepEqual(await passwordAuthentication('register',form({fullName:' Example Person '}),deps),{message:confirmationNotice});
  assert.deepEqual(calls,[['signup',{email:'person@example.test',password:'synthetic-password',options:{data:{full_name:'Example Person'},emailRedirectTo:'http://localhost:3000/auth/callback'}}]]);
});
test('confirmation-required and duplicate-account responses remain indistinguishable',async()=>{
  const fresh=fixture();const expected=await passwordAuthentication('register',form(),fresh.deps);
  for(const code of ['user_already_exists','email_exists']){
    const f=fixture({data:null,error:{code,status:422,message:marker}});
    assert.deepEqual(await passwordAuthentication('register',form(),f.deps),expected);
  }
});
test('signup with a provider session retains existing behavior and fixed invitation continuation',async()=>{
  for(const [next,expected] of [['invitation','/invitations/accept'],['https://evil.example','/dashboard'],['//evil.example','/dashboard']]){
    const {deps,calls}=fixture({data:{session:{user:{id}}},error:null});
    assert.deepEqual(await passwordAuthentication('register',form({next}),deps),{destination:expected});
    assert.equal(new URL(calls[0][1].options.emailRedirectTo).origin,'http://localhost:3000');
  }
});
test('email throttling, configuration and weak-password errors receive safe distinct guidance',async()=>{
  for(const [error,expected] of [[{code:'over_email_send_rate_limit',status:429},/email requests.*limited/],[{code:'email_address_not_authorized',status:400},/registration.*unavailable/],[{code:'signup_disabled',status:400},/registration.*unavailable/],[{code:'email_provider_disabled',status:422},/registration.*unavailable/],[{status:503},/registration.*unavailable/],[{code:'weak_password',status:422},/stronger password/],[{status:429},/Too many attempts/]]){
    const {deps}=fixture({data:null,error:{...error,message:marker}});const r=await passwordAuthentication('register',form(),deps);
    assert.match(r.error,expected);assert.ok(!JSON.stringify(r).includes(marker));
  }
});
test('input/configuration rejection never invokes signup',async()=>{
  for(const changes of [{fullName:' '},{email:'invalid'},{password:'short'},{confirmation:'different'}]){
    const {deps,calls}=fixture();assert.ok((await passwordAuthentication('register',form(changes),deps)).error);assert.equal(calls.length,0);
  }
  for(const siteUrl of ['https://user:secret@example.test','https://example.test/path','https://example.test/?x=1','https://example.test/#x','http://remote.example.test','javascript:alert(1)']){
    const {deps,calls}=fixture(undefined,{siteUrl});assert.ok((await passwordAuthentication('register',form(),deps)).error);assert.equal(calls.length,0);
  }
  const {deps,calls}=fixture(undefined,{production:true,siteUrl:undefined});assert.ok((await passwordAuthentication('register',form(),deps)).error);assert.equal(calls.length,0);
});
test('site origin supports explicitly configured local ports but requires HTTPS in production',()=>{
  assert.equal(authSiteOrigin('http://localhost:53000',false),'http://localhost:53000');
  assert.equal(authSiteOrigin('https://app.example.test',true),'https://app.example.test');
  assert.throws(()=>authSiteOrigin('http://localhost:3000',true));
});
test('missing configuration/session, provider and cookie failures do not redirect or leak details',async()=>{
  const missing=fixture(undefined,{configured:false});assert.ok((await passwordAuthentication('register',form(),missing.deps)).error);assert.equal(missing.calls.length,0);
  for(const mode of ['register','login']){
    const f=fixture(undefined,{createClient:async()=>{throw new Error(marker);}});const r=await passwordAuthentication(mode,form(),f.deps);assert.ok(r.error);assert.ok(!JSON.stringify(r).includes(marker));
  }
  const f=fixture();assert.ok((await passwordAuthentication('login',form(),f.deps)).error);
});
test('login keeps credential error handling and fixed destinations',async()=>{
  const bad=fixture({data:null,error:{code:'invalid_credentials',status:400}});assert.match((await passwordAuthentication('login',form(),bad.deps)).error,/email and password/);
  const good=fixture({data:{session:{user:{id}}},error:null});assert.deepEqual(await passwordAuthentication('login',form({next:'https://evil.example'}),good.deps),{destination:'/dashboard'});
});
function confirmation(options={}){
  const calls=[];return {calls,create:async()=>({auth:{
    exchangeCodeForSession:async code=>{calls.push(['exchange',code]);if(options.exchangeThrows)throw new Error(marker);return {data:{session:options.noSession?null:{user:{id}}},error:options.exchangeError?{message:marker}:null};},
    getUser:async()=>{calls.push(['verify']);if(options.verifyThrows)throw new Error(marker);return {data:{user:options.noUser?null:{id:options.otherUser?'other-account':id}},error:options.verifyError?{message:marker}:null};},
  }})};
}
test('PKCE callback requires exchange and matching provider-verified identity',async()=>{
  const f=confirmation();assert.equal(await confirmationDestination(new URL('http://localhost:3000/auth/callback?code=synthetic-code&next=invitation'),f.create),'/invitations/accept');assert.deepEqual(f.calls,[['exchange','synthetic-code'],['verify']]);
});
test('expired/replayed/missing verifier and absent exchange session fail safely',async()=>{
  for(const options of [{exchangeError:true},{exchangeThrows:true},{noSession:true}]){
    const f=confirmation(options);assert.equal(await confirmationDestination(new URL('http://localhost:3000/auth/callback?code=synthetic-code&next=invitation'),f.create),'/login?confirmation=failed&next=invitation');assert.equal(f.calls.length,1);
  }
});
test('unverified, mismatched and unavailable recovered identities never redirect to dashboard',async()=>{
  for(const options of [{noUser:true},{otherUser:true},{verifyError:true},{verifyThrows:true}]){
    const f=confirmation(options);assert.equal(await confirmationDestination(new URL('http://localhost:3000/auth/callback?code=synthetic-code'),f.create),'/login?confirmation=failed');
  }
});
test('provider denial, missing/duplicate codes do not exchange or reflect error descriptions',async()=>{
  for(const query of ['', '?code=', '?code=a&code=b','?code=a&error=denied','?code=a&error_description='+marker,'?code=a&error_code=expired']){
    const f=confirmation();assert.equal(await confirmationDestination(new URL('http://localhost:3000/auth/callback'+query),f.create),'/login?confirmation=failed');assert.equal(f.calls.length,0);
  }
});
test('callback next accepts only existing fixed continuation, never an external redirect',async()=>{
  const f=confirmation();assert.equal(await confirmationDestination(new URL('http://localhost:3000/auth/callback?code=synthetic-code&next=https://evil.example'),f.create),'/dashboard');
});
