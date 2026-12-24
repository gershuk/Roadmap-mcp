import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool } from '../../src/tools/project-tools.js';
import { createTaskTool } from '../../src/tools/task-tools.js';
import {
  addDependencyViewEdgeTool,
  addTaskToDependencyViewTool,
  createDependencyViewTool,
  getDependencyViewTool,
  layoutDependencyViewTool,
} from '../../src/tools/dependency-view-tools.js';
import { createTaskTemplateTool, deleteTaskTemplateTool } from '../../src/tools/task-template-tools.js';
import { deleteTemplateTool, saveProjectAsTemplateTool } from '../../src/tools/template-tools.js';

describe('dependency view layout tool and read-only built-in templates', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-skill-layout-test-'));
    Object.defineProperty(storage, 'storageDir', {
      value: join(tempDir, 'projects'),
      writable: true,
      configurable: true,
    });
    await storage.ensureDirectory();
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('lays out the nodes of a dependency view and persists the coordinates', async () => {
    const projectResult = await createProjectTool.execute({
      name: 'Layout project',
      description: '',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(projectResult.success).toBe(true);
    const projectId = projectResult.data.id;

    const taskA = await createTaskTool.execute({ projectId, title: 'First', description: 'First task', priority: 'medium', tags: [] });
    const taskB = await createTaskTool.execute({ projectId, title: 'Second', description: 'Second task', priority: 'medium', tags: [] });
    expect(taskA.success && taskB.success).toBe(true);
    if (!taskA.success || !taskB.success) return;

    const viewResult = await createDependencyViewTool.execute({
      projectId,
      name: 'Plan',
      description: '',
      verbose: true,
    });
    expect(viewResult.success).toBe(true);
    const viewId = viewResult.data.id;

    await addTaskToDependencyViewTool.execute({ projectId, viewId, taskId: taskA.data.id });
    await addTaskToDependencyViewTool.execute({ projectId, viewId, taskId: taskB.data.id });
    await addDependencyViewEdgeTool.execute({
      projectId,
      viewId,
      fromTaskId: taskA.data.id,
      toTaskId: taskB.data.id,
    });

    const layoutResult = await layoutDependencyViewTool.execute({ projectId, viewId, verbose: true });
    expect(layoutResult.success).toBe(true);
    if (!layoutResult.success) return;

    const view = layoutResult.data as { nodes: Array<{ taskId: string; x: number; y: number }> };
    const first = view.nodes.find((node) => node.taskId === taskA.data.id);
    const second = view.nodes.find((node) => node.taskId === taskB.data.id);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first!.x).toBeGreaterThan(0);
    expect(second!.x).toBeGreaterThan(first!.x);

    const reloaded = await getDependencyViewTool.execute({ projectId, viewId });
    expect(reloaded.success).toBe(true);

    const projectData = await storage.readProject(projectId);
    const persistedView = projectData?.dependencyViews.find((item) => item.id === viewId);
    const persistedSecond = persistedView?.nodes.find((node) => node.taskId === taskB.data.id);
    expect(persistedSecond?.x).toBe(second!.x);
  });

  it('rejects editing and deleting built-in task templates', async () => {
    const overwrite = await createTaskTemplateTool.execute({
      name: 'feature',
      description: '## Goal\nOverride built-in',
    });
    expect(overwrite.success).toBe(false);

    const removal = await deleteTaskTemplateTool.execute({ name: 'feature' });
    expect(removal.success).toBe(false);
  });

  it('rejects overwriting and deleting built-in project templates', async () => {
    const projectResult = await createProjectTool.execute({
      name: 'Snapshot project',
      description: '',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(projectResult.success).toBe(true);

    const save = await saveProjectAsTemplateTool.execute({
      projectId: projectResult.data.id,
      templateName: 'web-app',
    });
    expect(save.success).toBe(false);

    const removal = await deleteTemplateTool.execute({ templateName: 'web-app' });
    expect(removal.success).toBe(false);
  });
});
