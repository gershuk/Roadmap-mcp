import * as fs from 'fs/promises';
import * as path from 'path';
import { resolveBuiltinTemplateDirs } from './paths.js';

export type TaskTemplatePriority = 'low' | 'medium' | 'high' | 'critical';

export interface TaskTemplate {
  name: string;
  title: string;
  description: string;
  priority: TaskTemplatePriority;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTaskTemplateInput {
  name: string;
  description: string;
  title?: string;
  priority?: TaskTemplatePriority;
}

const TEMPLATE_EXTENSION = '.json';
const TASK_TEMPLATE_SUBDIR = 'task-templates';
const BUILTIN_TASK_TEMPLATE_SUBDIR = 'task';
const DEFAULT_PRIORITY: TaskTemplatePriority = 'medium';
const PRIORITIES: TaskTemplatePriority[] = ['low', 'medium', 'high', 'critical'];

/**
 * Convert a human readable template name into a file-safe slug
 */
export function normalizeTaskTemplateName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '');
}

/**
 * Resolve the user task templates directory that lives next to the projects directory
 */
function resolveTaskTemplatesDir(storageDir: string): string {
  return path.join(path.dirname(path.resolve(storageDir)), TASK_TEMPLATE_SUBDIR);
}

/**
 * Resolve built-in task template directories shipped with the package
 */
export function resolveBuiltinTaskTemplateDirs(): string[] {
  return resolveBuiltinTemplateDirs().map((directory) => path.join(directory, BUILTIN_TASK_TEMPLATE_SUBDIR));
}

function resolveTemplateFilePath(directory: string, name: string): string {
  const normalizedName = normalizeTaskTemplateName(name);

  if (!normalizedName) {
    throw new Error(`Invalid task template name '${name}'`);
  }

  const resolvedDirectory = path.resolve(directory);
  const filePath = path.resolve(resolvedDirectory, `${normalizedName}${TEMPLATE_EXTENSION}`);
  const relative = path.relative(resolvedDirectory, filePath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid task template name '${name}'`);
  }

  return filePath;
}

function parseTaskTemplate(raw: unknown, fallbackName: string): TaskTemplate | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const source = raw as Partial<TaskTemplate>;
  if (typeof source.description !== 'string' || !source.description.trim()) {
    return null;
  }

  const now = new Date().toISOString();
  const name = normalizeTaskTemplateName(typeof source.name === 'string' && source.name ? source.name : fallbackName);
  const priority = PRIORITIES.includes(source.priority as TaskTemplatePriority)
    ? (source.priority as TaskTemplatePriority)
    : DEFAULT_PRIORITY;

  return {
    name,
    title: typeof source.title === 'string' ? source.title.trim() : '',
    description: source.description,
    priority,
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : now,
  };
}

/**
 * Read every task template stored in a directory
 */
export async function readTaskTemplatesFromDirectory(directory: string): Promise<TaskTemplate[]> {
  let entries: string[];

  try {
    entries = await fs.readdir(directory);
  } catch {
    return [];
  }

  const templates: TaskTemplate[] = [];

  for (const entry of entries) {
    if (!entry.endsWith(TEMPLATE_EXTENSION)) {
      continue;
    }

    try {
      const content = await fs.readFile(path.join(directory, entry), 'utf-8');
      const template = parseTaskTemplate(JSON.parse(content), entry.slice(0, -TEMPLATE_EXTENSION.length));
      if (template && template.name) {
        templates.push(template);
      }
    } catch {
      continue;
    }
  }

  return templates;
}

/**
 * List built-in task templates shipped with the package
 */
export async function listBuiltinTaskTemplates(): Promise<TaskTemplate[]> {
  const templates: TaskTemplate[] = [];

  for (const directory of resolveBuiltinTaskTemplateDirs()) {
    templates.push(...(await readTaskTemplatesFromDirectory(directory)));
  }

  return templates;
}

/**
 * Find a built-in task template by name
 */
export async function getBuiltinTaskTemplate(name: string): Promise<TaskTemplate | null> {
  const normalizedName = normalizeTaskTemplateName(name);
  if (!normalizedName) {
    return null;
  }

  for (const directory of resolveBuiltinTaskTemplateDirs()) {
    for (const template of await readTaskTemplatesFromDirectory(directory)) {
      if (template.name === normalizedName) {
        return template;
      }
    }
  }

  return null;
}

/**
 * List user task templates
 */
export async function listUserTaskTemplates(storageDir: string): Promise<TaskTemplate[]> {
  const templates = await readTaskTemplatesFromDirectory(resolveTaskTemplatesDir(storageDir));
  return templates.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Read a user task template by name
 */
export async function getUserTaskTemplate(storageDir: string, name: string): Promise<TaskTemplate | null> {
  try {
    const filePath = resolveTemplateFilePath(resolveTaskTemplatesDir(storageDir), name);
    const content = await fs.readFile(filePath, 'utf-8');
    return parseTaskTemplate(JSON.parse(content), name);
  } catch (error) {
    if (error instanceof Error && error.message.includes('ENOENT')) {
      return null;
    }
    throw error;
  }
}

/**
 * Create or overwrite a user task template
 */
export async function saveUserTaskTemplate(storageDir: string, input: SaveTaskTemplateInput): Promise<TaskTemplate> {
  const directory = resolveTaskTemplatesDir(storageDir);
  const normalizedName = normalizeTaskTemplateName(input.name);
  const filePath = resolveTemplateFilePath(directory, input.name);
  const existing = await getUserTaskTemplate(storageDir, normalizedName);
  const now = new Date().toISOString();

  const template: TaskTemplate = {
    name: normalizedName,
    title: input.title?.trim() ?? existing?.title ?? '',
    description: input.description,
    priority: input.priority ?? existing?.priority ?? DEFAULT_PRIORITY,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(template, null, 2)}\n`, 'utf-8');

  return template;
}

/**
 * Delete a user task template, returning false when it does not exist
 */
export async function deleteUserTaskTemplate(storageDir: string, name: string): Promise<boolean> {
  try {
    const filePath = resolveTemplateFilePath(resolveTaskTemplatesDir(storageDir), name);
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('ENOENT')) {
      return false;
    }
    throw error;
  }
}
