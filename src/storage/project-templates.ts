import * as fs from 'fs/promises';
import * as path from 'path';

import { getUserTemplatesDir, resolveBuiltinTemplateDirs } from './paths.js';

export type ProjectTemplatePriority = 'low' | 'medium' | 'high' | 'critical';

export interface ProjectTemplateTask {
  title: string;
  description: string;
  priority?: ProjectTemplatePriority;
  tags?: string[];
  estimatedHours?: number;
}

export interface ProjectTemplateMetadata {
  name: string;
  description: string;
  projectType: string;
  tasks: ProjectTemplateTask[];
  tags: Array<{ name: string; color: string }>;
}

export interface LoadedProjectTemplate {
  name: string;
  source: 'builtin' | 'user';
  template: ProjectTemplateMetadata;
}

const TEMPLATE_EXTENSION = '.json';
const BUILTIN_PROJECT_TEMPLATE_SUBDIR = 'project';

/**
 * Convert a human readable template name into a file-safe slug
 */
export function normalizeProjectTemplateName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '');
}

function resolveTemplateFile(directory: string, name: string): string {
  const normalizedName = normalizeProjectTemplateName(name);
  if (!normalizedName) {
    throw new Error(`Invalid template name '${name}'`);
  }

  const resolvedDirectory = path.resolve(directory);
  const filePath = path.resolve(resolvedDirectory, `${normalizedName}${TEMPLATE_EXTENSION}`);
  const relative = path.relative(resolvedDirectory, filePath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid template name '${name}'`);
  }

  return filePath;
}

async function readTemplatesFromDirectory(directory: string, source: 'builtin' | 'user'): Promise<LoadedProjectTemplate[]> {
  let entries: string[];

  try {
    entries = await fs.readdir(directory);
  } catch {
    return [];
  }

  const templates: LoadedProjectTemplate[] = [];

  for (const entry of entries) {
    if (!entry.endsWith(TEMPLATE_EXTENSION)) {
      continue;
    }

    try {
      const content = await fs.readFile(path.join(directory, entry), 'utf-8');
      const template = JSON.parse(content) as ProjectTemplateMetadata;
      if (!template || !Array.isArray(template.tasks)) {
        continue;
      }

      templates.push({ name: entry.replace(/\.json$/, ''), source, template });
    } catch {
      continue;
    }
  }

  return templates;
}

/**
 * List built-in project templates shipped with the package
 */
export async function listBuiltinProjectTemplates(): Promise<LoadedProjectTemplate[]> {
  const templates: LoadedProjectTemplate[] = [];

  for (const directory of resolveBuiltinTemplateDirs()) {
    templates.push(...(await readTemplatesFromDirectory(path.join(directory, BUILTIN_PROJECT_TEMPLATE_SUBDIR), 'builtin')));
  }

  return templates;
}

/**
 * Find a built-in project template by name
 */
export async function getBuiltinProjectTemplate(name: string): Promise<LoadedProjectTemplate | null> {
  const normalizedName = normalizeProjectTemplateName(name);
  if (!normalizedName) {
    return null;
  }

  for (const directory of resolveBuiltinTemplateDirs()) {
    const entries = await readTemplatesFromDirectory(path.join(directory, BUILTIN_PROJECT_TEMPLATE_SUBDIR), 'builtin');
    const match = entries.find((entry) => entry.name === normalizedName);
    if (match) {
      return match;
    }
  }

  return null;
}

/**
 * List user project templates stored next to the projects directory
 */
export async function listUserProjectTemplates(storageDir: string): Promise<LoadedProjectTemplate[]> {
  const templates = await readTemplatesFromDirectory(getUserTemplatesDir(storageDir), 'user');
  return templates.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Read a user project template by name
 */
export async function getUserProjectTemplate(storageDir: string, name: string): Promise<LoadedProjectTemplate | null> {
  const normalizedName = normalizeProjectTemplateName(name);
  if (!normalizedName) {
    return null;
  }

  try {
    const filePath = resolveTemplateFile(getUserTemplatesDir(storageDir), normalizedName);
    const content = await fs.readFile(filePath, 'utf-8');
    const template = JSON.parse(content) as ProjectTemplateMetadata;
    if (!template || !Array.isArray(template.tasks)) {
      return null;
    }

    return { name: normalizedName, source: 'user', template };
  } catch (error) {
    if (error instanceof Error && error.message.includes('ENOENT')) {
      return null;
    }
    throw error;
  }
}

/**
 * Save a user project template
 */
export async function saveUserProjectTemplate(
  storageDir: string,
  template: ProjectTemplateMetadata
): Promise<{ name: string; file: string }> {
  const directory = getUserTemplatesDir(storageDir);
  const name = normalizeProjectTemplateName(template.name);
  if (!name) {
    throw new Error(`Invalid template name '${template.name}'`);
  }

  await fs.mkdir(directory, { recursive: true });
  const file = resolveTemplateFile(directory, name);
  await fs.writeFile(file, `${JSON.stringify({ ...template, name }, null, 2)}\n`, 'utf-8');

  return { name, file };
}

/**
 * Delete a user project template, returning false when it does not exist
 */
export async function deleteUserProjectTemplate(storageDir: string, name: string): Promise<boolean> {
  try {
    const filePath = resolveTemplateFile(getUserTemplatesDir(storageDir), name);
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('ENOENT')) {
      return false;
    }
    throw error;
  }
}
