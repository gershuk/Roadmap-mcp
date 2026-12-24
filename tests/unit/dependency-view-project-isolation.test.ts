import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { writeJsonFile } from '../../src/utils/file-helpers.js';
import { createProjectTool } from '../../src/tools/project-tools.js';
import { createTaskTool } from '../../src/tools/task-tools.js';
import {
  addDependencyViewEdgeTool,
  addTaskToDependencyViewTool,
  createDependencyViewTool,
  getDependencyViewTool,
  updateDependencyViewNodeTool,
} from '../../src/tools/dependency-view-tools.js';

describe('dependency view project isolation', () => {
  let tempDir: string;
  let projectA: string;
  let projectB: string;
  let taskA: string;
  let taskB: string;
  let viewA: string;
  let viewB: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-skill-view-isolation-test-'));
    Object.defineProperty(storage, 'storageDir', {
      value: join(tempDir, 'projects'),
      writable: true,
      configurable: true,
    });
    await storage.ensureDirectory();

    const a = await createProjectTool.execute({
      name: 'Project A',
      description: 'First project',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    const b = await createProjectTool.execute({
      name: 'Project B',
      description: 'Second project',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(a.success && b.success).toBe(true);
    if (!a.success || !b.success) return;
    projectA = a.data.id;
    projectB = b.data.id;

    const taskInA = await createTaskTool.execute({ projectId: projectA, title: 'Task A', description: 'A', priority: 'medium', tags: [] });
    const taskInB = await createTaskTool.execute({ projectId: projectB, title: 'Task B', description: 'B', priority: 'medium', tags: [] });
    expect(taskInA.success && taskInB.success).toBe(true);
    if (!taskInA.success || !taskInB.success) return;
    taskA = taskInA.data.id;
    taskB = taskInB.data.id;

    const viewInA = await createDependencyViewTool.execute({ projectId: projectA, name: 'View A', description: '', verbose: true });
    const viewInB = await createDependencyViewTool.execute({ projectId: projectB, name: 'View B', description: '', verbose: true });
    expect(viewInA.success && viewInB.success).toBe(true);
    if (!viewInA.success || !viewInB.success) return;
    viewA = viewInA.data.id;
    viewB = viewInB.data.id;
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('rejects adding a task from another project to a view', async () => {
    const result = await addTaskToDependencyViewTool.execute({ projectId: projectA, viewId: viewA, taskId: taskB });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.code).toBe('NOT_FOUND');
    expect(result.error).toContain(projectA);

    const view = await getDependencyViewTool.execute({ projectId: projectA, viewId: viewA, verbose: true });
    expect(view.success).toBe(true);
    if (!view.success) return;
    expect((view.data as { nodes: unknown[] }).nodes).toHaveLength(0);

    const otherView = await getDependencyViewTool.execute({ projectId: projectB, viewId: viewB, verbose: true });
    expect(otherView.success).toBe(true);
    if (!otherView.success) return;
    expect((otherView.data as { nodes: unknown[] }).nodes).toHaveLength(0);
  });

  it('rejects edges that reference tasks of another project', async () => {
    await addTaskToDependencyViewTool.execute({ projectId: projectA, viewId: viewA, taskId: taskA });

    const result = await addDependencyViewEdgeTool.execute({
      projectId: projectA,
      viewId: viewA,
      fromTaskId: taskA,
      toTaskId: taskB,
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.code).toBe('VALIDATION_ERROR');

    const view = await getDependencyViewTool.execute({ projectId: projectA, viewId: viewA, verbose: true });
    expect(view.success).toBe(true);
    if (!view.success) return;
    expect((view.data as { edges: unknown[] }).edges).toHaveLength(0);
  });

  it('rejects node updates that target a task of another project', async () => {
    const result = await updateDependencyViewNodeTool.execute({
      projectId: projectA,
      viewId: viewA,
      taskId: taskB,
      priority: 'high',
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.code).toBe('NOT_FOUND');

    const projectBData = await storage.readProject(projectB);
    expect(projectBData?.tasks.find((task) => task.id === taskB)?.priority).toBe('medium');
  });

  it('does not expose foreign task nodes in the hydrated view', async () => {
    await addTaskToDependencyViewTool.execute({ projectId: projectA, viewId: viewA, taskId: taskA });

    const data = await storage.readProject(projectA);
    expect(data).not.toBeNull();
    if (!data) return;
    const view = data.dependencyViews.find((item) => item.id === viewA);
    expect(view).toBeDefined();
    if (!view) return;

    view.nodes.push({ taskId: taskB, x: 20, y: 20, collapsed: false, note: null });
    view.edges.push({
      id: 'depedge_foreign',
      fromTaskId: taskA,
      toTaskId: taskB,
      kind: 'hard',
      description: null,
      createdAt: new Date().toISOString(),
    });
    await writeJsonFile(storage.getFilePath(projectA), data);

    const result = await getDependencyViewTool.execute({ projectId: projectA, viewId: viewA });
    expect(result.success).toBe(true);
    if (!result.success) return;
    const agentView = result.data as { nodes: Array<{ taskId: string }> };
    expect(agentView.nodes.map((node) => node.taskId)).toEqual([taskA]);
  });
});
