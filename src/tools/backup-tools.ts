import * as fs from 'fs/promises';
import * as path from 'path';

import { z } from 'zod';

import { storage } from '../storage/index.js';

interface BackupPayload {
  version: number;
  exportedAt: string;
  projects: unknown[];
  taskFiles?: Record<string, string>;
}

function resolveBackupFilePath(storageDir: string, outputPath?: string): string {
  const requestedPath = outputPath?.trim();
  if (requestedPath) {
    return path.resolve(requestedPath);
  }

  const date = new Date().toISOString().split('T')[0];
  return path.join(storageDir, 'backups', `roadmap-skill-backup-${date}.json`);
}

function isBackupPayload(value: unknown): value is BackupPayload {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const payload = value as { projects?: unknown };
  return Array.isArray(payload.projects);
}

export const exportBackupTool = {
  name: 'export_backup',
  description: 'Write a full backup of the roadmap data (all projects and task description files) to a JSON file and return its path and counts. The payload itself is not returned to keep responses small; read the file when you need it. Defaults to a dated file inside the storage backups folder.',
  inputSchema: z.object({
    outputPath: z.string().min(1).optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { outputPath?: string; verbose?: boolean }) {
    try {
      const backup = await storage.exportAllData();
      const filePath = resolveBackupFilePath(storage.getStorageDir(), input.outputPath);
      const serialized = JSON.stringify(backup, null, 2);

      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, serialized, 'utf8');

      return {
        success: true,
        data: {
          path: filePath,
          version: backup.version,
          exportedAt: backup.exportedAt,
          projectCount: backup.projects.length,
          taskFileCount: Object.keys(backup.taskFiles).length,
          bytes: Buffer.byteLength(serialized, 'utf8'),
          ...(input.verbose
            ? { projectIds: backup.projects.map((project) => project.project.id) }
            : {}),
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export backup',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};

export const importBackupTool = {
  name: 'import_backup',
  description: 'Import a backup created by export_backup. Pass either a file path or the parsed backup payload. Projects are written by project id, so existing projects with the same id are overwritten and other projects stay untouched. Returns imported and error counts.',
  inputSchema: z.object({
    path: z.string().min(1).optional(),
    data: z.unknown().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { path?: string; data?: unknown; verbose?: boolean }) {
    const requestedPath = input.path?.trim();

    if (!requestedPath && input.data === undefined) {
      return {
        success: false,
        error: 'Either path or data is required to import a backup',
        code: 'VALIDATION_ERROR',
      };
    }

    let payload: unknown = input.data;

    if (requestedPath) {
      try {
        const filePath = path.resolve(requestedPath);
        const content = await fs.readFile(filePath, 'utf8');
        payload = JSON.parse(content);
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to read backup file',
          code: 'NOT_FOUND',
        };
      }
    }

    if (!isBackupPayload(payload)) {
      return {
        success: false,
        error: 'Invalid backup data: projects array is required',
        code: 'VALIDATION_ERROR',
      };
    }

    try {
      const result = await storage.importAllData({
        version: typeof payload.version === 'number' ? payload.version : 1,
        exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : new Date().toISOString(),
        projects: payload.projects as never[],
        taskFiles: payload.taskFiles,
      });

      const data = {
        source: requestedPath ? path.resolve(requestedPath) : 'inline',
        imported: result.imported,
        errors: result.errors,
        errorDetails: result.errorDetails,
      };

      if (result.errors > 0) {
        return {
          success: false,
          data,
          error: `Imported ${result.imported} projects with ${result.errors} errors`,
          code: 'INTERNAL_ERROR',
        };
      }

      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to import backup',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
