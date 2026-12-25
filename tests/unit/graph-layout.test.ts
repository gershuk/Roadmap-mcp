import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool } from '../../src/mcp/tools/project-tools.js';
import { createTaskTool } from '../../src/mcp/tools/task-tools.js';
import { addGraphEdgeTool, addTaskTool, createGraphTool, getGraphTool, layoutGraphTool } from '../../src/mcp/tools/graph-tools.js';
import { createTaskTemplateTool, deleteTaskTemplateTool } from '../../src/mcp/tools/task-template-tools.js';
import { deleteTemplateTool, saveProjectAsTemplateTool } from '../../src/mcp/tools/template-tools.js';

describe('graph layout tool and read-only built-in templates', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-layout-test-'));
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

  it('lays out the nodes of a graph and persists the coordinates', async () => {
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

    const graphResult = await createGraphTool.execute({
      projectId,
      name: 'Plan',
      description: '',
      verbose: true,
    });
    expect(graphResult.success).toBe(true);
    const graphId = graphResult.data.id;

    await addTaskTool.execute({ projectId, graphId, taskId: taskA.data.id });
    await addTaskTool.execute({ projectId, graphId, taskId: taskB.data.id });
    await addGraphEdgeTool.execute({
      projectId,
      graphId,
      fromTaskId: taskA.data.id,
      toTaskId: taskB.data.id,
    });

    const layoutResult = await layoutGraphTool.execute({ projectId, graphId, verbose: true });
    expect(layoutResult.success).toBe(true);
    if (!layoutResult.success) return;

    const graph = layoutResult.data as { nodes: Array<{ taskId: string; x: number; y: number }> };
    const first = graph.nodes.find((node) => node.taskId === taskA.data.id);
    const second = graph.nodes.find((node) => node.taskId === taskB.data.id);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first!.x).toBeGreaterThan(0);
    expect(second!.x).toBeGreaterThan(first!.x);

    const reloaded = await getGraphTool.execute({ projectId, graphId });
    expect(reloaded.success).toBe(true);

    const projectData = await storage.readProject(projectId);
    const persistedView = projectData?.graphs.find((item) => item.id === graphId);
    const persistedSecond = persistedView?.nodes.find((node) => node.taskId === taskB.data.id);
    expect(persistedSecond?.x).toBe(second!.x);
  });

  it('supports a vertical layout direction', async () => {
    const projectResult = await createProjectTool.execute({
      name: 'Vertical layout project',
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

    const graphResult = await createGraphTool.execute({
      projectId,
      name: 'Plan',
      description: '',
      verbose: true,
    });
    expect(graphResult.success).toBe(true);
    const graphId = graphResult.data.id;

    await addTaskTool.execute({ projectId, graphId, taskId: taskA.data.id });
    await addTaskTool.execute({ projectId, graphId, taskId: taskB.data.id });
    await addGraphEdgeTool.execute({
      projectId,
      graphId,
      fromTaskId: taskA.data.id,
      toTaskId: taskB.data.id,
    });

    const horizontalResult = await layoutGraphTool.execute({ projectId, graphId, direction: 'horizontal', verbose: true });
    expect(horizontalResult.success).toBe(true);
    if (!horizontalResult.success) return;
    const horizontalView = horizontalResult.data as { nodes: Array<{ taskId: string; x: number; y: number }> };
    const horizontalFirst = horizontalView.nodes.find((node) => node.taskId === taskA.data.id)!;
    const horizontalSecond = horizontalView.nodes.find((node) => node.taskId === taskB.data.id)!;
    expect(horizontalSecond.x).toBeGreaterThan(horizontalFirst.x);

    const verticalResult = await layoutGraphTool.execute({ projectId, graphId, direction: 'vertical', verbose: true });
    expect(verticalResult.success).toBe(true);
    if (!verticalResult.success) return;
    const verticalView = verticalResult.data as { nodes: Array<{ taskId: string; x: number; y: number }> };
    const verticalFirst = verticalView.nodes.find((node) => node.taskId === taskA.data.id)!;
    const verticalSecond = verticalView.nodes.find((node) => node.taskId === taskB.data.id)!;
    expect(verticalSecond.y).toBeGreaterThan(verticalFirst.y);
    expect(verticalSecond.x).toBe(verticalFirst.x);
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
