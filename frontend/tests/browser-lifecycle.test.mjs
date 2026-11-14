import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { stat } from 'node:fs/promises';
import { trackBrowser, devToolsConnection, cleanupBrowserFixture } from './helpers/browser-lifecycle.mjs';
import { browserFixture, chromeAvailable, until, clickButton } from './helpers/browser.mjs';

function processFixture() {
  const browser = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null });
  let alive = true;
  const signals = [];
  const lifecycle = trackBrowser(browser, { processGroup: true, signal(pid, name) {
    assert.equal(pid, -12345);
    if (name === 0) { if (!alive) throw Object.assign(new Error(), { code: 'ESRCH' }); }
    else signals.push(name);
  } });
  return { browser, lifecycle, signals, finish() { alive = false; browser.emit('close'); } };
}
class Socket extends EventTarget {
  readyState = 1;
  sent = [];
  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}

test('shutdown waits for child/stdio closure after parent exit', async () => {
  const f = processFixture();
  let stopped = false;
  const stopping = f.lifecycle.stop(() => { f.browser.exitCode = 0; f.browser.emit('exit', 0); }).then(() => { stopped = true; });
  await Promise.resolve();
  assert.equal(stopped, false);
  f.finish(); await stopping;
  assert.deepEqual(f.signals, []);
  await f.lifecycle.stop();
});
test('already signaled and closed browser does not wait for a missed exit event', async () => {
  const f = processFixture(); f.browser.signalCode = 'SIGTERM'; f.finish();
  await f.lifecycle.stop(); assert.deepEqual(f.signals, []);
});
test('persistent owned process failure is visible after bounded escalation', async () => {
  const f = processFixture();
  await assert.rejects(f.lifecycle.stop(undefined, { terminateMs: 1, killMs: 1 }), /did not stop/);
  assert.deepEqual(f.signals, ['SIGTERM', 'SIGKILL']); f.finish();
});
test('spawn errors are retained and a closed failed spawn can be cleaned', async () => {
  const browser = Object.assign(new EventEmitter(), { pid: undefined });
  const lifecycle = trackBrowser(browser); const error = new Error('spawn failed');
  browser.emit('error', error); browser.emit('close');
  assert.equal(lifecycle.error, error); await lifecycle.stop();
});
test('disconnect rejects pending and future DevTools commands', async () => {
  const socket = new Socket(), connection = devToolsConnection(socket);
  await connection.ready;
  const pending = assert.rejects(connection.command('Runtime.evaluate'), /closed/);
  socket.close(); await pending;
  await assert.rejects(connection.command('Runtime.evaluate'), /not open/);
});
test('DevTools commands have a deadline and propagate send failures', async () => {
  const socket = new Socket(), connection = devToolsConnection(socket, { timeout: 20 });
  await assert.rejects(connection.command('Runtime.evaluate'), /timed out/);
  socket.send = () => { throw new Error('send failed'); };
  await assert.rejects(connection.command('Runtime.evaluate'), /send failed/);
  await connection.close();
});
test('DevTools responses resolve and explicit cleanup rejects pending work', async () => {
  const socket = new Socket(), connection = devToolsConnection(socket);
  const result = connection.command('Runtime.evaluate');
  socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id: socket.sent[0].id, result: { value: 1 } }) }));
  assert.deepEqual(await result, { value: 1 });
  const pending = assert.rejects(connection.command('Runtime.evaluate'), /fixture closed/);
  await connection.close(); await pending;
});
test('profile removal follows shutdown and persistent cleanup failures are reported', async () => {
  const order = []; let release;
  const stopped = new Promise(resolve => { release = resolve; });
  const error = Object.assign(new Error('directory still occupied'), { code: 'ENOTEMPTY' });
  const result = assert.rejects(cleanupBrowserFixture({ directory: '/fixture',
    stopBrowser: async () => { order.push('stop'); await stopped; },
    closeConnection: () => order.push('connection'), closeServer: () => order.push('server'),
    remove: async (path, options) => {
      order.push('remove'); assert.equal(path, '/fixture');
      assert.deepEqual(options, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); throw error;
    },
  }), e => e instanceof AggregateError && e.errors.includes(error));
  assert.deepEqual(order, ['stop']); release(); await result;
  assert.deepEqual(order, ['stop', 'connection', 'server', 'remove']);
});
test('failed shutdown retains profile and still closes other resources', async () => {
  const order = [];
  await assert.rejects(cleanupBrowserFixture({ directory: '/fixture',
    stopBrowser() { throw new Error('cannot stop'); }, closeConnection: () => order.push('connection'),
    closeServer: () => order.push('server'), remove: () => order.push('remove'),
  }), AggregateError);
  assert.deepEqual(order, ['connection', 'server']);
});
test('real browser shutdown cancels pending evaluation and removes its profile', { skip: !chromeAvailable, timeout: 30000 }, async t => {
  const fixture = await browserFixture(t, 'window.fixtureReady=true;');
  await until(() => fixture.evaluate('window.fixtureReady===true'), 'fixture did not load');
  assert.ok((await stat(fixture.directory)).isDirectory());
  const pending = assert.rejects(fixture.evaluate('new Promise(()=>{})'), error => !error.message.includes('timed out'));
  const closing = fixture.close(); assert.equal(fixture.close(), closing);
  await closing; await pending;
  await assert.rejects(stat(fixture.directory), { code: 'ENOENT' });
});

test('button interaction waits for mounted and enabled controls and clicks once', { skip: !chromeAvailable, timeout: 30000 }, async t => {
  const { evaluate } = await browserFixture(t, 'window.clicks=0;window.ready=true;');
  await until(() => evaluate('window.ready===true'), 'fixture did not load');
  let probes = 0;
  const clicking = clickButton(async expression => { const value = await evaluate(expression); probes++; return value; }, 'Confirm');
  await until(() => probes > 0, 'missing-button readiness was not checked');
  assert.equal(await evaluate('window.clicks'), 0);
  await evaluate(`const button=document.createElement('button');button.textContent='Confirm';button.disabled=true;button.onclick=()=>window.clicks++;document.body.append(button);`);
  const before = probes;
  await until(() => probes > before, 'disabled-button readiness was not checked');
  assert.equal(await evaluate('window.clicks'), 0);
  await evaluate(`document.querySelector('button').disabled=false`);
  await clicking;
  assert.equal(await evaluate('window.clicks'), 1);
  await assert.rejects(clickButton(evaluate, 'Missing control', { timeout: 50 }), /Button not ready: Missing control/);
});
