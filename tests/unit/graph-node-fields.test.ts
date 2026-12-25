import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { ProjectService } from '../../src/services/index.js';
import {
  addTaskTool,
  createGraphTool,
  createTaskTool,
  createTagTool,
  updateGraphNodeTool,
  updateTaskTool,
} from '../../src/mcp/tools/index.js';

describe('graph node fields through MCP tools', () => {
  let tempDir: string;
  let projectId: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-graph-node-fields-'));
    Object.defineProperty(storage, 'storageDir', { value: join(tempDir, 'projects'), writable: true, configurable: true });

    const projectResult = await ProjectService.create({
      name: 'Graph fields project',
      description: 'Project for graph node field tests',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    projectId = projectResult.success ? projectResult.data.project.id : '';
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  async function createTask(title: string): Promise<string> {
    const result = await createTaskTool.execute({
      projectId,
      title,
      description: '## Goal\nTest goal',
      priority: 'medium',
      tags: [],
    });
    expect(result.success).toBe(true);
    if (!result.success) return '';
    return (result.data as { id: string }).id;
  }

  it('creates tags and assigns priority and tags to a graph node', async () => {
    const taskId = await createTask('Node task');

    const tagResult = await createTagTool.execute({ projectId, name: 'backend' });
    expect(tagResult.success).toBe(true);
    if (!tagResult.success) return;
    const tagId = (tagResult.data as { id: string }).id;

    const graphResult = await createGraphTool.execute({ projectId, name: 'Main graph' });
    expect(graphResult.success).toBe(true);
    if (!graphResult.success) return;
    const graphId = (graphResult.data as { id: string }).id;

    const addResult = await addTaskTool.execute({ projectId, graphId, taskId });
    expect(addResult.success).toBe(true);

    const nodeResult = await updateGraphNodeTool.execute({
      projectId,
      graphId,
      taskId,
      priority: 'high',
      tags: [tagId],
    });
    expect(nodeResult.success).toBe(true);

    const task = await storage.readProject(projectId);
    const updatedTask = task?.tasks.find((item) => item.id === taskId);
    expect(updatedTask?.priority).toBe('high');
    expect(updatedTask?.tags).toEqual([tagId]);
  });

  it('respects the status when creating a task', async () => {
    const result = await createTaskTool.execute({
      projectId,
      title: 'Started task',
      description: '## Goal\nAlready running',
      status: 'in-progress',
      priority: 'medium',
      tags: [],
    });
    expect(result.success).toBe(true);
    if (!result.success) return;

    const created = result.data as { id: string; status: string; completedAt?: string | null };
    expect(created.status).toBe('in-progress');

    const projectData = await storage.readProject(projectId);
    const storedTask = projectData?.tasks.find((item) => item.id === created.id);
    expect(storedTask?.status).toBe('in-progress');
    expect(storedTask?.completedAt ?? null).toBeNull();
  });

  it('updates title, description, status, assignee and due date through update_task', async () => {
    const taskId = await createTask('Editable task');

    const result = await updateTaskTool.execute({
      projectId,
      taskId,
      title: 'Renamed task',
      description: '# Renamed task\n\n## Goal\nNew goal',
      status: 'in-progress',
      priority: 'critical',
      assignee: 'vlad',
      dueDate: '2026-06-01',
      tags: [],
    });
    expect(result.success).toBe(true);

    const task = await storage.readProject(projectId);
    const updatedTask = task?.tasks.find((item) => item.id === taskId);
    expect(updatedTask?.title).toBe('Renamed task');
    expect(updatedTask?.summary).toBe('New goal');
    expect(updatedTask?.status).toBe('in-progress');
    expect(updatedTask?.priority).toBe('critical');
    expect(updatedTask?.assignee).toBe('vlad');
    expect(updatedTask?.dueDate).toBe('2026-06-01');
  });
});
