import { test, expect, login, workspace, organization } from '../smoke/fixtures';
import type { Page } from '@playwright/test';

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Workspace navigation' }).first().getByRole('link', { name, exact: true }).click();
}

async function switchWorkspace(page: Page, id: string) {
  const control = page.getByRole('combobox', { name: 'WORKSPACE', exact: true }).first();
  await expect.poll(() => control.evaluate(select => {
    const key = Object.keys(select).find(name => name.startsWith('__reactProps$'));
    return !!key && typeof (select as unknown as Record<string, { onChange?: unknown }>)[key].onChange === 'function';
  })).toBe(true);
  await control.selectOption(id);
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' }).first().getByRole('link', { name: 'Projects', exact: true })).toHaveAttribute('href', `/dashboard?view=projects&organizationId=${id}`);
}

async function project(page: Page, name: string) {
  await navigate(page, 'Projects');
  await page.getByRole('button', { name: 'New Project', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New project', exact: true });
  await dialog.getByLabel('Project name').fill(name);
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Open ${name} task board`, exact: true })).toBeVisible();
}

async function openProject(page: Page, name: string) {
  await page.getByRole('button', { name: `Open ${name} task board`, exact: true }).click();
  await expect(page.getByRole('button', { name: /New Task/ })).toBeVisible();
}

async function task(page: Page, title: string) {
  await page.getByRole('button', { name: /New Task/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New task', exact: true });
  await dialog.getByLabel('Title', { exact: true }).fill(title);
  await dialog.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: `View task ${title}`, exact: true })).toBeVisible();
}

async function readProject(page: Page, organizationId: string, name: string) {
  const response = await page.request.get(`/api/organizations/${organizationId}/projects`);
  expect(response.status()).toBe(200);
  const result = (await response.json()).items.find((item: { name: string }) => item.name === name);
  expect(result).toBeDefined();
  return result as { id: string };
}

test('05 Organization switching and projects', async ({ page, account }) => {
  await login(page, account);
  const alpha = await workspace(page, 'Core Alpha');
  await project(page, 'Alpha Project');
  await navigate(page, 'Settings');
  const beta = await organization(page, 'Core Beta');
  const switcher = page.getByRole('combobox', { name: 'WORKSPACE', exact: true }).first();
  await switchWorkspace(page, beta);
  await navigate(page, 'Projects');
  await expect(page.getByRole('button', { name: 'Open Alpha Project task board', exact: true })).toHaveCount(0);
  await expect(page.getByText('Your next chapter starts here.', { exact: true })).toBeVisible();
  await project(page, 'Beta Project');
  await switchWorkspace(page, alpha);
  await navigate(page, 'Projects');
  await expect(page.getByRole('button', { name: 'Open Alpha Project task board', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Beta Project task board', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(switcher).toHaveValue(alpha);
  await expect(page.getByRole('button', { name: 'Open Alpha Project task board', exact: true })).toBeVisible();
  await readProject(page, alpha, 'Alpha Project');
  await switchWorkspace(page, beta);
  await navigate(page, 'Projects');
  await expect(page).toHaveURL(new RegExp(`organizationId=${beta}`));
  await expect(page.getByRole('button', { name: 'Open Beta Project task board', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open Beta Project task board', exact: true })).toBeVisible();
  const response = await page.request.get(`/api/organizations/${beta}/projects`);
  expect(response.status()).toBe(200);
  expect((await response.json()).items.map((item: { name: string }) => item.name)).toEqual(['Beta Project']);
});

test('06 Task assignment and updates', async ({ page, account }) => {
  await login(page, account);
  const org = await workspace(page, 'Core Assignments');
  await project(page, 'Assignment Project');
  await openProject(page, 'Assignment Project');
  await task(page, 'Draft Task');
  await page.getByRole('button', { name: 'View task Draft Task', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Task details', exact: true });
  await dialog.getByLabel('Title', { exact: true }).fill('Updated Task');
  await dialog.getByLabel('Description').fill('Synthetic task update');
  await dialog.getByLabel('Priority', { exact: true }).selectOption('HIGH');
  await dialog.getByLabel('Status', { exact: true }).selectOption('IN_PROGRESS');
  await expect(dialog.getByRole('combobox', { name: 'Assignee', exact: true }).getByRole('option', { name: /Synthetic Smoke Owner/ })).toHaveCount(1);
  await dialog.getByRole('combobox', { name: 'Assignee', exact: true }).selectOption(account.userId);
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await openProject(page, 'Assignment Project');
  await expect(page.getByRole('region', { name: 'In Progress', exact: true }).getByRole('button', { name: 'View task Updated Task', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View task Updated Task', exact: true }).click();
  await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('Updated Task');
  await expect(dialog.getByLabel('Description')).toHaveValue('Synthetic task update');
  await expect(dialog.getByLabel('Priority', { exact: true })).toHaveValue('HIGH');
  await expect(dialog.getByRole('combobox', { name: 'Assignee', exact: true })).toHaveValue(account.userId);
  const saved = await readProject(page, org, 'Assignment Project');
  const response = await page.request.get(`/api/organizations/${org}/projects/${saved.id}/tasks`);
  expect(response.status()).toBe(200);
  expect((await response.json()).items).toEqual([expect.objectContaining({ title: 'Updated Task', description: 'Synthetic task update', status: 'IN_PROGRESS', priority: 'HIGH', assigneeId: account.userId })]);
});

test('07 Sprint lifecycle', async ({ page, account }) => {
  await login(page, account);
  const org = await workspace(page, 'Core Sprints');
  await project(page, 'Sprint Project');
  await openProject(page, 'Sprint Project');
  await task(page, 'Sprint Task');
  await page.getByRole('button', { name: 'New sprint', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'New sprint', exact: true });
  await create.getByLabel('Sprint name').fill('Core Sprint');
  const start = new Date();
  const end = new Date(start.getTime() + 7 * 86400000);
  await create.getByLabel('Start date').fill(start.toISOString().slice(0, 10));
  await create.getByLabel('End date').fill(end.toISOString().slice(0, 10));
  await create.getByRole('button', { name: 'Save sprint', exact: true }).click();
  await expect(create).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start sprint', exact: true })).toBeVisible();
  const saved = await readProject(page, org, 'Sprint Project');
  const base = `/api/organizations/${org}/projects/${saved.id}`;
  const sprintsResponse = await page.request.get(`${base}/sprints`);
  expect(sprintsResponse.status()).toBe(200);
  const sprint = (await sprintsResponse.json()).items.find((item: { name: string }) => item.name === 'Core Sprint');
  expect(sprint.status).toBe('PLANNED');
  await page.getByRole('combobox', { name: 'Board view', exact: true }).selectOption('backlog');
  const plan = page.getByRole('form', { name: 'Plan Sprint Task', exact: true });
  await expect(plan.getByLabel('Sprint', { exact: true }).getByRole('option', { name: /Core Sprint/ })).toHaveCount(1);
  await plan.getByLabel('Sprint', { exact: true }).selectOption(sprint.id);
  await plan.getByLabel('Story points', { exact: true }).selectOption('3');
  await plan.getByRole('button', { name: 'Save plan', exact: true }).click();
  await expect(plan).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Board view', exact: true }).selectOption(sprint.id);
  await expect(page.getByRole('form', { name: 'Plan Sprint Task', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start sprint', exact: true }).click();
  const begin = page.getByRole('dialog', { name: 'Start sprint?', exact: true });
  await begin.getByRole('button', { name: 'Confirm start', exact: true }).click();
  await expect(begin).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Complete sprint', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Move Sprint Task', exact: true }).selectOption('DONE');
  await expect(page.getByText('Task moved to Done.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Complete sprint', exact: true }).click();
  const complete = page.getByRole('dialog', { name: 'Complete sprint?', exact: true });
  await expect(complete.getByText('1 / 1 tasks completed · 3 / 3 story points completed', { exact: true })).toBeVisible();
  await complete.getByRole('button', { name: 'Confirm completion', exact: true }).click();
  await expect(complete).toHaveCount(0);
  await expect(page.getByText('Sprint completed. The original progress snapshot has been saved.', { exact: true })).toBeVisible();
  await page.reload();
  await openProject(page, 'Sprint Project');
  await page.getByRole('combobox', { name: 'Board view', exact: true }).selectOption(sprint.id);
  await expect(page.getByText('1 / 1 tasks completed · 3 / 3 story points completed', { exact: true })).toBeVisible();
  const response = await page.request.get(`${base}/sprints/${sprint.id}`);
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual(expect.objectContaining({ status: 'COMPLETED', progress: expect.objectContaining({ totalTasks: 1, completedTasks: 1, totalStoryPoints: 3, completedStoryPoints: 3 }) }));
  const history = await page.request.get(`${base}/sprints/${sprint.id}/history`);
  expect(history.status()).toBe(200);
  expect((await history.json()).items.map((item: { action: string }) => item.action)).toEqual(expect.arrayContaining(['CREATED', 'STARTED', 'COMPLETED']));
});
