import * as fs from 'fs/promises';
import * as path from 'path';

import type {
  BackupData,
  BackupFileExport,
  BackupFileImport,
  ImportBackupInput,
  ImportBackupResult,
  LoadedProjectTemplate,
  ProjectData,
  ProjectTemplateMetadata,
  SavedProjectTemplate,
  SaveTaskTemplateInput,
  TaskDescriptionFile,
  TaskTemplate,
} from '../models/index.js';
import { readJsonFile, writeJsonFile, ensureDir } from './file-helpers.js';
import { getStorageDir } from './paths.js';
import { ProjectStorageWatcher } from './change-watcher.js';
import {
  deleteUserProjectTemplate as deleteUserProjectTemplateInDir,
  getBuiltinProjectTemplate as getBuiltinProjectTemplateInDir,
  getUserProjectTemplate as getUserProjectTemplateInDir,
  listBuiltinProjectTemplates as listBuiltinProjectTemplatesInDir,
  listUserProjectTemplates as listUserProjectTemplatesInDir,
  saveUserProjectTemplate as saveUserProjectTemplateInDir,
} from './project-templates.js';
import {
  deleteProjectTaskFiles,
  deleteTaskFile,
  getTaskFileRelativePath,
  isTaskDescriptionPath,
  readAllTaskFiles,
  readTaskFile,
  writeTaskFile,
  writeTaskFiles,
} from './task-files.js';
import {
  deleteUserTaskTemplate as deleteUserTaskTemplateInDir,
  getBuiltinTaskTemplate as getBuiltinTaskTemplateInDir,
  getUserTaskTemplate as getUserTaskTemplateInDir,
  listBuiltinTaskTemplates as listBuiltinTaskTemplatesInDir,
  listUserTaskTemplates as listUserTaskTemplatesInDir,
  saveUserTaskTemplate as saveUserTaskTemplateInDir,
} from './task-templates.js';

export { normalizeProjectTemplateName } from './project-templates.js';
export { normalizeTaskTemplateName } from './task-templates.js';
export { isTaskDescriptionPath };

export type ProjectMutationResult<T> = {
  result: T;
  shouldSave: boolean;
};

export interface ProjectStorageOptions {
  storageDir?: string;
}

export class BackupReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupReadError';
  }
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

const INVALID_PROJECT_ID_SEGMENTS = ['..', '/', '\\', ':', '\0'];

/**
 * Storage class for managing roadmap-mcp projects
 * Projects are stored as individual JSON files in ~/.roadmap-mcp/projects/
 */
export class ProjectStorage {
  private storageDir: string;
  private projectMutationQueues: Map<string, Promise<void>>;
  private readonly changeWatcher: ProjectStorageWatcher;

  constructor(options: ProjectStorageOptions = {}) {
    this.storageDir = options.storageDir ?? getStorageDir();
    this.projectMutationQueues = new Map();
    this.changeWatcher = new ProjectStorageWatcher(() => this.storageDir);
  }

