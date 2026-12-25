import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { ProjectService } from '../../src/services/index.js';
import { TaskTemplateService } from '../../src/services/index.js';
import {
  deleteUserTaskTemplate,
  listUserTaskTemplates,
  normalizeTaskTemplateName,
  saveUserTaskTemplate,
} from '../../src/storage/task-templates.js';
import { applyTemplateTool, deleteTemplateTool, listTemplatesTool, saveProjectAsTemplateTool } from '../../src/mcp/tools/template-tools.js';
import { createTaskTool } from '../../src/mcp/tools/task-tools.js';
import { saveTaskAsTemplateTool } from '../../src/mcp/tools/task-template-tools.js';

describe('task templates', () => {
  let tempDir: string;
  let storageDir: string;
  let projectId: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-task-templates-test-'));
    storageDir = join(tempDir, 'projects');
    Object.defineProperty(storage, 'storageDir', { value: storageDir, writable: true, configurable: true });

    const projectResult = await ProjectService.create({
      name: 'Templates project',
      description: 'Project for template tests',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    projectId = projectResult.success ? projectResult.data.project.id : '';
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('normalizes template names into file safe slugs', () => {
    expect(normalizeTaskTemplateName('Bug Fix')).toBe('bug-fix');
    expect(normalizeTaskTemplateName('  Release / prep  ')).toBe('release--prep');
    expect(normalizeTaskTemplateName('../escape')).toBe('escape');
  });

  it('saves, lists and deletes user task templates', async () => {
    const saved = await saveUserTaskTemplate(storageDir, {
      name: 'Bug Fix',
      title: 'Fix bug',
      description: '## Goal\nFix it',
      priority: 'high',
    });

    expect(saved.name).toBe('bug-fix');
    expect((await listUserTaskTemplates(storageDir)).map((template) => template.name)).toEqual(['bug-fix']);

    expect(await deleteUserTaskTemplate(storageDir, 'bug-fix')).toBe(true);
    expect(await deleteUserTaskTemplate(storageDir, 'bug-fix')).toBe(false);
    expect(await listUserTaskTemplates(storageDir)).toEqual([]);
  });

  it('lists built-in templates next to user templates', async () => {
    await saveUserTaskTemplate(storageDir, { name: 'release', description: '## Goal\nShip it' });
    const result = await TaskTemplateService.list();

    expect(result.success).toBe(true);
    if (!result.success) return;

    const names = result.data.map((template) => template.name);
    expect(names).toContain('release');
    expect(names).toContain('feature');
    expect(result.data.find((template) => template.name === 'release')?.source).toBe('user');
    expect(result.data.find((template) => template.name === 'feature')?.source).toBe('builtin');
  });

  it('saves an existing task as a reusable task template', async () => {
    const created = await createTaskTool.execute({
      projectId,
      title: 'Ship release',
      description: '# Ship release\n\n## Goal\nShip it',
      priority: 'high',
      tags: [],
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    const saved = await saveTaskAsTemplateTool.execute({
      projectId,
      taskId: created.data.id,
      templateName: 'Release ship',
    });
    expect(saved.success).toBe(true);
    if (!saved.success) return;
    expect(saved.data.template.name).toBe('release-ship');
    expect(saved.data.template.title).toBe('Ship release');
    expect(saved.data.template.priority).toBe('high');
    expect(saved.data.template.description).toContain('## Goal');
    expect(saved.data.template.source).toBe('user');
    expect(saved.data.sourceTask.taskId).toBe(created.data.id);

    const namedFromTitle = await saveTaskAsTemplateTool.execute({ projectId, taskId: created.data.id });
    expect(namedFromTitle.success).toBe(true);
    if (!namedFromTitle.success) return;
    expect(namedFromTitle.data.template.name).toBe('ship-release');

    const builtin = await saveTaskAsTemplateTool.execute({
      projectId,
      taskId: created.data.id,
      templateName: 'feature',
    });
    expect(builtin.success).toBe(false);
  });

  it('creates a task from a template with the title applied', async () => {
    await saveUserTaskTemplate(storageDir, {
      name: 'bugfix-custom',
      title: 'Fix bug',
      description: '# Fix bug\n\n## Goal\nCustom goal',
      priority: 'high',
    });

    const created = await TaskTemplateService.createTask(projectId, 'bugfix-custom', { title: 'Fix login page' });

    expect(created.success).toBe(true);
    if (!created.success) return;

    expect(created.data.title).toBe('Fix login page');
    expect(created.data.priority).toBe('high');
    expect(created.data.description).toBe(`${projectId}/${created.data.id}.md`);
    expect(created.data.summary).toBe('Custom goal');

    const description = await storage.readTaskDescription(projectId, created.data.id);
    expect(description?.content).toContain('# Fix login page');
    expect(description?.content).toContain('Custom goal');
  });

  it('applies a project template into an existing project', async () => {
    await TaskTemplateService.createTask(projectId, 'blank', { title: 'Origin task' });

    const saved = await saveProjectAsTemplateTool.execute({ projectId, templateName: 'mini-project' });
    expect(saved.success).toBe(true);

    const result = await applyTemplateTool.execute({
      templateName: 'mini-project',
      projectId,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;

    const data = result.data as { projectId: string; taskCount: number };
    expect(data.projectId).toBe(projectId);
    expect(data.taskCount).toBe(1);

    const projectData = await storage.readProject(projectId);
    expect(projectData?.tasks).toHaveLength(2);
    const appliedTask = projectData?.tasks[1];
    expect(appliedTask?.description).toBe(`${projectId}/${appliedTask?.id}.md`);
  });

  it('saves a project as a user template and deletes it', async () => {
    await TaskTemplateService.createTask(projectId, 'blank', { title: 'Snapshot task' });

    const saved = await saveProjectAsTemplateTool.execute({ projectId, templateName: 'My Snapshot' });
    expect(saved.success).toBe(true);
    if (!saved.success) return;
    expect((saved.data as { name: string }).name).toBe('my-snapshot');

    const listed = await listTemplatesTool.execute();
    expect(listed.success).toBe(true);
    if (listed.success) {
      const names = (listed.data as Array<{ name: string; source: string }>).map((template) => `${template.source}:${template.name}`);
      expect(names).toContain('user:my-snapshot');
    }

    const deleted = await deleteTemplateTool.execute({ templateName: 'my-snapshot' });
    expect(deleted.success).toBe(true);

    const missing = await deleteTemplateTool.execute({ templateName: 'my-snapshot' });
    expect(missing.success).toBe(false);
  });
});
