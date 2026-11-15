import { test as base, expect, login } from '../smoke/fixtures';
import type { BrowserContext, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

type Account = { email: string; password: string; userId: string };
type Scenario = { organizationId: string; foreignOrganizationId: string; owner: Account; member: Account; outsider: Account };
export const test = base.extend<{ scenario: Scenario; actorPage: (account: Account) => Promise<Page> }>({
  scenario: async ({}, provide, info) => {
    const file = process.env.PROJECTFLOW_E2E_CONFIG;
    if (!file) throw new Error('Owned expanded fixture required.');
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data.suite !== 'expanded') throw new Error('Expanded suite required.');
    const scenario = data.expandedFixtures[info.title.slice(0, 2)] as Scenario;
    if (!scenario?.member.email.endsWith('@example.test')) throw new Error('Synthetic scenario missing.');
    await provide(scenario);
  },
  actorPage: async ({ browser, baseURL }, provide) => {
    if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1') throw new Error('Owned loopback site required.');
    const contexts: BrowserContext[] = [];
    try {
      await provide(async account => {
        const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });
        contexts.push(context);
        await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort('blockedbyclient'));
        const page = await context.newPage();
        await login(page, account);
        return page;
      });
    } finally {
      const results = await Promise.allSettled(contexts.map(context => context.close()));
      if (results.some(result => result.status === 'rejected')) throw new Error('Expanded actor context cleanup failed.');
    }
  },
});
export { expect, login };
