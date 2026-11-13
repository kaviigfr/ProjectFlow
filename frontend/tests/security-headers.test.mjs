import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { securityHeaders } from '../src/lib/security-headers.ts';
const headers = options => Object.fromEntries(securityHeaders(options).map(h => [h.key.toLowerCase(), h.value]));
test('production headers enforce origins, clickjacking, MIME, referrer and browser capability protections', () => {
 const h = headers({production:true,supabaseUrl:'https://example.supabase.co/',apiUrl:'https://api.example.test/api'});
 const csp = h['content-security-policy'];
 for(const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-src 'none'", 'upgrade-insecure-requests']) assert.ok(csp.includes(directive),directive);
 assert.ok(csp.includes("connect-src 'self' https://example.supabase.co https://api.example.test"));
 assert.ok(!csp.includes('unsafe-eval'));assert.ok(!csp.includes('*'));assert.ok(!csp.includes('ws:'));
 assert.equal(h['x-frame-options'],'DENY');assert.equal(h['x-content-type-options'],'nosniff');assert.equal(h['referrer-policy'],'no-referrer');
 for(const capability of ['camera','microphone','geolocation','payment','usb'])assert.ok(h['permissions-policy'].includes(capability+'=()'));
 assert.equal(new Set(securityHeaders({production:true}).map(h=>h.key.toLowerCase())).size,5);
});
test('development allows local HMR and debugging without upgrading HTTP', () => {
 const csp=headers({production:false,supabaseUrl:'http://127.0.0.1:54321',apiUrl:'http://localhost:8080'})['content-security-policy'];
 assert.ok(csp.includes("'unsafe-eval'"));assert.ok(csp.includes('ws://localhost:*'));assert.ok(csp.includes('http://127.0.0.1:54321'));
 assert.ok(!csp.includes('upgrade-insecure-requests'));assert.ok(!csp.includes('https:;'));assert.ok(!csp.includes('connect-src *'));
 assert.ok(headers({production:false,siteUrl:'http://192.0.2.10:3000'})['content-security-policy'].includes('ws://192.0.2.10:3000'));
});
test('PPR and initial theme scripts retain a documented inline baseline; production preview permits loopback configuration', () => {
 const csp=headers({production:true,apiUrl:'http://127.0.0.1:8080'})['content-security-policy'];
 assert.ok(csp.includes("script-src 'self' 'unsafe-inline'"));assert.ok(csp.includes("style-src 'self' 'unsafe-inline'"));
 assert.ok(csp.includes('http://127.0.0.1:8080'));
 assert.ok(!headers({production:true,apiUrl:'http://backend:8080'})['content-security-policy'].includes('backend:8080'));
});
test('connection origin validation rejects credentials, wildcard hosts, injection and unsafe protocols without echoing inputs', () => {
 for(const value of ['https://user:do-not-echo@example.test','https://*.example.test','javascript:alert(1)','https://example.test?q=secret','https://example.test/#secret','https://example.test\r\nscript-src *','http://remote.example.test']){
  assert.throws(()=>securityHeaders({production:true,supabaseUrl:value}),error=>error.message==='Invalid public connection origin for security policy.');
 }
 const csp=headers({production:true,supabaseUrl:'https://example.test',apiUrl:'https://example.test'})['content-security-policy'];
 assert.equal(csp.split('https://example.test').length-1,1);
});
test('Next configuration applies a single baseline to every route and retains cache components', async () => {
 const config=await readFile(new URL('../next.config.ts',import.meta.url),'utf8');
 assert.match(config,/source: "\/:path\*"/);assert.match(config,/headers: securityHeaders\(/);assert.match(config,/cacheComponents: true/);assert.match(config,/poweredByHeader: false/);
});
