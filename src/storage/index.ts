import * as fs from 'fs/promises';
import * as path from 'path';

import type { Project, ProjectData, Task, TaskSearchFilters, CreateProjectInput, UpdateProjectInput } from '../models/index.js';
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
  type LoadedProjectTemplate,
  type ProjectTemplateMetadata,
} from './project-templates.js';
import {
  buildTaskFileTemplate,
  deleteProjectTaskFiles,
  deleteTaskFile,
  getTaskFileRelativePath,
  isTaskDescriptionPath,
  normalizeTaskDescription,
  readAllTaskFiles,
  readTaskFile,
  summarizeTaskDescription,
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
  type SaveTaskTemplateInput,
  type TaskTemplate,
} from './task-templates.js';

export type { LoadedProjectTemplate, ProjectTemplateMetadata, ProjectTemplatePriority, ProjectTemplateTask } from './project-templates.js';
export { normalizeProjectTemplateName } from './project-templates.js';
export type { SaveTaskTemplateInput, TaskTemplate, TaskTemplatePriority } from './task-templates.js';
export { normalizeTaskTemplateName } from './task-templates.js';

export type ProjectMutationResult<T> = {
  result: T;
  shouldSave: boolean;
};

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
   * Create a new project
   * @param input - Project creation data
   * @returns The created project data
   */
  async createProject(input: CreateProjectInput): Promise<ProjectData> {
    await this.ensureDirectory();

    const now = new Date().toISOString();
    const projectId = `proj_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    const project: Project = {
      id: projectId,
      name: input.name,
      description: input.description,
      projectType: input.projectType,
      status: 'active',
      startDate: input.startDate,
      targetDate: input.targetDate,
      createdAt: now,
      updatedAt: now,
    };

    const projectData: ProjectData = {
      version: 1,
      project,
      tasks: [],
      tags: [],
      graphs: [],
    };

    const filePath = this.getFilePath(projectId);
    await writeJsonFile(filePath, projectData);

    return projectData;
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
   * Update an existing project
   * @param projectId - The project ID
   * @param input - Project update data
   * @returns The updated project data or null if not found
   */
  async updateProject(projectId: string, input: UpdateProjectInput): Promise<ProjectData | null> {
    return this.mutateProject(projectId, async (projectData) => {
      const now = new Date().toISOString();

      projectData.project = {
        ...projectData.project,
        ...input,
        updatedAt: now,
      };

      return {
        result: projectData,
        shouldSave: true,
      };
    });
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
   * List all projects sorted by updatedAt (descending)
   * @returns Array of project summaries (project + metadata)
   */
  async listProjects(): Promise<Array<{ project: Project; taskCount: number }>> {
    await this.ensureDirectory();

    const fs = await import('fs/promises');
    const files = await fs.readdir(this.storageDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const projects: Array<{ project: Project; taskCount: number }> = [];

    for (const file of jsonFiles) {
      try {
        const filePath = path.join(this.storageDir, file);
        const data = await readJsonFile<ProjectData>(filePath);
        projects.push({
          project: data.project,
          taskCount: data.tasks.length,
        });
      } catch {
        // Skip invalid files
        continue;
      }
    }

    // Sort by updatedAt descending
    return projects.sort((a, b) => new Date(b.project.updatedAt).getTime() - new Date(a.project.updatedAt).getTime());
  }

  /**
   * Search tasks across all projects with filters
   * @param filters - Search filters
   * @returns Array of matching tasks with project context
   */
  async searchTasks(filters: TaskSearchFilters): Promise<Array<{ task: Task; project: Project }>> {
    await this.ensureDirectory();

    const fs = await import('fs/promises');
    const files = await fs.readdir(this.storageDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const results: Array<{ task: Task; project: Project }> = [];

    for (const file of jsonFiles) {
      try {
        const filePath = path.join(this.storageDir, file);
        const data = await readJsonFile<ProjectData>(filePath);

        // Skip if project filter doesn't match
        if (filters.projectId && data.project.id !== filters.projectId) {
          continue;
        }

        for (const task of data.tasks) {
          // Apply filters
          if (filters.status && task.status !== filters.status) {
            continue;
          }
          if (filters.priority && task.priority !== filters.priority) {
            continue;
          }
          if (filters.assignee && task.assignee !== filters.assignee) {
            continue;
          }
          if (filters.dueBefore && task.dueDate && task.dueDate > filters.dueBefore) {
            continue;
          }
          if (filters.dueAfter && task.dueDate && task.dueDate < filters.dueAfter) {
            continue;
          }
          if (filters.tags && filters.tags.length > 0 && !filters.tags.some((tag) => task.tags.includes(tag))) {
            continue;
          }
          if (filters.searchText) {
            const searchText = filters.searchText.toLowerCase();
            const legacyDescription = isTaskDescriptionPath(task.description) ? '' : task.description;

            if (
              !task.title.toLowerCase().includes(searchText) &&
              !(task.summary ?? '').toLowerCase().includes(searchText) &&
              !legacyDescription.toLowerCase().includes(searchText)
            ) {
              continue;
            }
          }

          // Filter completed tasks (done status) unless includeCompleted is explicitly true
          if (filters.includeCompleted !== true && task.status === 'done') {
            continue;
          }

          results.push({ task, project: data.project });
        }
      } catch {
        // Skip invalid files
        continue;
      }
    }

    return results;
  }

  /**
   * Read the markdown description of a task
   */
  async readTaskDescription(projectId: string, taskId: string): Promise<{ path: string; content: string } | null> {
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

  /**
   * Move legacy inline task descriptions into markdown files
   */
  async migrateTaskDescriptions(): Promise<{ filesCreated: number; tasksUpdated: number }> {
    await this.ensureDirectory();

    const fs = await import('fs/promises');
    const entries = await fs.readdir(this.storageDir);
    const projectFiles = entries.filter((entry) => entry.endsWith('.json'));

    let filesCreated = 0;
    let tasksUpdated = 0;

    for (const file of projectFiles) {
      const projectId = file.slice(0, -'.json'.length);

      await this.runProjectMutation(projectId, async () => {
        const filePath = this.getFilePath(projectId);
        let projectData: ProjectData;

        try {
          projectData = await readJsonFile<ProjectData>(filePath);
        } catch {
          return;
        }

        let shouldSave = false;

        for (const task of projectData.tasks) {
          const descriptionIsPath = isTaskDescriptionPath(task.description);
          const existingContent = descriptionIsPath ? await readTaskFile(this.storageDir, task.description) : null;

          if (existingContent !== null) {
            if (!task.summary) {
              task.summary = summarizeTaskDescription(existingContent);
              shouldSave = true;
              tasksUpdated += 1;
            }
            continue;
          }

          const content = descriptionIsPath ? buildTaskFileTemplate(task.title) : normalizeTaskDescription(task.title, task.description);

          task.description = await writeTaskFile(this.storageDir, projectId, task.id, content);
          task.summary = summarizeTaskDescription(content);
          filesCreated += 1;
          tasksUpdated += 1;
          shouldSave = true;
        }

        if (shouldSave) {
          projectData.project.updatedAt = new Date().toISOString();
          await writeJsonFile(filePath, projectData);
        }
      });
    }

    return { filesCreated, tasksUpdated };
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
  async importBackupFromFile(filePath: string): Promise<{ path: string; result: ImportBackupResult }> {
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
   * Normalize and write the markdown task description file
   */
  async writeTaskDescription(
    projectId: string,
    taskId: string,
    title: string,
    description: string
  ): Promise<{ path: string; summary: string }> {
    const content = normalizeTaskDescription(title, description);
    const filePath = await writeTaskFile(this.storageDir, projectId, taskId, content);

    return { path: filePath, summary: summarizeTaskDescription(content) };
  }

  /**
   * Delete the markdown task description file
   */
  async deleteTaskDescription(projectId: string, taskId: string): Promise<void> {
    await deleteTaskFile(this.storageDir, projectId, taskId);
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
  async saveUserProjectTemplate(template: ProjectTemplateMetadata): Promise<{ name: string; file: string }> {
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
  async exportBackupToFile(outputPath?: string): Promise<{ path: string; bytes: number; backup: BackupData }> {
    const backup = await this.exportAllData();
    const filePath = this.resolveBackupFilePath(outputPath);
    const serialized = JSON.stringify(backup, null, 2);

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, serialized, 'utf-8');

    return { path: filePath, bytes: Buffer.byteLength(serialized, 'utf-8'), backup };
  }
}

export const storage = new ProjectStorage();
