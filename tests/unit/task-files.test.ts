import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { ProjectService, TaskService } from '../../src/services/index.js';
import {
  buildTaskFileTemplate,
  extractTaskGoal,
  normalizeTaskDescription,
  summarizeTaskDescription,
} from '../../src/services/task-description.js';
import { getTaskFileRelativePath, isTaskDescriptionPath, readTaskFile, writeTaskFile } from '../../src/storage/task-files.js';

describe('task description files', () => {
  let tempDir: string;
  let projectId: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-task-files-test-'));
    Object.defineProperty(storage, 'storageDir', { value: tempDir, writable: true, configurable: true });

    const projectResult = await ProjectService.create({
      name: 'Task files',
      description: 'Project for task file tests',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    projectId = projectResult.success ? projectResult.data.project.id : '';
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('path and template helpers', () => {
    it('builds a storage-relative path per project and task', () => {
      expect(getTaskFileRelativePath('proj_1', 'task_1')).toBe('proj_1/task_1.md');
      expect(() => getTaskFileRelativePath('../escape', 'task_1')).toThrow();
      expect(() => getTaskFileRelativePath('proj_1', 'task/1')).toThrow();
    });

    it('detects description paths', () => {
      expect(isTaskDescriptionPath('proj_1/task_1.md')).toBe(true);
      expect(isTaskDescriptionPath('plain text description')).toBe(false);
      expect(isTaskDescriptionPath('../proj_1/task_1.md')).toBe(false);
    });

    it('wraps plain text into the template and keeps structured markdown intact', () => {
      expect(normalizeTaskDescription('Title', '')).toBe(buildTaskFileTemplate('Title'));

      const wrapped = normalizeTaskDescription('Title', 'Short legacy description');
      expect(wrapped).toContain('# Title');
      expect(wrapped).toContain('## Goal');
      expect(wrapped).toContain('Short legacy description');

      const structured = '## Goal\nKeep me\n';
      expect(normalizeTaskDescription('Title', structured)).toBe(structured);
    });

    it('extracts the goal section and derives a summary', () => {
      const content = '# Title\n\n## Goal\nShip the endpoint.\nSecond line.\n\n## Context\nDetails.';
      expect(extractTaskGoal(content)).toBe('Ship the endpoint. Second line.');
      expect(summarizeTaskDescription(content)).toBe('Ship the endpoint. Second line.');
      expect(summarizeTaskDescription('# Title\n\n## Context\nFallback line')).toBe('Fallback line');
    });
  });

  describe('file access', () => {
    it('writes, reads and rejects traversal paths', async () => {
      const relativePath = await writeTaskFile(tempDir, projectId, 'task_1', '## Goal\nFile body');
      expect(relativePath).toBe(`${projectId}/task_1.md`);
      expect(await readTaskFile(tempDir, relativePath)).toContain('File body');

      await expect(readTaskFile(tempDir, '../outside.md')).rejects.toThrow();
      expect(await readTaskFile(tempDir, `${projectId}/missing.md`)).toBeNull();
    });
  });

  describe('TaskService integration', () => {
    it('creates a markdown file and stores its path in the task', async () => {
      const created = await TaskService.create(projectId, {
        title: 'Write the docs',
        description: '## Goal\nDocument the API.',
      });

      expect(created.success).toBe(true);
      if (!created.success) return;

      expect(created.data.description).toBe(`${projectId}/${created.data.id}.md`);
      expect(created.data.summary).toBe('Document the API.');

      const content = await readFile(join(tempDir, created.data.description), 'utf-8');
      expect(content).toContain('Document the API.');
    });

    it('rewrites the file on update and removes it on delete', async () => {
      const created = await TaskService.create(projectId, { title: 'Draft', description: '' });
      expect(created.success).toBe(true);
      if (!created.success) return;

      const filePath = join(tempDir, created.data.description);

      const updated = await TaskService.update(projectId, created.data.id, {
        description: '## Goal\nUpdated goal.',
      });
      expect(updated.success).toBe(true);
      if (updated.success) {
        expect(updated.data.description).toBe(`${projectId}/${created.data.id}.md`);
        expect(updated.data.summary).toBe('Updated goal.');
      }
      expect(await readFile(filePath, 'utf-8')).toContain('Updated goal.');

      const deleted = await TaskService.delete(projectId, created.data.id);
      expect(deleted.success).toBe(true);
      await expect(readFile(filePath, 'utf-8')).rejects.toThrow();
    });
  });

  describe('migration of legacy descriptions', () => {
    it('moves inline descriptions into files and is idempotent', async () => {
      const now = new Date().toISOString();

      await storage.mutateProject(projectId, async (data) => {
        data.tasks.push({
          id: 'task_legacy',
          projectId,
          title: 'Legacy task',
          description: 'Old inline description',
          status: 'todo',
          priority: 'medium',
          tags: [],
          dueDate: null,
          assignee: null,
          createdAt: now,
          updatedAt: now,
          completedAt: null,
        });

        return { result: null, shouldSave: true };
      });

      const firstRun = await TaskService.migrateDescriptions();
      expect(firstRun.filesCreated).toBe(1);

      const migrated = await storage.readProject(projectId);
      const legacyTask = migrated?.tasks.find((task) => task.id === 'task_legacy');
      expect(legacyTask?.description).toBe(`${projectId}/task_legacy.md`);
      expect(legacyTask?.summary).toBe('Old inline description');

      const fileContent = await readTaskFile(tempDir, `${projectId}/task_legacy.md`);
      expect(fileContent).toContain('## Goal');
      expect(fileContent).toContain('Old inline description');

      const secondRun = await TaskService.migrateDescriptions();
      expect(secondRun.filesCreated).toBe(0);
      expect(secondRun.tasksUpdated).toBe(0);
    });
  });
});
