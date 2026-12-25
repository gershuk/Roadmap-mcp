import { z } from 'zod';

import { BackupReadError, BackupValidationError, storage } from '../../storage/index.js';

export const exportBackupTool = {
  name: 'export_backup',
  description:
    'Write a full backup of the roadmap data (all projects and task description files) to a JSON file and return its path and counts. The payload itself is not returned to keep responses small; read the file when you need it. Defaults to a dated file inside the storage backups folder.',
  inputSchema: z.object({
    outputPath: z.string().min(1).optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { outputPath?: string; verbose?: boolean }) {
    try {
      const { path: filePath, bytes, backup } = await storage.exportBackupToFile(input.outputPath);

      return {
        success: true,
        data: {
          path: filePath,
          version: backup.version,
          exportedAt: backup.exportedAt,
          projectCount: backup.projects.length,
          taskFileCount: Object.keys(backup.taskFiles).length,
          bytes,
          ...(input.verbose ? { projectIds: backup.projects.map((project) => project.project.id) } : {}),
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
  description:
    'Import a backup created by export_backup. Pass either a file path or the parsed backup payload. Projects are written by project id, so existing projects with the same id are overwritten and other projects stay untouched. Returns imported and error counts.',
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

    try {
      const result = requestedPath ? await storage.importBackupFromFile(requestedPath) : null;
      const importResult = result ? result.result : await storage.importBackupPayload(input.data);

      const data = {
        source: result ? result.path : 'inline',
        imported: importResult.imported,
        errors: importResult.errors,
        errorDetails: importResult.errorDetails,
      };

      if (importResult.errors > 0) {
        return {
          success: false,
          data,
          error: `Imported ${importResult.imported} projects with ${importResult.errors} errors`,
          code: 'INTERNAL_ERROR',
        };
      }

      return { success: true, data };
    } catch (error) {
      if (error instanceof BackupReadError) {
        return { success: false, error: error.message, code: 'NOT_FOUND' };
      }

      if (error instanceof BackupValidationError) {
        return { success: false, error: error.message, code: 'VALIDATION_ERROR' };
      }

      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to import backup',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
