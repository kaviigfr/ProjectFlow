// Harness-owned browser server gives Python a fenced PID even if tests time out.
import { chromium } from '@playwright/test';
import { readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
const server = await chromium.launchServer({ host: '127.0.0.1', port: 0, headless: true, executablePath: config.executablePath ?? undefined });
const registry = join(config.directory, 'browser-process.json');
await writeFile(registry, JSON.stringify({ runId: config.runId, pid: server.process().pid }), { mode: 0o600 });
await writeFile(join(config.directory, 'browser-endpoint.json'), JSON.stringify({ endpoint: server.wsEndpoint() }), { mode: 0o600 });
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await server.close();
  await rm(registry, { force: true });
}
process.on('SIGTERM', () => { void stop(); });
process.on('SIGINT', () => { void stop(); });
await new Promise(resolve => server.on('close', resolve));
