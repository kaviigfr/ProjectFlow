import { expect, type Page, type Locator } from '@playwright/test';

export async function go(page: Page, org: string, view = 'projects', project?: string, task?: string) {
  const query = new URLSearchParams({ view, organizationId: org });
  if (project) query.set('projectId', project);
  if (task) query.set('taskId', task);
  await page.goto('/dashboard?' + query);
  await expect(page.getByRole('main')).toBeVisible();
}

// Use actual browser fetch so Origin/Sec-Fetch-Site are valid. A 403 in these
// negative tests must not be a missing-Origin CSRF rejection from an API client.
export async function call(page: Page, path: string, method = 'GET', body?: object) {
  return page.evaluate(async ({ path, method, body }) => {
    const response = await fetch(path, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, { path, method, body });
}

export async function read(page: Page, path: string) {
  const response = await call(page, path);
  expect(response.status).toBe(200);
  return response.body;
}

export async function clickHydrated(control: Locator) {
  await expect.poll(() => control.evaluate(element => {
    const key = Object.keys(element).find(key => key.startsWith('__reactProps$'));
    return !!key && typeof (element as unknown as Record<string, { onClick?: unknown }>)[key].onClick === 'function';
  })).toBe(true);
  await control.click();
}

export async function selectHydrated(control: Locator, value: string) {
  await expect.poll(() => control.evaluate(element => {
    const key = Object.keys(element).find(key => key.startsWith('__reactProps$'));
    return !!key && typeof (element as unknown as Record<string, { onChange?: unknown }>)[key].onChange === 'function';
  })).toBe(true);
  await control.selectOption(value);
  await expect(control).toHaveValue(value);
}

export async function createWork(page: Page, org: string, suffix: string) {
  await go(page, org);
  await page.getByRole('button', { name: 'New Project', exact: true }).click();
  const project = page.getByRole('dialog', { name: 'New project', exact: true });
  await project.getByLabel('Project name').fill('Private project ' + suffix);
  await project.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(project).toHaveCount(0);
  await page.getByRole('button', { name: `Open Private project ${suffix} task board`, exact: true }).click();
  await page.getByRole('button', { name: /New Task/ }).click();
  const task = page.getByRole('dialog', { name: 'New task', exact: true });
  await task.getByLabel('Title', { exact: true }).fill('Private task ' + suffix);
  await task.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(task).toHaveCount(0);
  await expect(page.getByRole('button', { name: `View task Private task ${suffix}`, exact: true })).toBeVisible();
  const projects = await read(page, `/api/organizations/${org}/projects`);
  expect(projects.items).toHaveLength(1);
  const projectId = projects.items[0].id as string;
  const tasks = await read(page, `/api/organizations/${org}/projects/${projectId}/tasks`);
  expect(tasks.items).toHaveLength(1);
  return { projectId, taskId: tasks.items[0].id as string, base: `/api/organizations/${org}/projects/${projectId}`, title: 'Private task ' + suffix };
}

export async function newSprint(page: Page, name: string) {
  await page.getByRole('button', { name: 'New sprint', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New sprint', exact: true });
  await dialog.getByLabel('Sprint name').fill(name);
  const start = new Date();
  await dialog.getByLabel('Start date').fill(start.toISOString().slice(0, 10));
  await dialog.getByLabel('End date').fill(new Date(start.getTime() + 604800000).toISOString().slice(0, 10));
  await dialog.getByRole('button', { name: 'Save sprint', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start sprint', exact: true })).toBeVisible();
}