  private async runProjectMutation<T>(projectId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.projectMutationQueues.get(projectId) ?? Promise.resolve();

    let releaseQueue!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseQueue = resolve;
    });

    this.projectMutationQueues.set(projectId, current);

    try {
      await previous;
      return await operation();
    } finally {
      releaseQueue();
      if (this.projectMutationQueues.get(projectId) === current) {
        this.projectMutationQueues.delete(projectId);
      }
    }
  }

  async mutateProject<T>(
    projectId: string,
    updater: (projectData: ProjectData) => Promise<ProjectMutationResult<T>> | ProjectMutationResult<T>
  ): Promise<T | null> {
    return this.runProjectMutation(projectId, async () => {
      const projectData = await this.readProject(projectId);
      if (!projectData) {
        return null;
      }

      const updateResult = await updater(projectData);
      if (updateResult.shouldSave) {
        await writeJsonFile(this.getFilePath(projectId), projectData);
      }

      return updateResult.result;
    });
  }

  /**
   * Ensure the storage directory exists
   */
  private async ensureDirectory(): Promise<void> {
    await ensureDir(this.storageDir);
  }

  private resolveProjectFilePath(projectId: string): string {
    for (const invalidSegment of INVALID_PROJECT_ID_SEGMENTS) {
      if (projectId.includes(invalidSegment)) {
        throw new Error(`Invalid project ID '${projectId}'`);
      }
    }

    const storageRoot = path.resolve(this.storageDir);
    const resolvedPath = path.resolve(storageRoot, `${projectId}.json`);
    const relativePath = path.relative(storageRoot, resolvedPath);

    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new Error(`Invalid project ID '${projectId}'`);
    }

    return resolvedPath;
  }

  /**
   * Get the file path for a project
   * @param projectId - The project ID
   * @returns Full path to the project JSON file
   */
  private getFilePath(projectId: string): string {
    return this.resolveProjectFilePath(projectId);
  }

  /**
   * Save a project document
   */
  async saveProject(projectData: ProjectData): Promise<void> {
    await this.ensureDirectory();
    await writeJsonFile(this.getFilePath(projectData.project.id), projectData);
  }

  /**
   * Read every valid project document
   */
  async readAllProjects(): Promise<ProjectData[]> {
    await this.ensureDirectory();

    const fsPromises = await import('fs/promises');
    const files = await fsPromises.readdir(this.storageDir);
    const jsonFiles = files.filter((file) => file.endsWith('.json'));
    const projects: ProjectData[] = [];

    for (const file of jsonFiles) {
      try {
        const data = await readJsonFile<ProjectData>(path.join(this.storageDir, file));
        projects.push(data);
      } catch {
        continue;
      }
    }

    return projects;
  }

  /**
   * Read a project by ID
   * @param projectId - The project ID
   * @returns The project data or null if not found
   */
  async readProject(projectId: string): Promise<ProjectData | null> {
    try {
      const filePath = this.getFilePath(projectId);
      const projectData = await readJsonFile<ProjectData>(filePath);
      return {
        ...projectData,
        graphs: projectData.graphs ?? [],
      };
    } catch (error) {
      if (error instanceof Error && error.message.includes('ENOENT')) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Delete a project by ID
   * @param projectId - The project ID
   * @returns True if deleted, false if not found
   */
  async deleteProject(projectId: string): Promise<boolean> {
    return this.runProjectMutation(projectId, async () => {
      try {
        const filePath = this.getFilePath(projectId);
        const fs = await import('fs/promises');
        await fs.unlink(filePath);
        await deleteProjectTaskFiles(this.storageDir, projectId);
        return true;
      } catch (error) {
        if (error instanceof Error && error.message.includes('ENOENT')) {
          return false;
        }
        throw error;
      }
    });
  }

  /**
   * Read the markdown description of a task
   */
  async readTaskDescription(projectId: string, taskId: string): Promise<TaskDescriptionFile | null> {
    const projectData = await this.readProject(projectId);
    const task = projectData?.tasks.find((item) => item.id === taskId);

    if (!task) {
      return null;
    }

    const relativePath = isTaskDescriptionPath(task.description) ? task.description : getTaskFileRelativePath(projectId, taskId);
    const content = await readTaskFile(this.storageDir, relativePath);

    return {
      path: relativePath,
      content: content ?? task.description,
    };
  }

  async exportAllData(): Promise<BackupData> {
    await this.ensureDirectory();

    const fs = await import('fs/promises');
    const files = await fs.readdir(this.storageDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const projects: ProjectData[] = [];

    for (const file of jsonFiles) {
      try {
        const filePath = path.join(this.storageDir, file);
        const data = await readJsonFile<ProjectData>(filePath);
        projects.push(data);
      } catch {
        continue;
      }
    }

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      projects,
      taskFiles: await readAllTaskFiles(this.storageDir),
    };
  }

  async importAllData(data: ImportBackupInput): Promise<ImportBackupResult> {
    await this.ensureDirectory();

    let imported = 0;
    let errors = 0;
    const errorDetails: string[] = [];

    if (!data.projects || !Array.isArray(data.projects)) {
      throw new Error('Invalid backup data: projects array is required');
    }

    if (data.taskFiles) {
      await writeTaskFiles(this.storageDir, data.taskFiles);
    }

    for (const projectData of data.projects) {
      try {
        if (!projectData.project || !projectData.project.id) {
          errors++;
          errorDetails.push('Skipping invalid project: missing project or id');
          continue;
        }

        const importedProjectId = projectData.project.id;
        const filePath = this.getFilePath(importedProjectId);
        await this.runProjectMutation(importedProjectId, async () => {
          await writeJsonFile(filePath, projectData);
        });
        imported++;
      } catch (error) {
        errors++;
        const errorMessage = error instanceof Error ? error.message : String(error);
        errorDetails.push(`Failed to import project ${projectData.project?.id || 'unknown'}: ${errorMessage}`);
      }
    }

    return {
      success: errors === 0,
      imported,
      errors,
      errorDetails,
    };
  }

  private normalizeBackupPayload(payload: unknown): ImportBackupInput {
    if (!payload || typeof payload !== 'object') {
      throw new BackupValidationError('Invalid backup data: projects array is required');
    }

    const candidate = payload as { version?: unknown; exportedAt?: unknown; projects?: unknown; taskFiles?: unknown };
    if (!Array.isArray(candidate.projects)) {
      throw new BackupValidationError('Invalid backup data: projects array is required');
    }

    const taskFiles =
      candidate.taskFiles && typeof candidate.taskFiles === 'object' ? (candidate.taskFiles as Record<string, string>) : undefined;

    return {
      version: typeof candidate.version === 'number' ? candidate.version : 1,
      exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : new Date().toISOString(),
      projects: candidate.projects as ProjectData[],
      taskFiles,
    };
  }

  /**
   * Install a backup from an already parsed payload
   */
  async importBackupPayload(payload: unknown): Promise<ImportBackupResult> {
    return this.importAllData(this.normalizeBackupPayload(payload));
  }

  /**
   * Install a backup from a JSON file on disk
   */
  async importBackupFromFile(filePath: string): Promise<BackupFileImport> {
    const resolvedPath = path.resolve(filePath);
    let parsed: unknown;

    try {
      const content = await fs.readFile(resolvedPath, 'utf-8');
      parsed = JSON.parse(content) as unknown;
    } catch (error) {
      throw new BackupReadError(error instanceof Error ? error.message : 'Failed to read backup file');
    }

    const result = await this.importBackupPayload(parsed);
    return { path: resolvedPath, result };
  }

  /**
   * Write the markdown task description file and return its storage-relative path
   */
  async writeTaskDescriptionFile(projectId: string, taskId: string, content: string): Promise<string> {
    return writeTaskFile(this.storageDir, projectId, taskId, content);
  }

  /**
   * Delete the markdown task description file
   */
  async deleteTaskDescriptionFile(projectId: string, taskId: string): Promise<void> {
    await deleteTaskFile(this.storageDir, projectId, taskId);
  }

  /**
   * Read a task description file by its storage-relative path
   */
  async readTaskFileContent(relativePath: string): Promise<string | null> {
    return readTaskFile(this.storageDir, relativePath);
  }

  /**
   * List built-in task templates
   */
  async listBuiltinTaskTemplates(): Promise<TaskTemplate[]> {
    return listBuiltinTaskTemplatesInDir();
  }

  /**
   * Read a built-in task template by name
   */
  async getBuiltinTaskTemplate(name: string): Promise<TaskTemplate | null> {
    return getBuiltinTaskTemplateInDir(name);
  }

  /**
   * List user task templates
   */
  async listUserTaskTemplates(): Promise<TaskTemplate[]> {
    return listUserTaskTemplatesInDir(this.storageDir);
  }

  /**
   * Read a user task template by name
   */
  async getUserTaskTemplate(name: string): Promise<TaskTemplate | null> {
    return getUserTaskTemplateInDir(this.storageDir, name);
  }

  /**
   * Create or overwrite a user task template
   */
  async saveUserTaskTemplate(input: SaveTaskTemplateInput): Promise<TaskTemplate> {
    return saveUserTaskTemplateInDir(this.storageDir, input);
  }

  /**
   * Delete a user task template, returning false when it does not exist
   */
  async deleteUserTaskTemplate(name: string): Promise<boolean> {
    return deleteUserTaskTemplateInDir(this.storageDir, name);
  }

  /**
   * List built-in project templates
   */
  async listBuiltinProjectTemplates(): Promise<LoadedProjectTemplate[]> {
    return listBuiltinProjectTemplatesInDir();
  }

  /**
   * Read a built-in project template by name
   */
  async getBuiltinProjectTemplate(name: string): Promise<LoadedProjectTemplate | null> {
    return getBuiltinProjectTemplateInDir(name);
  }

  /**
   * List user project templates
   */
  async listUserProjectTemplates(): Promise<LoadedProjectTemplate[]> {
    return listUserProjectTemplatesInDir(this.storageDir);
  }

  /**
   * Read a user project template by name
   */
  async getUserProjectTemplate(name: string): Promise<LoadedProjectTemplate | null> {
    return getUserProjectTemplateInDir(this.storageDir, name);
  }

  /**
   * Save a user project template
   */
  async saveUserProjectTemplate(template: ProjectTemplateMetadata): Promise<SavedProjectTemplate> {
    return saveUserProjectTemplateInDir(this.storageDir, template);
  }

  /**
   * Delete a user project template, returning false when it does not exist
   */
  async deleteUserProjectTemplate(name: string): Promise<boolean> {
    return deleteUserProjectTemplateInDir(this.storageDir, name);
  }

  /**
   * Subscribe to project changes detected in the storage directory
   */
  subscribeToProjectChanges(listener: (projectId: string) => void): () => void {
    return this.changeWatcher.subscribe(listener);
  }

  private resolveBackupFilePath(outputPath?: string): string {
    const requestedPath = outputPath?.trim();
    if (requestedPath) {
      return path.resolve(requestedPath);
    }

    const date = new Date().toISOString().split('T')[0];
    return path.join(this.storageDir, 'backups', `roadmap-mcp-backup-${date}.json`);
  }

  /**
   * Export all data to a backup JSON file and return its path and stats
   */
  async exportBackupToFile(outputPath?: string): Promise<BackupFileExport> {
    const backup = await this.exportAllData();
    const filePath = this.resolveBackupFilePath(outputPath);
    const serialized = JSON.stringify(backup, null, 2);

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, serialized, 'utf-8');

    return { path: filePath, bytes: Buffer.byteLength(serialized, 'utf-8'), backup };
  }
}

export const storage = new ProjectStorage();
