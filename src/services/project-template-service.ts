import * as fs from 'fs/promises';
import * as path from 'path';

import type { CreateProjectInput } from '../models/index.js';
import {
  normalizeProjectTemplateName,
  storage,
  type LoadedProjectTemplate,
  type ProjectTemplateMetadata,
  type ProjectTemplatePriority,
  type ProjectTemplateTask,
} from '../storage/index.js';
import { resolveBuiltinTemplateDirs } from '../utils/path-helpers.js';
import { TagService } from './tag-service.js';
import { TaskService } from './task-service.js';
import type { ServiceResult } from './types.js';

interface ApplyProjectTemplateInput {
  templateName: string;
  projectName?: string;
  projectId?: string;
  description?: string;
  startDate?: string;
  targetDate?: string;
}

const tagService = new TagService(storage);
const PROJECT_TEMPLATE_SUBDIR = 'project';

/**
 * Resolve built-in project template directories shipped with the package
 */
function resolveBuiltinProjectTemplateDirs(): string[] {
  return resolveBuiltinTemplateDirs().map((directory) => path.join(directory, PROJECT_TEMPLATE_SUBDIR));
}

async function readTemplatesFromDirectory(directory: string): Promise<LoadedProjectTemplate[]> {
  let entries: string[];

  try {
    entries = await fs.readdir(directory);
  } catch {
    return [];
  }

  const templates: LoadedProjectTemplate[] = [];

  for (const entry of entries) {
    if (!entry.endsWith('.json')) {
      continue;
    }

    try {
      const content = await fs.readFile(path.join(directory, entry), 'utf-8');
      const template = JSON.parse(content) as ProjectTemplateMetadata;
      if (!template || !Array.isArray(template.tasks)) {
        continue;
      }

      templates.push({ name: entry.replace(/\.json$/, ''), source: 'builtin', template });
    } catch {
      continue;
    }
  }

  return templates;
}

