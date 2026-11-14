import { rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

export async function bounded(promise, milliseconds, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

// Attach at spawn time: exitCode stays null after a signal, and 'exit' can precede
// inherited stdio/child shutdown. Never attach a fresh exit listener during teardown.
export function trackBrowser(browser, { processGroup = process.platform !== 'win32', signal = process.kill } = {}) {
  let closed = false, spawnError;
  const close = new Promise(resolve => browser.once('close', () => { closed = true; resolve(); }));
  browser.on('error', error => { spawnError = error; });
  const groupAlive = () => {
    if (!processGroup || !browser.pid) return false;
    try { signal(-browser.pid, 0); return true; }
    catch (error) { if (error.code === 'ESRCH') return false; throw error; }
  };
  const alive = () => !closed || groupAlive();
  const send = name => {
    if (processGroup && browser.pid) {
      try { signal(-browser.pid, name); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    } else if (!closed && browser.pid) browser.kill(name);
  };
  const wait = async milliseconds => {
    const deadline = Date.now() + milliseconds;
    while (alive() && Date.now() < deadline) await delay(20);
    return !alive();
  };
  let stopping;
  return {
    get error() { return spawnError; },
    get closed() { return closed; },
    stop(requestClose, { graceMs = 3000, terminateMs = 2000, killMs = 2000 } = {}) {
      return stopping ??= (async () => {
        if (!alive()) return;
        if (requestClose && browser.exitCode === null && browser.signalCode === null) {
          // Browser.close may disconnect before its reply. Process/group termination
          // is the authoritative result, not a successful CDP acknowledgment.
          try { await bounded(Promise.resolve(requestClose()), 1000, 'Browser.close did not respond'); } catch {}
          if (await wait(graceMs)) return;
        }
        send('SIGTERM');
        if (await wait(terminateMs)) return;
        send('SIGKILL');
        if (!await wait(killMs)) throw new Error('Owned browser process/group did not stop; profile retained.');
        await bounded(close, killMs, 'Browser stdio did not close');
      })();
    },
  };
}

export function devToolsConnection(socket, { timeout = 10000 } = {}) {
  let sequence = 0, disconnected = false;
  const pending = new Map();
  const rejectPending = error => {
    disconnected = true;
    for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(error); }
    pending.clear();
  };
  let readyResolve, readyReject, closedResolve;
  const closed = new Promise(resolve => { closedResolve = resolve; });
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const readyTimer = setTimeout(() => readyReject(new Error('DevTools connection did not open')), timeout);
  socket.addEventListener('open', () => { clearTimeout(readyTimer); readyResolve(); }, { once: true });
  socket.addEventListener('close', () => {
    clearTimeout(readyTimer); readyReject(new Error('DevTools connection closed before opening'));
    rejectPending(new Error('DevTools connection closed')); closedResolve();
  }, { once: true });
  socket.addEventListener('error', () => {
    clearTimeout(readyTimer); readyReject(new Error('DevTools connection failed'));
    rejectPending(new Error('DevTools connection failed'));
  });
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); }
    catch { rejectPending(new Error('Invalid DevTools response')); return; }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id); clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(message.error.message)); else entry.resolve(message.result);
  });
  if (socket.readyState === 1) { clearTimeout(readyTimer); readyResolve(); }
  // Startup can fail before browserFixture awaits ready; retain the rejection for
  // the caller without producing a detached unhandled rejection during cleanup.
  ready.catch(() => {});
  return {
    ready,
    command(method, params = {}) {
      if (disconnected || socket.readyState !== 1) return Promise.reject(new Error('DevTools connection is not open'));
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`DevTools command ${method} timed out`)); }, timeout);
        pending.set(id, { resolve, reject, timer });
        try { socket.send(JSON.stringify({ id, method, params })); }
        catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
      });
    },
    async close() {
      rejectPending(new Error('DevTools fixture closed'));
      clearTimeout(readyTimer);
      if (socket.readyState === 3) return;
      socket.close();
      await bounded(closed, timeout, 'DevTools socket did not close');
    },
  };
}

export async function cleanupBrowserFixture({ stopBrowser, closeConnection, closeServer, directory, remove = rm }) {
  const errors = [];
  let stopped = true;
  try { await stopBrowser?.(); } catch (error) { stopped = false; errors.push(error); }
  for (const operation of [closeConnection, closeServer]) {
    try { await operation?.(); } catch (error) { errors.push(error); }
  }
  if (stopped) {
    // Only after writers and connections are stopped: tolerate bounded filesystem
    // release latency. Node propagates a persistent ENOTEMPTY/EBUSY/EPERM failure.
    try { await remove(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
    catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, 'Browser fixture cleanup failed');
}
