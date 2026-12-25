import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Server } from 'http';
import type { ProjectData } from '../../src/models/index.js';
import { readJsonFile, writeJsonFile, ensureDir } from '../../src/storage/file-helpers.js';
import * as path from 'path';

const require = createRequire(import.meta.url);
const packageMetadata = require('../../package.json') as {
  version?: string;
  repository?: string | { url?: string };
  homepage?: string;
};

describe('Web Server API', () => {
  let tempDir: string;
  let server: Server;
  let port: number;
  let projectId: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-web-test-'));

    const { storage } = await import('../../src/storage/index.js');
    Object.defineProperty(storage, 'storageDir', { value: tempDir, writable: true, configurable: true });

    const now = new Date().toISOString();
    projectId = `proj_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const projectData: ProjectData = {
      version: 1,
      project: {
        id: projectId,
        name: 'Test',
        description: '',
        projectType: 'kanban',
        status: 'active',
        startDate: '2026-01-01',
        targetDate: '2026-12-31',
        createdAt: now,
        updatedAt: now,
      },
      tasks: [],
      tags: [],
      graphs: [],
    };
    await ensureDir(tempDir);
    await writeJsonFile(path.join(tempDir, `${projectId}.json`), projectData);

    const { createServer } = await import('../../src/web/server.js');
    server = await createServer(0);
    const address = server.address();
    port = address && typeof address === 'object' ? address.port : 0;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(tempDir, { recursive: true, force: true });
  });

  const api = (path: string) => `http://127.0.0.1:${port}${path}`;

  describe('GET /api/projects', () => {
    it('should return project list', async () => {
      const res = await fetch(api('/api/projects'));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any[];
      expect(Array.isArray(data)).toBe(true);
      expect(data[0].project.id).toBe(projectId);
    });
  });

  describe('GET /api/meta', () => {
    it('should expose package metadata without falling back to 0.0.0', async () => {
      const res = await fetch(api('/api/meta'));
      expect(res.status).toBe(200);

      const data = (await res.json()) as { version: string; repositoryUrl: string };
      expect(data.version).toBe(packageMetadata.version);
      expect(data.version).not.toBe('0.0.0');
      expect(data.repositoryUrl).toContain('github.com/gershuk/Roadmap-mcp');
    });
  });

  describe('POST /api/projects', () => {
    it('should return the created project', async () => {
      const res = await fetch(api('/api/projects'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Created Project',
          description: 'Created in API test',
          projectType: 'roadmap',
          startDate: '2026-01-01',
          targetDate: '2026-12-31',
        }),
      });

      expect(res.status).toBe(200);
      const payload = (await res.json()) as { success: boolean; data: Record<string, unknown> };
      expect(payload.success).toBe(true);
      expect(payload.data).toMatchObject({ name: 'Created Project', projectType: 'roadmap', status: 'active' });
      expect(payload.data.project).toBeUndefined();
    });
  });

  describe('GET /api/projects/:id', () => {
    it('should return project by id', async () => {
      const res = await fetch(api(`/api/projects/${projectId}`));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.project.id).toBe(projectId);
    });

    it('should return 404 for unknown project', async () => {
      const res = await fetch(api('/api/projects/nonexistent'));
      expect(res.status).toBe(404);
    });
  });

  describe('Tag API /api/projects/:projectId/tags', () => {
    it('POST should create a tag', async () => {
      const res = await fetch(api(`/api/projects/${projectId}/tags`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bug', color: '#FF0000' }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.data.name).toBe('Bug');
      expect(data.data.id).toBeDefined();
    });

    it('GET should list tags', async () => {
      const createRes = await fetch(api(`/api/projects/${projectId}/tags`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Feature', color: '#00FF00' }),
      });
      expect(createRes.status).toBe(200);

      const res = await fetch(api(`/api/projects/${projectId}/tags`));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.data).toHaveLength(1);
      expect(data.data[0].name).toBe('Feature');
    });

    it('PUT should update a tag', async () => {
      const createRes = await fetch(api(`/api/projects/${projectId}/tags`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'OldName', color: '#FF0000' }),
      });
      const { data: tag } = (await createRes.json()) as any;

      const res = await fetch(api(`/api/projects/${projectId}/tags/${tag.id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'NewName', color: '#0000FF' }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.data.name).toBe('NewName');
    });

    it('DELETE should remove a tag', async () => {
      const createRes = await fetch(api(`/api/projects/${projectId}/tags`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'ToDelete', color: '#FF0000' }),
      });
      const { data: tag } = (await createRes.json()) as any;

      const res = await fetch(api(`/api/projects/${projectId}/tags/${tag.id}`), { method: 'DELETE' });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);

      const listRes = await fetch(api(`/api/projects/${projectId}/tags`));
      const listData = (await listRes.json()) as any;
      expect(listData.data).toHaveLength(0);
    });

    it('POST should return 400 for duplicate tag name', async () => {
      await fetch(api(`/api/projects/${projectId}/tags`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Dup', color: '#FF0000' }),
      });
      const res = await fetch(api(`/api/projects/${projectId}/tags`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Dup', color: '#00FF00' }),
      });
      expect(res.status).toBe(400);
    });

    it('GET should return 404 for unknown project', async () => {
      const res = await fetch(api('/api/projects/nonexistent/tags'));
      expect(res.status).toBe(404);
    });
  });

  describe('Task API', () => {
    it('POST /api/tasks should create a task', async () => {
      const res = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'My Task', description: 'desc', priority: 'medium', tags: [] }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.data.title).toBe('My Task');
    });

    it('GET /api/tasks should filter by projectId', async () => {
      await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'low', tags: [] }),
      });

      const res = await fetch(api(`/api/tasks?projectId=${projectId}`));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any[];
      expect(data.length).toBeGreaterThan(0);
      expect(data[0].project.id).toBe(projectId);
    });

    it('PUT /api/tasks should update task status', async () => {
      const createRes = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });
      const { data: task } = (await createRes.json()) as any;

      const res = await fetch(api('/api/tasks'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, taskId: task.id, status: 'done' }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.data.status).toBe('done');
    });

    it('DELETE /api/tasks should delete a task', async () => {
      const createRes = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task C', description: '', priority: 'medium', tags: [] }),
      });
      const { data: task } = (await createRes.json()) as any;

      const res = await fetch(api(`/api/tasks?projectId=${projectId}&taskId=${task.id}`), { method: 'DELETE' });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
    });
  });

  describe('Graph API', () => {
    it('should create, connect, analyze, and delete graphs', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Release Graph', description: 'Release ordering', dimension: 'release' }),
      });
      expect(createGraphRes.status).toBe(200);
      const createViewData = (await createGraphRes.json()) as any;
      const graphId = createViewData.data.id;

      await fetch(api(`/api/projects/${projectId}/graphs/${graphId}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskA.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graphId}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskB.id }),
      });

      const addEdgeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graphId}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id }),
      });
      expect(addEdgeRes.status).toBe(200);

      const analyzeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graphId}/analyze`));
      expect(analyzeRes.status).toBe(200);
      const analyzeData = (await analyzeRes.json()) as any;
      expect(analyzeData.data.topologicalOrder).toEqual([taskA.id, taskB.id]);
      expect(analyzeData.data.readyTaskIds).toEqual([taskA.id]);

      const deleteViewRes = await fetch(api(`/api/projects/${projectId}/graphs/${graphId}`), {
        method: 'DELETE',
      });
      expect(deleteViewRes.status).toBe(200);
    });

    it('should reject cyclic dependency edges', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Cycle Guard', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskA.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskB.id }),
      });

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id }),
      });

      const cycleRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskB.id, toTaskId: taskA.id }),
      });

      expect(cycleRes.status).toBe(400);
      const cycleData = (await cycleRes.json()) as any;
      expect(cycleData.error).toContain('cycle');
    });

    it('should delete dependency edges through the web API', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Delete Edge Graph', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskA.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskB.id }),
      });

      const addEdgeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id }),
      });
      const addEdgeData = (await addEdgeRes.json()) as any;
      const edgeId = addEdgeData.data.edges[0].id;

      const deleteEdgeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges/${edgeId}`), {
        method: 'DELETE',
      });

      expect(deleteEdgeRes.status).toBe(200);
      const deleteEdgeData = (await deleteEdgeRes.json()) as any;
      expect(deleteEdgeData.success).toBe(true);
      expect(deleteEdgeData.data.edges).toHaveLength(0);
      expect(deleteEdgeData.data.nodes).toHaveLength(2);
    });

    it('should update dependency edge direction through the web API', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Reverse Edge Graph', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskA.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskB.id }),
      });

      const addEdgeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id }),
      });
      const addEdgeData = (await addEdgeRes.json()) as any;
      const edgeId = addEdgeData.data.edges[0].id;

      const updateEdgeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges/${edgeId}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskB.id, toTaskId: taskA.id }),
      });

      expect(updateEdgeRes.status).toBe(200);
      const updateEdgeData = (await updateEdgeRes.json()) as any;
      expect(updateEdgeData.success).toBe(true);
      expect(updateEdgeData.data.edges).toHaveLength(1);
      expect(updateEdgeData.data.edges[0].fromTaskId).toBe(taskB.id);
      expect(updateEdgeData.data.edges[0].toTaskId).toBe(taskA.id);
    });

    it('should store and update a description on dependency edges', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Edge A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Edge B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Edge Description Graph', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      for (const taskId of [taskA.id, taskB.id]) {
        await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskId }),
        });
      }

      const addEdgeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id, description: 'A lands before B' }),
      });
      const addEdgeData = (await addEdgeRes.json()) as any;
      expect(addEdgeData.data.edges[0].description).toBe('A lands before B');

      const edgeId = addEdgeData.data.edges[0].id;
      const updateRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges/${edgeId}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: 'Updated reason' }),
      });
      const updateData = (await updateRes.json()) as any;
      expect(updateRes.status).toBe(200);
      expect(updateData.data.edges[0].description).toBe('Updated reason');
    });

    it('should remove the task node and its edges from graphs when the task is deleted', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Doomed task', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Surviving task', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Cleanup Graph', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      for (const taskId of [taskA.id, taskB.id]) {
        await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskId }),
        });
      }

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id }),
      });

      const deleteRes = await fetch(api(`/api/tasks?projectId=${projectId}&taskId=${taskA.id}`), { method: 'DELETE' });
      expect(deleteRes.status).toBe(200);

      const graphRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}`));
      const graphData = (await graphRes.json()) as any;
      expect(graphData.data.nodes.map((node: any) => node.taskId)).toEqual([taskB.id]);
      expect(graphData.data.edges).toHaveLength(0);
    });

    it('should return a full graph after removing a node', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Delete Node Graph', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskA.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskB.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromTaskId: taskA.id, toTaskId: taskB.id }),
      });

      const removeNodeRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes/${taskA.id}`), {
        method: 'DELETE',
      });

      expect(removeNodeRes.status).toBe(200);
      const removeNodeData = (await removeNodeRes.json()) as any;
      expect(removeNodeData.success).toBe(true);
      expect(removeNodeData.data.nodes).toHaveLength(1);
      expect(removeNodeData.data.nodes[0].taskId).toBe(taskB.id);
      expect(removeNodeData.data.edges).toHaveLength(0);
    });

    it('should keep project JSON valid during concurrent dependency edge writes', async () => {
      const createdTasks = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          fetch(api('/api/tasks'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId,
              title: `Task ${index + 1}`,
              description: '',
              priority: 'medium',
              tags: [],
            }),
          }).then(async (response) => response.json() as Promise<{ data: { id: string } }>)
        )
      );

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Concurrent Graph', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as { data: { id: string } };

      await Promise.all(
        createdTasks.map((task) =>
          fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId: task.data.id }),
          })
        )
      );

      const sourceTaskId = createdTasks[0].data.id;
      const edgeResponses = await Promise.all(
        createdTasks.slice(1).map((task) =>
          fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/edges`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fromTaskId: sourceTaskId, toTaskId: task.data.id }),
          })
        )
      );

      edgeResponses.forEach((response) => {
        expect(response.status).toBe(200);
      });

      const savedProject = await readJsonFile<ProjectData>(path.join(tempDir, `${projectId}.json`));
      expect(savedProject.graphs).toHaveLength(1);
      expect(savedProject.graphs[0].edges).toHaveLength(5);
    });

    it('should batch update node positions in a single request', async () => {
      const createTaskA = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task A', description: '', priority: 'medium', tags: [] }),
      });
      const createTaskB = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, title: 'Task B', description: '', priority: 'medium', tags: [] }),
      });

      const { data: taskA } = (await createTaskA.json()) as any;
      const { data: taskB } = (await createTaskB.json()) as any;

      const createGraphRes = await fetch(api(`/api/projects/${projectId}/graphs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Batch Layout', description: '' }),
      });
      const { data: graph } = (await createGraphRes.json()) as any;

      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskA.id }),
      });
      await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: taskB.id }),
      });

      const batchRes = await fetch(api(`/api/projects/${projectId}/graphs/${graph.id}/nodes`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodes: [
            { taskId: taskA.id, x: 320, y: 120 },
            { taskId: taskB.id, x: 640, y: 240 },
          ],
        }),
      });

      expect(batchRes.status).toBe(200);
      const batchData = (await batchRes.json()) as any;
      expect(batchData.success).toBe(true);

      const savedProject = await readJsonFile<ProjectData>(path.join(tempDir, `${projectId}.json`));
      const savedView = savedProject.graphs.find((item) => item.id === graph.id);
      expect(savedView?.nodes.find((node) => node.taskId === taskA.id)?.x).toBe(320);
      expect(savedView?.nodes.find((node) => node.taskId === taskB.id)?.y).toBe(240);
    });
  });

  describe('Backup API', () => {
    it('GET /api/backup should export data', async () => {
      const res = await fetch(api('/api/backup'));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.version).toBe(1);
      expect(Array.isArray(data.projects)).toBe(true);
    });

    it('POST /api/backup should import data', async () => {
      const exportRes = await fetch(api('/api/backup'));
      const backup = await exportRes.json();

      const res = await fetch(api('/api/backup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backup),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
    });

    it('POST /api/backup should reject invalid project ids', async () => {
      const res = await fetch(api('/api/backup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: 1,
          exportedAt: new Date().toISOString(),
          projects: [
            {
              version: 1,
              project: {
                id: '../escape',
                name: 'Unsafe Import',
                description: '',
                projectType: 'kanban',
                status: 'active',
                startDate: '2026-01-01',
                targetDate: '2026-12-31',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              tasks: [],
              tags: [],
              graphs: [],
            },
          ],
        }),
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(false);
      expect(data.imported).toBe(0);
      expect(data.errors).toBe(1);
      expect(data.errorDetails[0]).toContain("Invalid project ID '../escape'");
    });
  });

  describe('GET /api/events', () => {
    it('should stream project change events', async () => {
      const controller = new AbortController();
      const res = await fetch(api('/api/events'), { signal: controller.signal });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const readUntil = async (needle: string, attempts = 30): Promise<void> => {
        for (let attempt = 0; attempt < attempts && !buffer.includes(needle); attempt += 1) {
          const { value } = await reader.read();
          buffer += decoder.decode(value, { stream: true });
        }
      };

      await readUntil('event: hello');
      expect(buffer).toContain('event: hello');

      const projectData = await readJsonFile<ProjectData>(path.join(tempDir, `${projectId}.json`));
      projectData.project.name = 'Renamed externally';
      await writeJsonFile(path.join(tempDir, `${projectId}.json`), projectData);

      await readUntil('event: project-changed');
      expect(buffer).toContain('event: project-changed');
      expect(buffer).toContain(`"projectId":"${projectId}"`);

      controller.abort();
    });

    it('should close event streams when the server stops', async () => {
      const controller = new AbortController();
      const res = await fetch(api('/api/events'), { signal: controller.signal });
      const reader = res.body!.getReader();

      await reader.read();

      const closed = new Promise<boolean>((resolve) => {
        void (async () => {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) {
              resolve(true);
              return;
            }
          }
        })();
      });

      const closePromise = new Promise<void>((resolve) => {
        server.close(() => resolve());
      });

      expect(await closed).toBe(true);
      await closePromise;
    });
  });

  describe('Task templates API', () => {
    it('should list built-in task templates', async () => {
      const res = await fetch(api('/api/task-templates'));
      expect(res.status).toBe(200);

      const payload = (await res.json()) as { success: boolean; data: Array<{ name: string; source: string }> };
      expect(payload.success).toBe(true);
      expect(payload.data.some((template) => template.name === 'blank' && template.source === 'builtin')).toBe(true);
    });

    it('should create a task from a template', async () => {
      const res = await fetch(api(`/api/projects/${projectId}/tasks/from-template`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateName: 'blank', title: 'Template task' }),
      });
      expect(res.status).toBe(200);

      const payload = (await res.json()) as { success: boolean; data: { id: string; title: string; description: string } };
      expect(payload.success).toBe(true);
      expect(payload.data.title).toBe('Template task');
      expect(payload.data.description).toBe(`${projectId}/${payload.data.id}.md`);
    });

    it('should save and delete a user task template', async () => {
      const createRes = await fetch(api('/api/task-templates'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'web-test-template', description: '## Goal\nWeb test', priority: 'high' }),
      });
      expect(createRes.status).toBe(200);

      const deleteRes = await fetch(api('/api/task-templates/web-test-template'), { method: 'DELETE' });
      expect(deleteRes.status).toBe(200);

      const secondDelete = await fetch(api('/api/task-templates/web-test-template'), { method: 'DELETE' });
      expect(secondDelete.status).toBe(404);
    });
  });

  describe('GET /api/projects/:projectId/tasks/:taskId/description', () => {
    it('should return the markdown body of a task and its path', async () => {
      const createRes = await fetch(api('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          title: 'Documented task',
          description: '## Goal\nShip the endpoint.',
          priority: 'medium',
          tags: [],
        }),
      });
      const created = (await createRes.json()) as { data: { id: string; description: string } };
      expect(created.data.description).toBe(`${projectId}/${created.data.id}.md`);

      const res = await fetch(api(`/api/projects/${projectId}/tasks/${created.data.id}/description`));
      expect(res.status).toBe(200);

      const payload = (await res.json()) as { success: boolean; data: { path: string; content: string } };
      expect(payload.success).toBe(true);
      expect(payload.data.path).toBe(`${projectId}/${created.data.id}.md`);
      expect(payload.data.content).toContain('Ship the endpoint.');
    });

    it('should return 404 for an unknown task', async () => {
      const res = await fetch(api(`/api/projects/${projectId}/tasks/missing/description`));
      expect(res.status).toBe(404);
    });
  });
});
