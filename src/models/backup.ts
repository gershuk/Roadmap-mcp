/**
 * Backup payload and backup operation result types
 */

import type { ProjectData } from './project-data.js';

export interface BackupData {
  version: number;
  exportedAt: string;
  projects: ProjectData[];
  taskFiles: Record<string, string>;
}

export interface ImportBackupInput {
  version: number;
  exportedAt: string;
  projects: ProjectData[];
  taskFiles?: Record<string, string>;
}

export interface ImportBackupResult {
  success: boolean;
  imported: number;
  errors: number;
  errorDetails: string[];
}

export interface BackupFileExport {
  path: string;
  bytes: number;
  backup: BackupData;
}

export interface BackupFileImport {
  path: string;
  result: ImportBackupResult;
}

export interface BackupExportData {
  path: string;
  version: number;
  exportedAt: string;
  projectCount: number;
  taskFileCount: number;
  bytes: number;
  projectIds: string[];
}

export interface BackupImportData {
  source: string;
  imported: number;
  errors: number;
  errorDetails: string[];
}
