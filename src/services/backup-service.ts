import type { BackupData, BackupExportData, BackupImportData, ImportBackupResult } from '../models/index.js';
import { BackupReadError, BackupValidationError, storage } from '../storage/index.js';
import type { ServiceResult } from './types.js';

export interface BackupExportInput {
  outputPath?: string;
}

export interface BackupImportInput {
  path?: string;
  data?: unknown;
}

/**
 * Backup Service - backup export and import flows on top of the storage backup primitives
 */
export const BackupService = {
  async exportBackup(input: BackupExportInput = {}): Promise<ServiceResult<BackupExportData>> {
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
          projectIds: backup.projects.map((projectData) => projectData.project.id),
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

  async importBackup(input: BackupImportInput): Promise<ServiceResult<BackupImportData>> {
    const requestedPath = input.path?.trim();

    if (!requestedPath && input.data === undefined) {
      return {
        success: false,
        error: 'Either path or data is required to import a backup',
        code: 'VALIDATION_ERROR',
      };
    }

    try {
      const fileResult = requestedPath ? await storage.importBackupFromFile(requestedPath) : null;
      const importResult = fileResult ? fileResult.result : await storage.importBackupPayload(input.data);

      const data: BackupImportData = {
        source: fileResult ? fileResult.path : 'inline',
        imported: importResult.imported,
        errors: importResult.errors,
        errorDetails: importResult.errorDetails,
      };

      if (importResult.errors > 0) {
        return {
          success: false,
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

  async exportData(): Promise<ServiceResult<BackupData>> {
    try {
      return { success: true, data: await storage.exportAllData() };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export backup data',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async importData(payload: unknown): Promise<ImportBackupResult> {
    return storage.importBackupPayload(payload);
  },
};
