import { test as base, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Account = { email: string; password: string; userId: string };
type Runtime = { site: string; runId: string; accounts: Record<string, Account> };
function runtime(): Runtime {
  const file = process.env.PROJECTFLOW_E2E_CONFIG;
  if (!file) throw new Error('Owned E2E fixture missing.');
  return JSON.parse(readFileSync(file, 'utf8'));
}

export const test = base.extend<{ account: Account; isolatedBrowser: void }>({
  account: async ({}, provide, info) => {
    const account = runtime().accounts[info.title.slice(0, 2)];
    if (!account?.email.endsWith('@example.test') || !account.password || !account.userId) {
      throw new Error('Synthetic account missing.');
    }
    await provide(account);
  },
  isolatedBrowser: [async ({ context, page }, provide, info) => {
    const origin = new URL(runtime().site).origin;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin ? route.continue() : route.abort('blockedbyclient');
    });
    try {
      await provide();
    } finally {
      if (info.status !== info.expectedStatus && !page.isClosed()) {
        await page.screenshot({
          path: join(info.outputDir, 'failure.png'),
          mask: [page.locator('input, nextjs-portal')],
          timeout: 5000,
        });
      }
    }
  }, { auto: true }],
});
export { expect };

export async function login(page: Page, account: Account) {
  await page.goto('/login');
  // A visible streamed form need not be hydrated yet. Wait for the real action;
  // do not inject credentials or alter event handlers/application behavior.
  await expect.poll(() => page.getByRole('button', { name: /^Sign in/ }).evaluate(button => {
    const form = (button as HTMLButtonElement).form;
    if (!form) return false;
    const props = Object.keys(form).find(key => key.startsWith('__reactProps$'));
    return !!props && typeof (form as unknown as Record<string, { action?: unknown }>)[props].action === 'function';
  })).toBe(true);
  await page.getByLabel('Email address', { exact: true }).fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('main')).toBeVisible();
  await identity(page, account.userId);
}

export async function identity(page: Page, id: string) {
  const response = await page.request.get('/api/users/me');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ id });
}

export async function workspace(page: Page, name: string) {
  await page.getByLabel('Full name', { exact: true }).fill('Synthetic Smoke Owner');
  await page.getByRole('button', { name: 'Create My Profile', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create My Profile', exact: true })).toHaveCount(0);
  return organization(page, name);
}

export async function organization(page: Page, name: string) {
  await page.getByLabel('Organization name', { exact: true }).fill(name);
  await expect(page.getByLabel('Workspace slug', { exact: true })).not.toBeEmpty();
  await page.getByRole('button', { name: 'Create Organization', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'WORKSPACE', exact: true }).first()).toContainText(name);
  const response = await page.request.get('/api/organizations');
  expect(response.status()).toBe(200);
  const data = await response.json();
  const organization = data.items.find((item: { name: string }) => item.name === name);
  expect(organization).toBeDefined();
  expect(organization.membershipRole).toBe('OWNER');
  return organization.id as string;
}
