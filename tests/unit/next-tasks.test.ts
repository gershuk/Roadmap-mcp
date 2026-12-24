import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool } from '../../src/tools/project-tools.js';
import { createTaskTool, listTasksTool, updateTaskTool } from '../../src/tools/task-tools.js';
import { getNextTasksTool } from '../../src/tools/next-task-tools.js';
import {
  addDependencyViewEdgeTool,
  addTaskToDependencyViewTool,
  createDependencyViewTool,
} from '../../src/tools/dependency-view-tools.js';

describe('task readiness and next task recommendations', () => {
  let tempDir: string;
  let projectId: string;
  let viewId: string;
  let taskA: string;
  let taskB: string;
  let taskC: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-skill-next-tasks-test-'));
    Object.defineProperty(storage, 'storageDir', {
      value: join(tempDir, 'projects'),
      writable: true,
      configurable: true,
    });
    await storage.ensureDirectory();

    const projectResult = await createProjectTool.execute({
      name: 'Next tasks project',
      description: 'Project for readiness tests',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(projectResult.success).toBe(true);
    projectId = projectResult.data.id;

    const a = await createTaskTool.execute({ projectId, title: 'Alpha', description: 'A', priority: 'medium', tags: [] });
    const b = await createTaskTool.execute({ projectId, title: 'Beta', description: 'B', priority: 'high', tags: [] });
    const c = await createTaskTool.execute({ projectId, title: 'Gamma', description: 'C', priority: 'critical', tags: [] });
    expect(a.success && b.success && c.success).toBe(true);
    if (!a.success || !b.success || !c.success) return;
    taskA = a.data.id;
    taskB = b.data.id;
    taskC = c.data.id;

    const viewResult = await createDependencyViewTool.execute({
      projectId,
      name: 'Main graph',
      description: '',
      verbose: true,
    });
    expect(viewResult.success).toBe(true);
    viewId = viewResult.data.id;

    for (const taskId of [taskA, taskB, taskC]) {
      await addTaskToDependencyViewTool.execute({ projectId, viewId, taskId });
    }
    await addDependencyViewEdgeTool.execute({
      projectId,
      viewId,
      fromTaskId: taskA,
      toTaskId: taskB,
      description: 'Beta needs Alpha first',
    });
    await addDependencyViewEdgeTool.execute({
      projectId,
      viewId,
      fromTaskId: taskB,
      toTaskId: taskC,
      description: 'Gamma needs Beta first',
    });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('marks tasks ready or blocked in list_tasks', async () => {
    const result = await listTasksTool.execute({ projectId });
    expect(result.success).toBe(true);
    if (!result.success) return;

    const byTitle = new Map(
      (result.data as Array<{ id: string; title: string; ready: boolean; blockedBy: string[] }>).map((task) => [task.title, task])
    );

    expect(byTitle.get('Alpha')?.ready).toBe(true);
    expect(byTitle.get('Alpha')?.blockedBy).toEqual([]);
    expect(byTitle.get('Beta')?.ready).toBe(false);
    expect(byTitle.get('Beta')?.blockedBy).toEqual([taskA]);
    expect(byTitle.get('Gamma')?.ready).toBe(false);
    expect(byTitle.get('Gamma')?.blockedBy).toEqual([taskB]);

    const readyOnly = await listTasksTool.execute({ projectId, readyOnly: true });
    expect(readyOnly.success).toBe(true);
    if (!readyOnly.success) return;
    expect((readyOnly.data as Array<{ title: string }>).map((task) => task.title)).toEqual(['Alpha']);
  });

  it('recommends the next ready task and unlocks the successor once the blocker is done', async () => {
    const first = await getNextTasksTool.execute({ projectId, limit: 3 });
    expect(first.success).toBe(true);
    if (!first.success) return;
    expect(first.data.tasks.map((task: { title: string }) => task.title)).toEqual(['Alpha']);
    expect(first.data.counts).toEqual({ ready: 1, blocked: 2, considered: 3 });

    const completed = await updateTaskTool.execute({ projectId, taskId: taskA, status: 'done' });
    expect(completed.success).toBe(true);

    const second = await getNextTasksTool.execute({ projectId, limit: 3 });
    expect(second.success).toBe(true);
    if (!second.success) return;
    expect(second.data.tasks.map((task: { title: string }) => task.title)).toEqual(['Beta']);
    expect(second.data.tasks[0].blockedBy).toEqual([]);
    expect(second.data.counts).toEqual({ ready: 1, blocked: 1, considered: 2 });
  });

  it('reports blockers with their reasons when blocked tasks are included', async () => {
    const result = await getNextTasksTool.execute({ projectId, includeBlocked: true, limit: 10 });
    expect(result.success).toBe(true);
    if (!result.success) return;

    const entries = result.data.tasks as Array<{
      title: string;
      ready: boolean;
      blockedBy: Array<{ title: string; viewId: string; viewName: string; description: string | null }>;
    }>;
    expect(entries[0].title).toBe('Alpha');
    expect(entries[0].ready).toBe(true);

    const beta = entries.find((task) => task.title === 'Beta');
    expect(beta?.ready).toBe(false);
    expect(beta?.blockedBy).toEqual([
      {
        id: taskA,
        title: 'Alpha',
        status: 'todo',
        viewId,
        viewName: 'Main graph',
        description: 'Beta needs Alpha first',
      },
    ]);
  });

  it('ranks ready tasks by priority and due date', async () => {
    const urgent = await createTaskTool.execute({
      projectId,
      title: 'Delta',
      description: 'D',
      priority: 'critical',
      tags: [],
      dueDate: '2026-03-01',
    });
    const later = await createTaskTool.execute({
      projectId,
      title: 'Epsilon',
      description: 'E',
      priority: 'critical',
      tags: [],
      dueDate: '2026-06-01',
    });
    expect(urgent.success && later.success).toBe(true);

    const result = await getNextTasksTool.execute({ projectId, limit: 3 });
    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.tasks.map((task: { title: string }) => task.title)).toEqual([
      'Delta',
      'Epsilon',
      'Alpha',
    ]);
  });
});
