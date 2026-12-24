import { z } from 'zod';
import * as path from 'path';
import * as fs from 'fs/promises';
import { storage } from '../storage/index.js';
import { TagService, TaskService } from '../services/index.js';
import { getUserTemplatesDir, resolveBuiltinTemplatesDirs } from '../utils/path-helpers.js';
import type { CreateProjectInput } from '../models/index.js';

type TemplatePriority = 'low' | 'medium' | 'high' | 'critical';

interface TemplateTask {
  title: string;
  description: string;
  priority?: TemplatePriority;
  tags?: string[];
  estimatedHours?: number;
}

interface TemplateMetadata {
  name: string;
  description: string;
  projectType: string;
  tasks: TemplateTask[];
  tags: Array<{ name: string; color: string }>;
}

interface LoadedTemplate {
  name: string;
  source: 'builtin' | 'user';
  template: TemplateMetadata;
}

function userTemplatesDir(): string {
  return getUserTemplatesDir(storage.getStorageDir());
}

const tagService = new TagService(storage);

function normalizeTemplateName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '');
}

function resolveTemplateFile(directory: string, name: string): string {
  const normalizedName = normalizeTemplateName(name);
  if (!normalizedName) {
    throw new Error(`Invalid template name '${name}'`);
  }

  const resolvedDirectory = path.resolve(directory);
  const filePath = path.resolve(resolvedDirectory, `${normalizedName}.json`);
  const relative = path.relative(resolvedDirectory, filePath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid template name '${name}'`);
  }

  return filePath;
}

async function readTemplatesFromDirectory(directory: string): Promise<LoadedTemplate[]> {
  let entries: string[];

  try {
    entries = await fs.readdir(directory);
  } catch {
    return [];
  }

  const templates: LoadedTemplate[] = [];

  for (const entry of entries) {
    if (!entry.endsWith('.json')) {
      continue;
    }

    try {
      const content = await fs.readFile(path.join(directory, entry), 'utf-8');
      const template = JSON.parse(content) as TemplateMetadata;
      if (!template || !Array.isArray(template.tasks)) {
        continue;
      }

      templates.push({
        name: entry.replace(/\.json$/, ''),
        source: 'builtin',
        template,
      });
    } catch {
      continue;
    }
  }

  return templates;
}

async function listAllTemplates(): Promise<LoadedTemplate[]> {
  const templates = new Map<string, LoadedTemplate>();

  for (const directory of resolveBuiltinTemplatesDirs()) {
    for (const entry of await readTemplatesFromDirectory(directory)) {
      templates.set(entry.name, entry);
    }
  }

  for (const entry of await readTemplatesFromDirectory(userTemplatesDir())) {
    templates.set(entry.name, { ...entry, source: 'user' });
  }

  return Array.from(templates.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function loadTemplate(templateName: string): Promise<LoadedTemplate | null> {
  const normalizedName = normalizeTemplateName(templateName);
  if (!normalizedName) {
    return null;
  }

  const userTemplates = await readTemplatesFromDirectory(userTemplatesDir());
  const userMatch = userTemplates.find((entry) => entry.name === normalizedName);
  if (userMatch) {
    return { ...userMatch, source: 'user' };
  }

  for (const directory of resolveBuiltinTemplatesDirs()) {
    const builtinTemplates = await readTemplatesFromDirectory(directory);
    const match = builtinTemplates.find((entry) => entry.name === normalizedName);
    if (match) {
      return match;
    }
  }

  return null;
}

export const listTemplatesTool = {
  name: 'list_templates',
  description: 'List all available project templates (built-in and user defined).',
  inputSchema: z.object({}),
  async execute() {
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
      };
    }
  },
};

export const getTemplateTool = {
  name: 'get_template',
  description: 'Get detailed information about a specific project template.',
  inputSchema: z.object({
    templateName: z.string().min(1, 'Template name is required'),
  }),
  async execute(input: { templateName: string }) {
    try {
      const loaded = await loadTemplate(input.templateName);

      if (!loaded) {
        return {
          success: false,
          error: `Template '${input.templateName}' not found`,
        };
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
      };
    }
  },
};

export const applyTemplateTool = {
  name: 'apply_template',
  description: 'Apply a project template: creates a new project, or adds the template tags and tasks to an existing project when projectId is provided. Tasks are created through the task service, so each task gets its markdown description file.',
  inputSchema: z.object({
    templateName: z.string().min(1, 'Template name is required'),
    projectName: z.string().optional(),
    projectId: z.string().optional(),
    description: z.string().optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format').optional(),
    targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format').optional(),
  }),
  async execute(input: {
    templateName: string;
    projectName?: string;
    projectId?: string;
    description?: string;
    startDate?: string;
    targetDate?: string;
  }) {
    try {
      const loaded = await loadTemplate(input.templateName);
      if (!loaded) {
        return { success: false, error: `Template '${input.templateName}' not found` };
      }

      const { template } = loaded;
      let projectId = input.projectId;

      if (projectId) {
        const existingProject = await storage.readProject(projectId);
        if (!existingProject) {
          return { success: false, error: `Project '${projectId}' not found` };
        }
      } else {
        const projectName = input.projectName?.trim();
        if (!projectName) {
          return { success: false, error: 'projectName is required when projectId is not provided' };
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
        const existingTag = existingTags.find(
          (tag) => tag.name.toLowerCase() === templateTag.name.toLowerCase()
        );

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
        const tagIds = (templateTask.tags ?? [])
          .map((tagName) => tagIdByName.get(tagName))
          .filter((id): id is string => Boolean(id));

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
      };
    }
  },
};

export const saveProjectAsTemplateTool = {
  name: 'save_project_as_template',
  description: 'Save an existing project as a user project template. Task descriptions are exported as markdown bodies and tags are stored by name.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    templateName: z.string().optional(),
    description: z.string().optional(),
  }),
  async execute(input: { projectId: string; templateName?: string; description?: string }) {
    try {
      const projectData = await storage.readProject(input.projectId);
      if (!projectData) {
        return { success: false, error: `Project '${input.projectId}' not found` };
      }

      const tagNameById = new Map(projectData.tags.map((tag) => [tag.id, tag.name]));
      const tasks: TemplateTask[] = [];

      for (const task of projectData.tasks) {
        const description = await storage.readTaskDescription(input.projectId, task.id);
        tasks.push({
          title: task.title,
          description: description?.content ?? '',
          priority: task.priority,
          tags: task.tags.map((tagId) => tagNameById.get(tagId)).filter((name): name is string => Boolean(name)),
        });
      }

      const name = normalizeTemplateName(input.templateName ?? projectData.project.name) || input.projectId;
      const template: TemplateMetadata = {
        name,
        description: input.description ?? projectData.project.description ?? '',
        projectType: projectData.project.projectType,
        tasks,
        tags: projectData.tags.map((tag) => ({ name: tag.name, color: tag.color })),
      };

      const directory = userTemplatesDir();
      await fs.mkdir(directory, { recursive: true });
      const filePath = resolveTemplateFile(directory, name);
      await fs.writeFile(filePath, `${JSON.stringify(template, null, 2)}\n`, 'utf-8');

      return {
        success: true,
        data: {
          name,
          file: filePath,
          taskCount: tasks.length,
          tagCount: template.tags.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to save project as template',
      };
    }
  },
};

export const deleteTemplateTool = {
  name: 'delete_template',
  description: 'Delete a user project template by name.',
  inputSchema: z.object({
    templateName: z.string().min(1, 'Template name is required'),
  }),
  async execute(input: { templateName: string }) {
    try {
      const filePath = resolveTemplateFile(userTemplatesDir(), input.templateName);
      await fs.unlink(filePath);

      return {
        success: true,
        data: { name: normalizeTemplateName(input.templateName), deleted: true },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete template',
      };
    }
  },
};