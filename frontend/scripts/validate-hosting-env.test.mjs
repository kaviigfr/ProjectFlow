import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { validateHostingEnv } from './validate-hosting-env.mjs';
const valid = () => ({
  NEXT_PUBLIC_SUPABASE_URL: 'https://auth.example.test',
  NEXT_PUBLIC_API_URL: 'https://api.example.test',
  NEXT_PUBLIC_SITE_URL: 'https://site.example.test',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_fixture',
});
test('accepts HTTPS configuration without privileged credentials', () => {
  assert.doesNotThrow(() => validateHostingEnv(valid()));
});
test('rejects insecure origins, URL credentials, paths, fragments and missing config', () => {
  for (const value of ['http://api.example.test', 'https://user:synthetic@api.example.test',
    'https://api.example.test/private', 'https://api.example.test#token', '']) {
    assert.throws(() => validateHostingEnv({ ...valid(), NEXT_PUBLIC_API_URL: value }));
  }
});
test('rejects service-role style keys and sensitive public variable names', () => {
  assert.throws(() => validateHostingEnv({ ...valid(), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'eyJsynthetic' }));
  assert.throws(() => validateHostingEnv({ ...valid(), NEXT_PUBLIC_DB_PASSWORD: 'synthetic-only' }));
});
test('CLI fails closed without echoing secret values', () => {
  const marker = 'synthetic-not-for-output';
  const result = spawnSync(process.execPath, [new URL('./validate-hosting-env.mjs', import.meta.url).pathname],
    { env: { ...valid(), NEXT_PUBLIC_API_URL: marker }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.ok(!(result.stdout + result.stderr).includes(marker));
});
