import { z } from 'zod';

import { BackupService } from '../../services/index.js';

export const exportBackupTool = {
  name: 'export_backup',
  description:
    'Write a full backup of the roadmap data (all projects and task description files) to a JSON file and return its path and counts. The payload itself is not returned to keep responses small; read the file when you need it. Defaults to a dated file inside the storage backups folder.',
  inputSchema: z.object({
    outputPath: z.string().min(1).optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { outputPath?: string; verbose?: boolean }) {
    const result = await BackupService.exportBackup({ outputPath: input.outputPath });
    if (!result.success) return result;

    const { projectIds, ...base } = result.data;
    return {
      success: true,
      data: input.verbose ? { ...base, projectIds } : base,
    };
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
    return BackupService.importBackup({ path: input.path, data: input.data });
  },
};
