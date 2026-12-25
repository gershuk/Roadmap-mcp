import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { writeJsonFile } from '../../src/utils/file-helpers.js';
import { createProjectTool } from '../../src/mcp/tools/project-tools.js';
import { createTaskTool } from '../../src/mcp/tools/task-tools.js';
import { addGraphEdgeTool, addTaskTool, createGraphTool, getGraphTool, updateGraphNodeTool } from '../../src/mcp/tools/graph-tools.js';

describe('graph project isolation', () => {
  let tempDir: string;
  let projectA: string;
  let projectB: string;
  let taskA: string;
  let taskB: string;
  let graphA: string;
  let graphB: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-graph-isolation-test-'));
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

    const graphInA = await createGraphTool.execute({ projectId: projectA, name: 'Graph A', description: '', verbose: true });
    const graphInB = await createGraphTool.execute({ projectId: projectB, name: 'Graph B', description: '', verbose: true });
    expect(graphInA.success && graphInB.success).toBe(true);
    if (!graphInA.success || !graphInB.success) return;
    graphA = graphInA.data.id;
    graphB = graphInB.data.id;
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('rejects adding a task from another project to a graph', async () => {
    const result = await addTaskTool.execute({ projectId: projectA, graphId: graphA, taskId: taskB });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.code).toBe('NOT_FOUND');
    expect(result.error).toContain(projectA);

    const graph = await getGraphTool.execute({ projectId: projectA, graphId: graphA, verbose: true });
    expect(graph.success).toBe(true);
    if (!graph.success) return;
    expect((graph.data as { nodes: unknown[] }).nodes).toHaveLength(0);

    const otherView = await getGraphTool.execute({ projectId: projectB, graphId: graphB, verbose: true });
    expect(otherView.success).toBe(true);
    if (!otherView.success) return;
    expect((otherView.data as { nodes: unknown[] }).nodes).toHaveLength(0);
  });

  it('rejects edges that reference tasks of another project', async () => {
    await addTaskTool.execute({ projectId: projectA, graphId: graphA, taskId: taskA });

    const result = await addGraphEdgeTool.execute({
      projectId: projectA,
      graphId: graphA,
      fromTaskId: taskA,
      toTaskId: taskB,
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.code).toBe('VALIDATION_ERROR');

    const graph = await getGraphTool.execute({ projectId: projectA, graphId: graphA, verbose: true });
    expect(graph.success).toBe(true);
    if (!graph.success) return;
    expect((graph.data as { edges: unknown[] }).edges).toHaveLength(0);
  });

  it('rejects node updates that target a task of another project', async () => {
    const result = await updateGraphNodeTool.execute({
      projectId: projectA,
      graphId: graphA,
      taskId: taskB,
      priority: 'high',
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.code).toBe('NOT_FOUND');

    const projectBData = await storage.readProject(projectB);
    expect(projectBData?.tasks.find((task) => task.id === taskB)?.priority).toBe('medium');
  });

  it('does not expose foreign task nodes in the hydrated graph', async () => {
    await addTaskTool.execute({ projectId: projectA, graphId: graphA, taskId: taskA });

    const data = await storage.readProject(projectA);
    expect(data).not.toBeNull();
    if (!data) return;
    const graph = data.graphs.find((item) => item.id === graphA);
    expect(graph).toBeDefined();
    if (!graph) return;

    graph.nodes.push({ taskId: taskB, x: 20, y: 20, collapsed: false, note: null });
    graph.edges.push({
      id: 'depedge_foreign',
      fromTaskId: taskA,
      toTaskId: taskB,
      kind: 'hard',
      description: null,
      createdAt: new Date().toISOString(),
    });
    await writeJsonFile(storage.getFilePath(projectA), data);

    const result = await getGraphTool.execute({ projectId: projectA, graphId: graphA });
    expect(result.success).toBe(true);
    if (!result.success) return;
    const agentGraph = result.data as { nodes: Array<{ taskId: string }> };
    expect(agentGraph.nodes.map((node) => node.taskId)).toEqual([taskA]);
  });
});
