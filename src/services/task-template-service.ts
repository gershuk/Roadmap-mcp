import type { Task, TaskPriority } from '../models/index.js';
import { storage } from '../storage/index.js';
import {
  deleteUserTaskTemplate,
  getBuiltinTaskTemplate,
  getUserTaskTemplate,
  listUserTaskTemplates,
  normalizeTaskTemplateName,
  readTaskTemplatesFromDirectory,
  resolveBuiltinTaskTemplateDirs,
  saveUserTaskTemplate,
  type SaveTaskTemplateInput,
  type TaskTemplate,
  type TaskTemplatePriority,
} from '../storage/task-templates.js';
import { TaskService } from './task-service.js';
import type { ServiceResult } from './types.js';

export interface ResolvedTaskTemplate extends TaskTemplate {
  source: 'builtin' | 'user';
}

export interface CreateTaskFromTemplateOverrides {
  title?: string;
  priority?: TaskPriority;
  tags?: string[];
}

function applyTemplateTitle(description: string, title: string): string {
  const lines = description.split('\n');
  const headingIndex = lines.findIndex((line) => line.trim().startsWith('# '));

  if (headingIndex === -1) {
    return `# ${title}\n\n${description}`;
  }

  lines[headingIndex] = `# ${title}`;
  return lines.join('\n');
}

/**
 * Task Template Service - reusable markdown task templates and task creation from them
 */
export const TaskTemplateService = {
  /**
   * List built-in and user task templates, user templates win on name conflicts
   */
  async list(): Promise<ServiceResult<ResolvedTaskTemplate[]>> {
    try {
      const templates = new Map<string, ResolvedTaskTemplate>();

      for (const directory of resolveBuiltinTaskTemplateDirs()) {
        for (const template of await readTaskTemplatesFromDirectory(directory)) {
          templates.set(template.name, { ...template, source: 'builtin' });
        }
      }

      for (const template of await listUserTaskTemplates(storage.getStorageDir())) {
        templates.set(template.name, { ...template, source: 'user' });
      }

      const sorted = Array.from(templates.values()).sort((a, b) => {
        if (a.source !== b.source) {
          return a.source === 'user' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });

      return { success: true, data: sorted };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list task templates',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Resolve a single task template by name
   */
  async get(name: string): Promise<ServiceResult<ResolvedTaskTemplate>> {
    try {
      const normalizedName = normalizeTaskTemplateName(name);
      if (!normalizedName) {
        return { success: false, error: `Invalid task template name '${name}'`, code: 'VALIDATION_ERROR' };
      }

      const userTemplate = await getUserTaskTemplate(storage.getStorageDir(), normalizedName);
      if (userTemplate) {
        return { success: true, data: { ...userTemplate, source: 'user' } };
      }

      for (const directory of resolveBuiltinTaskTemplateDirs()) {
        const builtinTemplates = await readTaskTemplatesFromDirectory(directory);
        const match = builtinTemplates.find((template) => template.name === normalizedName);
        if (match) {
          return { success: true, data: { ...match, source: 'builtin' } };
        }
      }

      return { success: false, error: `Task template '${name}' not found`, code: 'NOT_FOUND' };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to load task template',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Create or overwrite a user task template
   */
  async save(input: SaveTaskTemplateInput): Promise<ServiceResult<ResolvedTaskTemplate>> {
    try {
      const normalizedName = normalizeTaskTemplateName(input.name);
      if (!normalizedName) {
        return { success: false, error: `Invalid task template name '${input.name}'`, code: 'VALIDATION_ERROR' };
      }

      if (!input.description.trim()) {
        return { success: false, error: 'Template description is required', code: 'VALIDATION_ERROR' };
      }

      const builtinTemplate = await getBuiltinTaskTemplate(normalizedName);
      if (builtinTemplate) {
        return {
          success: false,
          error: `Built-in task template '${normalizedName}' cannot be modified`,
          code: 'VALIDATION_ERROR',
        };
      }

      const template = await saveUserTaskTemplate(storage.getStorageDir(), {
        ...input,
        name: normalizedName,
      });

      return { success: true, data: { ...template, source: 'user' } };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to save task template',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Delete a user task template
   */
  async remove(name: string): Promise<ServiceResult<{ deleted: boolean }>> {
    try {
      const normalizedName = normalizeTaskTemplateName(name);
      if (!normalizedName) {
        return { success: false, error: `Invalid task template name '${name}'`, code: 'VALIDATION_ERROR' };
      }

      const deleted = await deleteUserTaskTemplate(storage.getStorageDir(), normalizedName);
      if (!deleted) {
        const builtinTemplate = await getBuiltinTaskTemplate(normalizedName);
        if (builtinTemplate) {
          return {
            success: false,
            error: `Built-in task template '${normalizedName}' cannot be deleted`,
            code: 'VALIDATION_ERROR',
          };
        }
        return { success: false, error: `Task template '${name}' not found`, code: 'NOT_FOUND' };
      }

      return { success: true, data: { deleted: true } };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete task template',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Create a project task from a task template
   */
  async createTask(
    projectId: string,
    templateName: string,
    overrides: CreateTaskFromTemplateOverrides = {}
  ): Promise<ServiceResult<Task>> {
    const templateResult = await TaskTemplateService.get(templateName);
    if (!templateResult.success) {
      return templateResult;
    }

    const template = templateResult.data;
    const title = overrides.title?.trim() || template.title || template.name;
    const priority: TaskTemplatePriority = overrides.priority ?? template.priority;

    return TaskService.create(projectId, {
      title,
      description: applyTemplateTitle(template.description, title),
      priority,
      tags: overrides.tags ?? [],
    });
  },
};