async function listAllTemplates(): Promise<LoadedProjectTemplate[]> {
  const templates = new Map<string, LoadedProjectTemplate>();

  for (const directory of resolveBuiltinProjectTemplateDirs()) {
    for (const entry of await readTemplatesFromDirectory(directory)) {
      templates.set(entry.name, entry);
    }
  }

  for (const entry of await storage.listUserProjectTemplates()) {
    templates.set(entry.name, entry);
  }

  return Array.from(templates.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function loadBuiltinTemplate(templateName: string): Promise<LoadedProjectTemplate | null> {
  const normalizedName = normalizeProjectTemplateName(templateName);
  if (!normalizedName) {
    return null;
  }

  for (const directory of resolveBuiltinProjectTemplateDirs()) {
    const builtinTemplates = await readTemplatesFromDirectory(directory);
    const match = builtinTemplates.find((entry) => entry.name === normalizedName);
    if (match) {
      return match;
    }
  }

  return null;
}

async function loadTemplate(templateName: string): Promise<LoadedProjectTemplate | null> {
  const normalizedName = normalizeProjectTemplateName(templateName);
  if (!normalizedName) {
    return null;
  }

  const userMatch = await storage.getUserProjectTemplate(normalizedName);
  if (userMatch) {
    return userMatch;
  }

  return await loadBuiltinTemplate(normalizedName);
}
export const ProjectTemplateService = {
  async list(): Promise<
    ServiceResult<
      Array<{
        name: string;
        source: 'builtin' | 'user';
        displayName: string;
        description: string;
        projectType: string;
        taskCount: number;
        tagCount: number;
      }>
    >
  > {
    try {
      const templates = await listAllTemplates();

      return {
        success: true,
        data: templates.map(({ name, source, template }) => ({
          name,
          source,
          displayName: template.name,
          description: template.description,
          projectType: template.projectType,
          taskCount: template.tasks.length,
          tagCount: Array.isArray(template.tags) ? template.tags.length : 0,
        })),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list templates',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async get(templateName: string): Promise<
    ServiceResult<{
      name: string;
      source: 'builtin' | 'user';
      description: string;
      projectType: string;
      tasks: Array<{
        title: string;
        description: string;
        priority: ProjectTemplatePriority;
        tags: string[];
        estimatedHours?: number;
      }>;
      tags: Array<{ name: string; color: string }>;
    }>
  > {
    try {
      const loaded = await loadTemplate(templateName);
      if (!loaded) {
        return { success: false, error: `Template '${templateName}' not found`, code: 'NOT_FOUND' };
      }

      const { template } = loaded;

      return {
        success: true,
        data: {
          name: template.name,
          source: loaded.source,
          description: template.description,
          projectType: template.projectType,
          tasks: template.tasks.map((task) => ({
            title: task.title,
            description: task.description,
            priority: task.priority ?? 'medium',
            tags: task.tags ?? [],
            estimatedHours: task.estimatedHours,
          })),
          tags: Array.isArray(template.tags) ? template.tags : [],
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get template',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async apply(input: ApplyProjectTemplateInput): Promise<
    ServiceResult<{
      project: unknown;
      projectId: string;
      template: string;
      taskCount: number;
      tagCount: number;
      tasksCreated: Array<{ id: string; title: string; priority: string }>;
      tagsCreated: Array<{ id: string; name: string; color: string }>;
    }>
  > {
    try {
      const loaded = await loadTemplate(input.templateName);
      if (!loaded) {
        return { success: false, error: `Template '${input.templateName}' not found`, code: 'NOT_FOUND' };
      }

      const { template } = loaded;
      let projectId = input.projectId;

      if (projectId) {
        const existingProject = await storage.readProject(projectId);
        if (!existingProject) {
          return { success: false, error: `Project '${projectId}' not found`, code: 'NOT_FOUND' };
        }
      } else {
        const projectName = input.projectName?.trim();
        if (!projectName) {
          return {
            success: false,
            error: 'projectName is required when projectId is not provided',
            code: 'VALIDATION_ERROR',
          };
        }

        const projectInput: CreateProjectInput = {
          name: projectName,
          description: input.description || template.description || '',
          projectType: template.projectType as CreateProjectInput['projectType'],
          startDate: input.startDate || new Date().toISOString().split('T')[0],
          targetDate: input.targetDate || new Date().toISOString().split('T')[0],
        };

        const projectData = await storage.createProject(projectInput);
        projectId = projectData.project.id;
      }

      const currentProject = await storage.readProject(projectId);
      const existingTags = currentProject?.tags ?? [];
      const tagIdByName = new Map<string, string>();
      const tagsCreated: Array<{ id: string; name: string; color: string }> = [];

      for (const templateTag of template.tags ?? []) {
        const existingTag = existingTags.find((tag) => tag.name.toLowerCase() === templateTag.name.toLowerCase());

        if (existingTag) {
          tagIdByName.set(templateTag.name, existingTag.id);
          continue;
        }

        const createdTag = await tagService.create(projectId, {
          name: templateTag.name,
          color: templateTag.color,
        });

        if (createdTag.success) {
          tagIdByName.set(templateTag.name, createdTag.data.id);
          tagsCreated.push({ id: createdTag.data.id, name: createdTag.data.name, color: createdTag.data.color });
        }
      }

      const tasksCreated: Array<{ id: string; title: string; priority: string }> = [];

      for (const templateTask of template.tasks) {
        const tagIds = (templateTask.tags ?? []).map((tagName) => tagIdByName.get(tagName)).filter((id): id is string => Boolean(id));

        const createdTask = await TaskService.create(projectId, {
          title: templateTask.title,
          description: templateTask.description ?? '',
          priority: templateTask.priority ?? 'medium',
          tags: tagIds,
        });

        if (createdTask.success) {
          tasksCreated.push({
            id: createdTask.data.id,
            title: createdTask.data.title,
            priority: createdTask.data.priority,
          });
        }
      }

      const finalProject = await storage.readProject(projectId);

      return {
        success: true,
        data: {
          project: finalProject?.project,
          projectId,
          template: loaded.name,
          taskCount: tasksCreated.length,
          tagCount: tagsCreated.length,
          tasksCreated,
          tagsCreated,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to apply template',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async saveProject(input: {
    projectId: string;
    templateName?: string;
    description?: string;
  }): Promise<ServiceResult<{ name: string; file: string; taskCount: number; tagCount: number }>> {
    try {
      const projectData = await storage.readProject(input.projectId);
      if (!projectData) {
        return { success: false, error: `Project '${input.projectId}' not found`, code: 'NOT_FOUND' };
      }

      const name = normalizeProjectTemplateName(input.templateName ?? projectData.project.name) || input.projectId;
      const builtinTemplate = await loadBuiltinTemplate(name);
      if (builtinTemplate) {
        return {
          success: false,
          error: `Built-in project template '${name}' cannot be modified`,
          code: 'VALIDATION_ERROR',
        };
      }

      const tagNameById = new Map(projectData.tags.map((tag) => [tag.id, tag.name]));
      const tasks: ProjectTemplateTask[] = [];

      for (const task of projectData.tasks) {
        const description = await storage.readTaskDescription(input.projectId, task.id);
        tasks.push({
          title: task.title,
          description: description?.content ?? '',
          priority: task.priority,
          tags: task.tags.map((tagId) => tagNameById.get(tagId)).filter((tagName): tagName is string => Boolean(tagName)),
        });
      }

      const template: ProjectTemplateMetadata = {
        name,
        description: input.description ?? projectData.project.description ?? '',
        projectType: projectData.project.projectType,
        tasks,
        tags: projectData.tags.map((tag) => ({ name: tag.name, color: tag.color })),
      };

      const saved = await storage.saveUserProjectTemplate(template);

      return {
        success: true,
        data: {
          name: saved.name,
          file: saved.file,
          taskCount: tasks.length,
          tagCount: template.tags.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to save project as template',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async remove(templateName: string): Promise<ServiceResult<{ name: string; deleted: boolean }>> {
    try {
      const name = normalizeProjectTemplateName(templateName);
      const builtinTemplate = await loadBuiltinTemplate(name);
      if (builtinTemplate) {
        return {
          success: false,
          error: `Built-in project template '${name}' cannot be deleted`,
          code: 'VALIDATION_ERROR',
        };
      }

      const deleted = await storage.deleteUserProjectTemplate(templateName);
      if (!deleted) {
        return { success: false, error: `Template '${templateName}' not found`, code: 'NOT_FOUND' };
      }

      return { success: true, data: { name, deleted: true } };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete template',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
