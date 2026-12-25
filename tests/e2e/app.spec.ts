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

async function createTaskViaApi(
  request: APIRequestContext,
  projectId: string,
  title: string,
  overrides: Record<string, unknown> = {}
): Promise<{ id: string; title: string; status: string }> {
  const response = await request.post('/api/tasks', {
    data: {
      projectId,
      title,
      description: 'Created for Playwright E2E tests',
      status: 'todo',
      priority: 'medium',
      tags: [],
      ...overrides,
    },
  });

  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as { success: boolean; data: { id: string; title: string; status: string } };
  expect(payload.success).toBe(true);
  return payload.data;
}

test.describe('Roadmap web workspace', () => {
  test('renders the workspace shell and empty board', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('h1')).toHaveText('Roadmap');
    await expect(page.getByRole('button', { name: 'All Projects' })).toBeVisible();
    await expect(page.getByTitle('New Project')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Kanban' })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('button', { name: 'Graph', exact: true })).toBeVisible();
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

  test('moves a task between kanban columns with drag and drop', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Drag Project');
    await createTaskViaApi(request, project.id, 'Drag Task');
    await openProject(page, project.name);

    const card = page.locator('[draggable="true"]').filter({ hasText: 'Drag Task' });
    await expect(card).toBeVisible();
    await card.dragTo(page.getByTestId('kanban-column-done'));

    await expect.poll(async () => (await findTaskByTitle(request, project.id, 'Drag Task'))?.status).toBe('done');
    await expect(page.getByTestId('kanban-column-done').getByText('Drag Task')).toBeVisible();
  });

  test('edits and deletes a project from the sidebar', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Editable Project');
    await openProject(page, project.name);

    const projectRow = page
      .locator('div.group.relative')
      .filter({ has: page.getByRole('button', { name: 'Open project Editable Project' }) });
    await projectRow.getByTitle('Edit Project').click();
    const dialog = page.getByRole('dialog', { name: 'Edit Project' });
    await dialog.locator('input[type="text"]').first().fill('Renamed Project');
    await dialog.locator('select').nth(1).selectOption('completed');
    await dialog.getByRole('button', { name: 'Save Changes' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open project Renamed Project' })).toBeVisible();
    const updatedResponse = await request.get(`/api/projects/${project.id}`);
    const updated = (await updatedResponse.json()) as { project: { name: string; status: string } };
    expect(updated.project).toMatchObject({ name: 'Renamed Project', status: 'completed' });

    const renamedRow = page
      .locator('div.group.relative')
      .filter({ has: page.getByRole('button', { name: 'Open project Renamed Project' }) });
    page.once('dialog', (confirmDialog) => confirmDialog.accept());
    await renamedRow.getByTitle('Delete Project').click();
    await expect(page.getByRole('button', { name: 'Open project Renamed Project' })).toBeHidden();
    const projectsResponse = await request.get('/api/projects');
    const projects = (await projectsResponse.json()) as Array<{ project: { id: string } }>;
    expect(projects.some((entry) => entry.project.id === project.id)).toBe(false);
  });

  test('deletes a task from its card', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Task Delete Project');
    await createTaskViaApi(request, project.id, 'Disposable Task');
    await openProject(page, project.name);

    const card = page.locator('[draggable="true"]').filter({ hasText: 'Disposable Task' });
    await expect(card).toBeVisible();
    page.once('dialog', (confirmDialog) => confirmDialog.accept());
    await card.getByTitle('Delete', { exact: true }).click();

    await expect(page.getByText('Disposable Task')).toBeHidden();
    expect(await findTaskByTitle(request, project.id, 'Disposable Task')).toBeUndefined();
  });

  test('renders a dependency graph in graph view', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Graph Project');
    const task = await createTaskViaApi(request, project.id, 'Graph Task');

    const graphResponse = await request.post(`/api/projects/${project.id}/graphs`, {
      data: { name: 'Delivery Graph', description: 'Graph created for E2E' },
    });
    expect(graphResponse.ok()).toBeTruthy();
    const graphPayload = (await graphResponse.json()) as { success: boolean; data: { id: string } };
    expect(graphPayload.success).toBe(true);

    const nodeResponse = await request.post(`/api/projects/${project.id}/graphs/${graphPayload.data.id}/nodes`, {
      data: { taskId: task.id },
    });
    expect(nodeResponse.ok()).toBeTruthy();

    await openProject(page, project.name);
    await page.getByRole('banner').getByRole('button', { name: 'Graph', exact: true }).click();

    await expect(page.getByRole('button', { name: 'Open graph Delivery Graph' })).toBeVisible();
    await page.getByRole('button', { name: 'Open graph Delivery Graph' }).click();
    await expect(page.getByText('Graph Task', { exact: true })).toBeVisible();
  });

  test('exports and imports backup data through the sidebar', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Backup Project');
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Open project Backup Project' })).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTitle('Export all data as JSON').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^roadmap-mcp-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const backupPath = await download.path();
    expect(backupPath).toBeTruthy();

    const deleteResponse = await request.delete(`/api/projects?projectId=${project.id}`);
    expect(deleteResponse.ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Open project Backup Project' })).toBeHidden();

    await page.locator('input[type="file"]').setInputFiles(backupPath as string);
    await expect(page.getByRole('button', { name: 'Open project Backup Project' })).toBeVisible({ timeout: 10_000 });
  });

  test('receives live project updates without reloading', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Live Project');
    await openProject(page, project.name);
    await expect(page.getByText('Live', { exact: true })).toBeVisible();

    await createTaskViaApi(request, project.id, 'Live Task');
    await expect(page.getByText('Live Task')).toBeVisible({ timeout: 10_000 });
  });

  test('edits and deletes a tag in the tag manager', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Tag Edit Project');
    const tagResponse = await request.post(`/api/projects/${project.id}/tags`, {
      data: { name: 'backend', color: '#123456' },
    });
    expect(tagResponse.ok()).toBeTruthy();
    await openProject(page, project.name);

    await page.getByRole('button', { name: /Manage Tags/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Manage Tags' });
    const tagRow = dialog.locator('div.group').filter({ hasText: 'backend' });
    await tagRow.hover();
    await tagRow.getByTitle('Edit Tag').click();
    await dialog.locator('input[type="text"]:not([placeholder])').fill('platform');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(dialog.getByText('platform')).toBeVisible();
    const tagsAfterEdit = (await (await request.get(`/api/projects/${project.id}/tags`)).json()) as {
      data: Array<{ name: string }>;
    };
    expect(tagsAfterEdit.data.map((tag) => tag.name)).toEqual(['platform']);

    const updatedRow = dialog.locator('div.group').filter({ hasText: 'platform' });
    await updatedRow.hover();
    page.once('dialog', (confirmDialog) => confirmDialog.accept());
    await updatedRow.getByTitle('Delete Tag').click();

    await expect(dialog.getByText('platform')).toBeHidden();
    const tagsAfterDelete = (await (await request.get(`/api/projects/${project.id}/tags`)).json()) as {
      data: Array<{ name: string }>;
    };
    expect(tagsAfterDelete.data).toEqual([]);
  });

  test('reads and edits a task description in graph view', async ({ page, request }) => {
    const project = await createProjectViaApi(request, 'Description Project');
    const task = await createTaskViaApi(request, project.id, 'Documented Task');
    const graphResponse = await request.post(`/api/projects/${project.id}/graphs`, {
      data: { name: 'Description Graph', description: 'Graph for description test' },
    });
    const graphPayload = (await graphResponse.json()) as { data: { id: string } };
    await request.post(`/api/projects/${project.id}/graphs/${graphPayload.data.id}/nodes`, {
      data: { taskId: task.id },
    });

    await openProject(page, project.name);
    await page.getByRole('banner').getByRole('button', { name: 'Graph', exact: true }).click();
    await page.getByRole('button', { name: 'Open graph Description Graph' }).click();
    await page.getByText('Documented Task', { exact: true }).dblclick();

    const dialog = page.getByRole('dialog', { name: 'Task description' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Edit' }).click();
    await dialog.locator('#task-edit-description').fill('# Documented Task\n\n## Goal\n\nUpdated description from E2E');
    await dialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(dialog).toBeHidden();
    const descriptionResponse = await request.get(`/api/projects/${project.id}/tasks/${task.id}/description`);
    const descriptionPayload = (await descriptionResponse.json()) as { data: { content: string } };
    expect(descriptionPayload.data.content).toContain('Updated description from E2E');
  });
});
