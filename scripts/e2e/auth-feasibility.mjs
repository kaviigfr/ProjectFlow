// One real-browser feasibility probe, not a Playwright suite. Secrets stay in memory.
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { generateKeyPairSync, randomUUID, sign, createPublicKey, verify } from 'node:crypto';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { devToolsConnection, trackBrowser } from '../../frontend/tests/helpers/browser-lifecycle.mjs';

const [mode, file] = process.argv.slice(2);
const config = JSON.parse(await readFile(file, 'utf8'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await check()) return; } catch { /* Navigation can replace the JS context. */ }
    await pause(100);
  }
  throw new Error('Owned spike browser readiness deadline');
}
function assert(value) { if (!value) throw new Error('Spike assertion failed'); }

if (mode === 'keys') {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...privateKey.export({ format: 'jwk' }), kid: randomUUID(), alg: 'ES256', use: 'sig', key_ops: ['sign', 'verify'] };
  const jwt = role => {
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const data = encode({ alg: 'ES256', typ: 'JWT', kid: jwk.kid }) + '.' + encode({ role, iss: config.issuer, aud: 'authenticated', iat: now, exp: now + 3600 });
    return data + '.' + sign('sha256', Buffer.from(data), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  };
  await writeFile(config.keyFile, JSON.stringify({ keys: [jwk], anon: jwt('anon'), admin: jwt('service_role') }), { mode: 0o600 });
} else if (mode === 'verify') {
  const [h, p, signature] = config.token.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  const key = config.jwks.keys.find(k => k.kid === header.kid);
  assert(header.alg === 'ES256' && key && !key.d);
  assert(verify('sha256', Buffer.from(h + '.' + p), { key: createPublicKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  assert(payload.iss === config.issuer && payload.aud === 'authenticated' && payload.sub === config.userId && payload.exp > Date.now() / 1000);
  process.stdout.write(JSON.stringify({ realAuthEs256Signature: true, issuerAudienceSubjectExpiry: true }));
} else if (mode === 'browser') {
  const directory = await mkdtemp(join(config.directory, 'browser-'));
  const registry = join(config.directory, 'browser-process.json');
  let connection, lifecycle;
  let stage = 'browser-startup';
  let inspect;
  try {
    const browser = spawn(config.chrome, ['--headless=new', '--no-first-run', '--disable-background-networking', '--disable-default-apps', '--disable-extensions', '--disable-sync', '--disable-gpu', '--password-store=basic', '--use-mock-keychain', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + directory, 'about:blank'], { detached: true, stdio: ['ignore', 'ignore', 'ignore'] });
    lifecycle = trackBrowser(browser);
    await writeFile(registry, JSON.stringify({ pid: browser.pid, runId: config.runId }), { mode: 0o600 });
    let page;
    await until(async () => {
      if (lifecycle.closed || lifecycle.error) throw new Error('Browser startup failed');
      const port = (await readFile(join(directory, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
      const pages = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(2000) })).json();
      page = pages.find(p => p.type === 'page'); return !!page;
    });
    connection = devToolsConnection(new WebSocket(page.webSocketDebuggerUrl));
    await connection.ready;
    async function evaluate(expression) {
      const r = await connection.command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('Browser evaluation failed');
      return r.result.value;
    }
    inspect = evaluate;
    stage = 'login-form';
    await connection.command('Page.navigate', { url: config.site + '/login' });
    await until(() => evaluate('!!document.querySelector("input[name=email]") && !!document.querySelector("input[name=password]")'));
    // Visible SSR HTML precedes hydration. Wait for React's actual form action
    // before entering credentials, so reconciliation cannot replace the fields.
    await until(() => evaluate(`(() => { const f=document.querySelector('form'); const k=f&&Object.keys(f).find(k=>k.startsWith('__reactProps$')); return document.readyState==='complete' && !!k && typeof f[k].action==='function'; })()`));
    await evaluate('document.querySelector("input[name=email]").focus()');
    await connection.command('Input.insertText', { text: config.email });
    await evaluate('document.querySelector("input[name=password]").focus()');
    await connection.command('Input.insertText', { text: config.password });
    assert(await evaluate(`document.querySelector('input[name=email]').value===${JSON.stringify(config.email)} && document.querySelector('input[name=password]').value===${JSON.stringify(config.password)} && document.querySelector('form').checkValidity()`));
    await evaluate('document.querySelector("button[type=submit]").click()');
    stage = 'login-dashboard-navigation';
    const identityCheck = `fetch('/api/users/me',{cache:'no-store'}).then(async r=>r.status===200&&(await r.json()).id===${JSON.stringify(config.userId)})`;
    await until(() => evaluate(`location.pathname==='/dashboard' && !!document.querySelector('#workspace-main')`));
    stage = 'authenticated-identity-and-cookies';
    assert(await evaluate(identityCheck));
    const cookies = (await connection.command('Network.getAllCookies')).cookies.filter(c => c.name.startsWith('sb-') && c.name.includes('auth-token'));
    assert(cookies.length > 0 && cookies.every(c => c.httpOnly && c.sameSite === 'Lax'));
    assert(await evaluate("fetch('/api/users/me',{credentials:'omit'}).then(r=>r.status===401)"));
    stage = 'profile-form';
    await until(() => evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Create My Profile')"));
    await evaluate("document.querySelector('.onboarding-card input').focus()");
    await connection.command('Input.insertText', { text: 'Isolated Spike User' });
    await until(() => evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Create My Profile'&&!b.disabled)"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Create My Profile').click()");
    stage = 'profile-persistence';
    await until(() => evaluate("![...document.querySelectorAll('button')].some(b=>b.textContent==='Create My Profile') && document.body.textContent.includes('Isolated Spike User')"));
    await connection.command('Page.reload');
    stage = 'reload-session';
    await until(() => evaluate("!!document.querySelector('#workspace-main') && document.body.textContent.includes('Isolated Spike User')"));
    assert(await evaluate(identityCheck));
    process.stdout.write(JSON.stringify({ actualUiLogin: true, nextToSpringIdentity: true, httpOnlySameSiteLax: true, secureCookieFlag: cookies.every(c => c.secure), anonymousNextDenied: true, profileUiProvisioned: true, reloadSession: true }));
  } catch (error) {
    // Fixed checkpoint only, never DOM contents, credentials or cookie values.
    process.stderr.write(JSON.stringify({ browserFailureStage: stage }) + '\n');
    if (inspect) {
      try {
        const flags = await inspect(`(() => { const text=document.body.textContent; return {
          stillOnLogin:location.pathname==='/login', onDashboard:location.pathname==='/dashboard',
          authNotConfigured:text.includes('Authentication is not configured'),
          loginConfigError:text.includes('authentication configuration issue'),
          invalidCredentials:text.includes('Check your email and password'),
          temporaryAuthError:text.includes('temporarily unavailable'),
          formDisabled:!!document.querySelector('fieldset[disabled]')
        }; })()`);
        process.stderr.write(JSON.stringify({ browserFlags: flags }) + '\n');
      } catch { /* No DOM or secrets are emitted on context failure. */ }
    }
    throw error;
  } finally {
    // Do not erase a profile until the owned browser process group has stopped.
    await lifecycle?.stop(connection ? () => connection.command('Browser.close') : undefined);
    await connection?.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await rm(registry, { force: true });
  }
} else {
  throw new Error('Unknown feasibility mode');
}
