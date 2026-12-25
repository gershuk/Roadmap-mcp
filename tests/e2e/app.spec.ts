import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

interface CreatedProject {
  id: string;
  name: string;
}

async function createProjectViaApi(request: APIRequestContext, name: string): Promise<CreatedProject> {
  const response = await request.post('/api/projects', {
    data: {
      name,
      description: 'Created for Playwright E2E tests',
      projectType: 'roadmap',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    },
  });

  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as { success: boolean; data: CreatedProject };
  expect(payload.success).toBe(true);
  return payload.data;
}

async function openProject(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: `Open project ${name}` }).click();
}

async function findTaskByTitle(request: APIRequestContext, projectId: string, title: string) {
  const response = await request.get(`/api/tasks?projectId=${projectId}&includeCompleted=true`);
  expect(response.ok()).toBeTruthy();
  const items = (await response.json()) as Array<{ task: { id: string; title: string; status: string; priority: string } }>;
  return items.find((item) => item.task.title === title)?.task;
}

test.describe('Roadmap web workspace', () => {
  test('renders the workspace shell and empty board', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('h1')).toHaveText('Roadmap');
    await expect(page.getByRole('button', { name: 'All Projects' })).toBeVisible();
    await expect(page.getByTitle('New Project')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Kanban' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Graph', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'TODO' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add task to TODO' })).toBeVisible();
  });

  test('creates a project from the sidebar and keeps it after reload', async ({ page, request }) => {
    await page.goto('/');
    await page.getByTitle('New Project').click();

    const dialog = page.getByRole('dialog', { name: 'Create New Project' });
    await dialog.getByPlaceholder('Project name').fill('E2E Project');
    await dialog.getByPlaceholder('Project description').fill('Created through the web UI');
    await dialog.locator('select').selectOption('kanban');
    await dialog.getByRole('button', { name: 'Create Project' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open project E2E Project' })).toBeVisible();

    const projectsResponse = await request.get('/api/projects');
    expect(projectsResponse.ok()).toBeTruthy();
    const projects = (await projectsResponse.json()) as Array<{ project: { name: string; projectType: string } }>;
    expect(projects.some((entry) => entry.project.name === 'E2E Project' && entry.project.projectType === 'kanban')).toBe(true);

    await page.reload();
    await expect(page.getByRole('button', { name: 'Open project E2E Project' })).toBeVisible();
  });

  test('creates, edits and moves a task on the kanban board', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Kanban Project');
    await openProject(page, project.name);

    await page.getByRole('button', { name: 'Add task to TODO' }).click();
    const createDialog = page.getByRole('dialog', { name: 'Create New Task' });
    await createDialog.getByPlaceholder('Enter task title').fill('Draft Playwright tests');
    await createDialog.getByPlaceholder('Enter task description (optional)').fill('Cover the kanban flow');
    await createDialog.locator('select').selectOption('high');
    await createDialog.getByPlaceholder('Who is working on it?').fill('Cline');
    await createDialog.getByRole('button', { name: 'Create Task' }).click();

    await expect(createDialog).toBeHidden();
    await expect(page.getByText('Draft Playwright tests')).toBeVisible();

    const createdTask = await findTaskByTitle(request, project.id, 'Draft Playwright tests');
    expect(createdTask).toMatchObject({ status: 'todo', priority: 'high' });

    await page.getByText('Draft Playwright tests').click();
    const editDialog = page.getByRole('dialog', { name: 'Edit Task' });
    await editDialog.locator('input[type="text"]').first().fill('Ship Playwright tests');
    await editDialog.getByRole('button', { name: 'Task status' }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();

    await expect(editDialog).toBeHidden();
    await expect(page.getByText('Ship Playwright tests')).toBeVisible();

    const updatedTask = await findTaskByTitle(request, project.id, 'Ship Playwright tests');
    expect(updatedTask).toMatchObject({ title: 'Ship Playwright tests', status: 'done', priority: 'high' });
  });

  test('applies a built-in project template', async ({ page, request }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Project Templates' }).click();

    const dialog = page.getByRole('dialog', { name: 'Project Templates' });
    const templateCard = dialog.locator('div.rounded-xl.border').filter({ hasText: 'Web Application' });
    await expect(templateCard).toBeVisible();
    await templateCard.getByRole('button', { name: 'Apply' }).click();
    await templateCard.getByPlaceholder('Project name').fill('Template Roadmap');
    await templateCard.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('button', { name: 'Open project Template Roadmap' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close project templates' }).click();
    await expect(dialog).toBeHidden();

    const projectsResponse = await request.get('/api/projects');
    const projects = (await projectsResponse.json()) as Array<{ project: { id: string; name: string }; taskCount: number }>;
    const created = projects.find((entry) => entry.project.name === 'Template Roadmap');
    expect(created).toBeDefined();
    expect(created?.taskCount).toBeGreaterThan(0);
  });

  test('creates a tag in the tag manager', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Tag Project');
    await openProject(page, project.name);

    await page.getByRole('button', { name: /Manage Tags/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Manage Tags' });
    await dialog.getByPlaceholder('Tag name...').fill('frontend');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect(dialog.getByText('Existing Tags (1)')).toBeVisible();
    await expect(dialog.getByText('frontend')).toBeVisible();

    const tagsResponse = await request.get(`/api/projects/${project.id}/tags`);
    const tagsPayload = (await tagsResponse.json()) as { data: Array<{ name: string }> };
    expect(tagsPayload.data.some((tag) => tag.name === 'frontend')).toBe(true);
  });
});
