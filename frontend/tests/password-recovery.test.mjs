import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { recoveryConfig, RECOVERY_ORIGIN as origin, RECOVERY_CALLBACK_PATH, RECOVERY_TTL, recoveryCookieOptions, sealRecovery, openRecovery, requestPasswordRecovery as requestReset, recoveryCallback as callback, recoveryAuthorized, updateRecoveredPassword as update } from '../src/lib/password-recovery.ts';
const RECOVERY_CALLBACK = origin + RECOVERY_CALLBACK_PATH;
const user = { id: '11111111-1111-4111-8111-111111111111', email_confirmed_at: '2026-11-17T00:00:00Z' };
const password = 'Synthetic-new-password-9!';
function env() { return { NODE_ENV: 'development', LOCAL_PASSWORD_RECOVERY_ENABLED: 'true', LOCAL_PASSWORD_RECOVERY_SECRET: randomBytes(32).toString('hex'), NEXT_PUBLIC_SITE_URL: origin, NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:58000', NEXT_PUBLIC_API_URL: 'http://127.0.0.1:58080' }; }
function fixture() {
 let cookie; const calls = []; const now = 100000; const config = recoveryConfig(env());
 const session = { user, access_token: randomBytes(40).toString('base64url'), expires_at: now + 3600 };
 const auth = {
  resetPasswordForEmail: async (...args) => { calls.push(['reset', ...args]); return { error: null }; },
  exchangeCodeForSession: async (...args) => { calls.push(['exchange', ...args]); return { data: { session, redirectType: 'recovery' }, error: null }; },
  getUser: async () => ({ data: { user }, error: null }), getSession: async () => ({ data: { session }, error: null }),
  updateUser: async value => { calls.push(['update', value]); return { data: { user }, error: null }; },
  signOut: async value => { calls.push(['signout', value]); return { error: null }; },
 };
 const deps = { config, auth: async () => auth, now: () => now, cookie: async () => cookie, setCookie: async (v, ttl) => { cookie = ttl ? v : undefined; } };
 const ticket = kind => sealRecovery({ version: 1, kind, nonce: randomBytes(32).toString('hex'), expires: now + RECOVERY_TTL, ...(kind === 'grant' ? { user: user.id, session: createHash('sha256').update(session.access_token).digest('hex') } : {}) }, config.secret);
 return { deps, auth, session, calls, ticket, set: v => { cookie = v; }, cookie: () => cookie };
}
const post = (body, headers = {}, url = origin + '/api/auth/recovery/update') => new Request(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const reset = () => post({ email: 'fixture@example.test' });
const change = () => post({ password, confirmation: password });
const cb = (query = 'code=test-recovery-code') => new Request(RECOVERY_CALLBACK + '?' + query);

test('explicit dev flag, strong secret and exact isolated endpoints are all required', () => {
 assert.equal(recoveryConfig(env()).enabled, true);
 for (const override of [{ NODE_ENV: 'production' }, { LOCAL_PASSWORD_RECOVERY_ENABLED: undefined }, { LOCAL_PASSWORD_RECOVERY_SECRET: 'short' }, { NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }, { NEXT_PUBLIC_SITE_URL: origin + '/' }, { NEXT_PUBLIC_SUPABASE_URL: 'https://hosted.example.test' }, { NEXT_PUBLIC_API_URL: 'http://localhost:8080' }]) assert.equal(recoveryConfig({ ...env(), ...override }).enabled, false);
});
test('disabled recovery never contacts Auth or authorizes an existing session', async () => {
 const f = fixture(); f.deps.config.enabled = false; f.deps.auth = async () => assert.fail('No Auth calls');
 for (const handler of [requestReset, update]) assert.equal((await handler(change(), f.deps)).status, 404);
 assert.equal((await callback(cb(), f.deps)).status, 404); assert.equal(await recoveryAuthorized(f.deps), false);
});
test('mutations enforce request host, Origin, Fetch Metadata, JSON and exact bodies', async () => {
 for (const handler of [requestReset, update]) for (const headers of [{ Origin: '' }, { Origin: 'https://attacker.example' }, { 'sec-fetch-site': 'cross-site' }, { 'Content-Type': 'text/plain' }]) {
  const f = fixture(); assert.ok([403,415].includes((await handler(post({},headers), f.deps)).status)); assert.deepEqual(f.calls, []);
 }
 const f = fixture(); assert.equal((await requestReset(post({}, {}, 'http://attacker.example/path'), f.deps)).status, 404);
 for (const body of [null, [], {}, { email: 123 }, { email: 'bad' }, { email: 'x'.repeat(3000) }, { email: 'fixture@example.test', redirectTo: 'https://attacker.example' }]) assert.equal((await requestReset(post(body), f.deps)).status, 400);
 assert.deepEqual(f.calls, []);
});
test('requests use only resetPasswordForEmail and fixed callback; all provider outcomes are indistinguishable', async () => {
 const bodies = [];
 for (const outcome of ['ok','unknown','network']) {
  const f = fixture(), original = f.auth.resetPasswordForEmail;
  f.auth.resetPasswordForEmail = async (...args) => { await original(...args); if (outcome === 'network') throw Error('PRIVATE_PROVIDER_DETAIL'); return { error: outcome === 'ok' ? null : { message: 'PRIVATE_PROVIDER_DETAIL' } }; };
  const r = await requestReset(reset(), f.deps); assert.equal(r.status, 200); bodies.push(await r.text());
  assert.deepEqual(f.calls, [['reset','fixture@example.test',{ redirectTo: RECOVERY_CALLBACK }]]);
  assert.equal(openRecovery(f.cookie(), f.deps.config, f.deps.now()).kind, 'request');
  assert.equal(r.headers.get('cache-control'), 'private, no-store'); assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
 }
 assert.ok(bodies.every(s => s === bodies[0] && !s.includes('PRIVATE')));
});
test('callback rejects missing browser state and malformed, duplicate or external redirect parameters', async () => {
 const missing = fixture(); assert.equal((await callback(cb(), missing.deps)).headers.get('location'), origin + '/forgot-password?recovery=invalid'); assert.deepEqual(missing.calls, []);
 for (const q of ['', 'code=x', 'code=test-recovery-code&next=https://attacker.example', 'code=test-recovery-code&code=another-code', 'code=test-recovery-code&sb_flow_id=bad', 'error=access_denied&error_description=PRIVATE']) {
  const f = fixture(); f.set(f.ticket('request')); const r = await callback(cb(q), f.deps); assert.equal(r.headers.get('location'), origin + '/forgot-password?recovery=invalid'); assert.equal(f.cookie(), undefined); assert.deepEqual(f.calls, []);
 }
});
test('PKCE recovery preserves SDK flow ID and grants only the verified recovery session', async () => {
 const f = fixture(); f.set(f.ticket('request')); const r = await callback(cb('code=test-recovery-code&sb_flow_id=valid_flow_id'), f.deps);
 assert.equal(r.headers.get('location'), origin + '/set-new-password'); assert.deepEqual(f.calls, [['exchange','test-recovery-code',{ flowId: 'valid_flow_id' }]]); assert.equal(await recoveryAuthorized(f.deps), true);
 assert.equal((await callback(cb(), f.deps)).headers.get('location'), origin + '/forgot-password?recovery=invalid'); assert.equal(f.calls.length, 1);
});
test('expired codes, regular-login codes and invalid provider sessions cannot become recovery grants', async () => {
 for (const mode of ['expired','login','no-session','unconfirmed','mismatch']) {
  const f = fixture(); f.set(f.ticket('request'));
  if (mode === 'expired') f.auth.exchangeCodeForSession = async () => ({ data: { session: null }, error: { message: 'PRIVATE' } });
  if (mode === 'login') f.auth.exchangeCodeForSession = async () => ({ data: { session: f.session, redirectType: null }, error: null });
  if (mode === 'no-session') f.auth.getSession = async () => ({ data: { session: null }, error: null });
  if (mode === 'unconfirmed') f.auth.getUser = async () => ({ data: { user: { id: user.id } }, error: null });
  if (mode === 'mismatch') f.auth.getUser = async () => ({ data: { user: { ...user, id: 'other' } }, error: null });
  assert.equal((await callback(cb(), f.deps)).headers.get('location'), origin + '/forgot-password?recovery=invalid'); assert.equal(f.cookie(), undefined);
 }
});
test('authorization rejects tampering, expiry, wrong keys/users, changed sessions and ordinary signed-in sessions', async () => {
 for (const mode of ['tamper','expired','key','user','token','session-expired','no-ticket']) {
  const f = fixture(), t = f.ticket('grant'); f.set(t);
  if (mode === 'tamper') f.set('x'+t); if (mode === 'expired') f.deps.now = () => 100000 + RECOVERY_TTL;
  if (mode === 'key') f.deps.config.secret = randomBytes(32).toString('hex');
  if (mode === 'user') f.auth.getUser = async () => ({ data: { user: { ...user, id: 'other' } }, error: null });
  if (mode === 'token') f.session.access_token = 'changed-session'; if (mode === 'session-expired') f.session.expires_at = 1; if (mode === 'no-ticket') f.set(undefined);
  assert.equal(await recoveryAuthorized(f.deps), false); assert.equal((await update(change(), f.deps)).status, 401); assert.ok(!f.calls.some(x=>x[0]==='update'));
 }
});
test('password updates reject mismatches, length violations and account/redirect injection', async () => {
 for (const body of [{ password: 'short', confirmation: 'short' }, { password, confirmation: 'different' }, { password:'x'.repeat(129),confirmation:'x'.repeat(129) }, { password,confirmation:password,userId:user.id }, { password,confirmation:password,next:'https://attacker.example' }]) {
  const f=fixture();f.set(f.ticket('grant')); assert.equal((await update(post(body),f.deps)).status,400);assert.deepEqual(f.calls,[]);
 }
});
test('successful update uses verified session only, clears ticket, signs out locally and returns no identity/token', async () => {
 const f=fixture();f.set(f.ticket('grant'));const r=await update(change(),f.deps);assert.equal(r.status,200);
 assert.deepEqual(f.calls,[['update',{password}],['signout',{scope:'local'}]]);assert.equal(f.cookie(),undefined);
 const data=await r.json();assert.equal(data.redirect,'/login?password=updated');assert.ok(!JSON.stringify(data).includes(password)&&!JSON.stringify(data).includes(user.id));assert.equal((await update(change(),f.deps)).status,401);
});
test('provider password-policy and network errors never expose diagnostic values', async () => {
 for(const mode of ['error','throw']){const f=fixture();f.set(f.ticket('grant'));f.auth.updateUser=async()=>{if(mode==='throw')throw Error('PRIVATE');return{data:{user:null},error:{message:'PRIVATE'}};};const r=await update(change(),f.deps);assert.ok([400,503].includes(r.status));assert.ok(!(await r.text()).includes('PRIVATE'));}
});
test('HTTP development cookie stays short-lived, HttpOnly, host-only and Lax; the isolated flag cannot enable production',()=>{
 assert.deepEqual(recoveryCookieOptions(recoveryConfig(env())),{httpOnly:true,sameSite:'lax',secure:false,path:'/',maxAge:600});assert.equal(recoveryConfig({...env(),NODE_ENV:'production'}).enabled,false);
});
test('server adapter and UI never introduce profile/signup/admin operations or browser token storage',async()=>{
 const adapter=await readFile(new URL('../src/lib/password-recovery-server.ts',import.meta.url),'utf8');assert.match(adapter,/import "server-only"/);
 const core=await readFile(new URL('../src/lib/password-recovery.ts',import.meta.url),'utf8');assert.doesNotMatch(core,/console\.|signUp\(|service_role|updateUserById|\/api\/users/);
 const form=await readFile(new URL('../src/components/password-recovery-form.tsx',import.meta.url),'utf8');assert.doesNotMatch(form,/localStorage|sessionStorage|access_token|supabase/);
});
test('isolated logging wrapper suppresses token-bearing callbacks without disabling other security/log settings', async () => {
 const { withRecoveryPrivacy, recoveryPrivacyConfigured } = await import('../src/lib/password-recovery-next-config.ts');
 const headers = async () => [];
 const base = { poweredByHeader: false, headers, logging: { incomingRequests: { ignore: [/^\/health$/] } } };
 const configured = withRecoveryPrivacy(base);
 assert.equal(recoveryPrivacyConfigured(base), false); assert.equal(recoveryPrivacyConfigured(configured), true);
 assert.equal(configured.headers, headers); assert.equal(configured.poweredByHeader, false);
 const ignore = configured.logging.incomingRequests.ignore;
 assert.ok(ignore.some(r => r.test('/auth/recovery/callback?code=synthetic-code')));
 assert.ok(ignore.some(r => r.test('/auth/recovery/callback')));
 assert.ok(ignore.some(r => r.test('/health')));
 assert.ok(!ignore.some(r => r.test('/api/projects')));
 assert.equal(recoveryPrivacyConfigured({ logging: { incomingRequests: true } }), false);
 assert.equal(recoveryPrivacyConfigured(withRecoveryPrivacy({ logging: { incomingRequests: true } })), true);
 const disabled = { logging: false }; assert.equal(withRecoveryPrivacy(disabled), disabled);
});

test('hosted recovery is opt-in, requires HTTPS origins, and uses secure cookies and a fixed callback', async () => {
 const origin = 'https://app.example.test';
 const hosted = {
  NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: origin, NEXT_PUBLIC_SUPABASE_URL: 'https://auth.example.test',
  PASSWORD_RECOVERY_ENABLED: 'true', PASSWORD_RECOVERY_SECRET: randomBytes(32).toString('hex'),
 };
 const f = fixture();
 f.deps.config = recoveryConfig(hosted);
 assert.equal(f.deps.config.enabled, true);
 assert.equal(recoveryCookieOptions(f.deps.config).secure, true);
 for (const override of [{ PASSWORD_RECOVERY_ENABLED: '' }, { PASSWORD_RECOVERY_SECRET: '' },
  { NEXT_PUBLIC_SITE_URL: 'http://app.example.test' }, { NEXT_PUBLIC_SITE_URL: origin + '/other' },
  { NEXT_PUBLIC_SUPABASE_URL: 'http://auth.example.test' }]) {
  assert.equal(recoveryConfig({ ...hosted, ...override }).enabled, false);
 }
 const result = await requestReset(post({ email: 'fixture@example.test' }, { Origin: origin },
  origin + '/api/auth/recovery/request'), f.deps);
 assert.equal(result.status, 200);
 assert.deepEqual(f.calls[0], ['reset', 'fixture@example.test', { redirectTo: origin + RECOVERY_CALLBACK_PATH }]);
 const reply = await callback(new Request(origin + RECOVERY_CALLBACK_PATH + '?code=test-recovery-code'), f.deps);
 assert.equal(reply.headers.get('location'), origin + '/set-new-password');
});

test("separate local acceptance ports require an explicit loopback site origin", () => {
 const site = 'http://localhost:37430';
 const isolated = { ...env(), LOCAL_PASSWORD_RECOVERY_SITE_URL: site, NEXT_PUBLIC_SITE_URL: site,
  NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:37440', NEXT_PUBLIC_API_URL: 'http://127.0.0.1:37480' };
 assert.equal(recoveryConfig(isolated).origin, site);
 assert.equal(recoveryConfig(isolated).enabled, true);
 for (const override of [{ LOCAL_PASSWORD_RECOVERY_SITE_URL: undefined },
  { NEXT_PUBLIC_SUPABASE_URL: 'https://hosted.example.test' },
  { NEXT_PUBLIC_API_URL: 'http://127.0.0.1:37480/extra' }]) {
  assert.equal(recoveryConfig({ ...isolated, ...override }).enabled, false);
 }
});
