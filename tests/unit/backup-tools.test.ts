import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool, deleteProjectTool, getProjectTool } from '../../src/mcp/tools/project-tools.js';
import { createTaskTool, getTaskTool } from '../../src/mcp/tools/task-tools.js';
import { exportBackupTool, importBackupTool } from '../../src/mcp/tools/backup-tools.js';

describe('backup tools', () => {
  let tempDir: string;
  let projectId: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-backup-test-'));
    Object.defineProperty(storage, 'storageDir', {
      value: join(tempDir, 'projects'),
      writable: true,
      configurable: true,
    });
    await storage.ensureDirectory();

    const projectResult = await createProjectTool.execute({
      name: 'Backup project',
      description: 'Project for backup tests',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(projectResult.success).toBe(true);
    projectId = projectResult.data.id;

    const taskResult = await createTaskTool.execute({
      projectId,
      title: 'Backup task',
      description: '# Backup task\n\n## Goal\nVerify backup flow',
      priority: 'medium',
      tags: [],
    });
    expect(taskResult.success).toBe(true);
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('exports a backup file and restores it by path', async () => {
    const exportResult = await exportBackupTool.execute({ verbose: true });
    expect(exportResult.success).toBe(true);
    if (!exportResult.success) return;

    expect(exportResult.data.projectCount).toBe(1);
    expect(exportResult.data.taskFileCount).toBeGreaterThan(0);
    expect(exportResult.data.bytes).toBeGreaterThan(0);
    expect(exportResult.data.path).toContain('backups');
    expect(exportResult.data.projectIds).toEqual([projectId]);

    const exported = JSON.parse(await readFile(exportResult.data.path, 'utf8')) as {
      projects: Array<{ project: { id: string } }>;
      taskFiles: Record<string, string>;
    };
    expect(exported.projects).toHaveLength(1);
    expect(exported.projects[0].project.id).toBe(projectId);
    expect(Object.keys(exported.taskFiles).length).toBeGreaterThan(0);

    const deleteResult = await deleteProjectTool.execute({ projectId });
    expect(deleteResult.success).toBe(true);
    const deletedCheck = await getProjectTool.execute({ projectId });
    expect(deletedCheck.success).toBe(false);

    const importResult = await importBackupTool.execute({ path: exportResult.data.path });
    expect(importResult.success).toBe(true);
    if (!importResult.success) return;
    expect(importResult.data.imported).toBe(1);
    expect(importResult.data.errors).toBe(0);

    const restoredCheck = await getProjectTool.execute({ projectId });
    expect(restoredCheck.success).toBe(true);
  });

  it('exports to a custom path and imports an inline payload', async () => {
    const customPath = join(tempDir, 'custom-backup.json');
    const exportResult = await exportBackupTool.execute({ outputPath: customPath });
    expect(exportResult.success).toBe(true);
    if (!exportResult.success) return;
    expect(exportResult.data.path).toBe(customPath);

    const payload = JSON.parse(await readFile(customPath, 'utf8')) as unknown;

    const deleteResult = await deleteProjectTool.execute({ projectId });
    expect(deleteResult.success).toBe(true);

    const importResult = await importBackupTool.execute({ data: payload });
    expect(importResult.success).toBe(true);
    if (!importResult.success) return;
    expect(importResult.data.imported).toBe(1);
    expect(importResult.data.source).toBe('inline');

    const projectResult = await getProjectTool.execute({ projectId, verbose: true });
    expect(projectResult.success).toBe(true);
    if (!projectResult.success) return;
    const taskId = projectResult.data.tasks[0]?.id;
    expect(taskId).toBeDefined();

    const taskResult = await getTaskTool.execute({ projectId, taskId: taskId as string });
    expect(taskResult.success).toBe(true);
    if (!taskResult.success) return;
    expect(taskResult.data.descriptionContent).toContain('Verify backup flow');
  });

  it('validates the import input', async () => {
    const missingInput = await importBackupTool.execute({});
    expect(missingInput.success).toBe(false);
    expect(missingInput.code).toBe('VALIDATION_ERROR');

    const invalidPayload = await importBackupTool.execute({ data: { nope: true } });
    expect(invalidPayload.success).toBe(false);
    expect(invalidPayload.code).toBe('VALIDATION_ERROR');

    const missingFile = await importBackupTool.execute({ path: join(tempDir, 'missing-backup.json') });
    expect(missingFile.success).toBe(false);
    expect(missingFile.code).toBe('NOT_FOUND');
  });
});
