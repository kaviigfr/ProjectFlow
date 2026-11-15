import { test, expect, identity, login, workspace } from './fixtures';

test('01 Anonymous boundaries', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  expect((await page.request.get('/api/users/me')).status()).toBe(401);
  await expect(page.locator('#workspace-main')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('WORKSPACE', { exact: true })).toHaveCount(0);
});

test('02 Login persistence and logout', async ({ page, account, context }) => {
  await login(page, account);
  const cookies = (await context.cookies()).filter(cookie => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'));
  expect(cookies.length).toBeGreaterThan(0);
  expect(cookies.every(cookie => cookie.httpOnly && cookie.sameSite === 'Lax')).toBe(true);
  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
  await identity(page, account.userId);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get('/api/users/me')).status()).toBe(401);
  expect((await context.cookies()).filter(cookie => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token')).length).toBe(0);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#workspace-main')).toHaveCount(0);
});

test('03 First workspace', async ({ page, account }) => {
  await login(page, account);
  const name = 'Smoke First Workspace';
  const id = await workspace(page, name);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'WORKSPACE', exact: true }).first()).toContainText(name);
  await expect(page.getByText('Synthetic Smoke Owner', { exact: true })).toBeVisible();
  const data = await (await page.request.get('/api/organizations')).json();
  expect(data.items.find((item: { id: string }) => item.id === id)?.membershipRole).toBe('OWNER');
});

test('04 Project to task workflow', async ({ page, account }) => {
  await login(page, account);
  const organizationId = await workspace(page, 'Smoke Workflow Workspace');
  await page.getByRole('navigation', { name: 'Workspace navigation' }).first().getByRole('link', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'New Project', exact: true }).click();
  const projectDialog = page.getByRole('dialog', { name: 'New project', exact: true });
  await projectDialog.getByLabel('Project name').fill('Smoke Project');
  await projectDialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(projectDialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Open Smoke Project task board', exact: true }).click();
  await page.getByRole('button', { name: /New Task/ }).click();
  const taskDialog = page.getByRole('dialog', { name: 'New task', exact: true });
  await taskDialog.getByLabel('Title', { exact: true }).fill('Smoke Task');
  await taskDialog.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(taskDialog).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Move Smoke Task', exact: true }).selectOption('DONE');
  await expect(page.getByRole('region', { name: 'Done', exact: true }).getByRole('button', { name: 'View task Smoke Task', exact: true })).toBeVisible();
  await expect(page.getByText('Task moved to Done.', { exact: true })).toBeVisible();
  // Reopen via existing Projects navigation after reload; board selection is
  // component state, not a persistent URL feature.
  await page.reload();
  await page.getByRole('button', { name: 'Open Smoke Project task board', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Done', exact: true }).getByRole('button', { name: 'View task Smoke Task', exact: true })).toBeVisible();
  const projects = await (await page.request.get(`/api/organizations/${organizationId}/projects`)).json();
  const project = projects.items.find((item: { name: string }) => item.name === 'Smoke Project');
  expect(project).toBeDefined();
  const tasks = await (await page.request.get(`/api/organizations/${organizationId}/projects/${project.id}/tasks`)).json();
  expect(tasks.items.find((item: { title: string }) => item.title === 'Smoke Task')?.status).toBe('DONE');
});
