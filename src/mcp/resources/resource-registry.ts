import * as fs from 'fs';
import * as path from 'path';

import type { Resource, ResourceTemplate } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { resolveBuiltinMcpSurfaceDirs } from '../../utils/path-helpers.js';

/**
 * Resource definitions live in JSON files in the built-in MCP surface directory (src/mcp/surface/resources)
 * and are discovered at runtime, so a new resource definition is a new file without code changes.
 * Only the resource payload builders stay in code.
 */
const RESOURCES_SUBDIR = 'resources';
const RESOURCES_EXTENSION = '.json';
const DEFAULT_MIME_TYPE = 'application/json';
const DEFAULT_ORDER = Number.MAX_SAFE_INTEGER;
const PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
const URI_PARAMETER_PATTERN = /\{\s*([a-zA-Z0-9_]+)\s*\}/g;

export type ResourceListScope = 'project' | 'graph' | 'project-template' | 'task-template';

export interface ResourceListSpec {
  scope: ResourceListScope;
  name: string;
  description: string;
  defaults: Record<string, string>;
}

export interface ResourceDefinition {
  id: string;
  kind: 'static' | 'template';
  order: number;
  uri: string | null;
  uriTemplate: string | null;
  name: string;
  mimeType: string;
  description: string;
  list: ResourceListSpec | null;
}

interface ResourceMatcher {
  definition: ResourceDefinition;
  regex: RegExp;
  params: string[];
}

interface ResourceRegistry {
  definitions: ResourceDefinition[];
  matchers: ResourceMatcher[];
}

const resourceListSchema = z.object({
  scope: z.enum(['project', 'graph', 'project-template', 'task-template']),
  name: z.string().min(1),
  description: z.string().min(1),
  defaults: z.record(z.string()).optional(),
});

const resourceFileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['static', 'template']),
    order: z.number().int().optional(),
    uri: z.string().min(1).optional(),
    uriTemplate: z.string().min(1).optional(),
    name: z.string().min(1),
    mimeType: z.string().min(1).optional(),
    description: z.string().min(1),
    list: resourceListSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'static' && !value.uri) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['uri'], message: 'a static resource requires uri' });
    }

    if (value.kind === 'template' && !value.uriTemplate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['uriTemplate'], message: 'a resource template requires uriTemplate' });
    }
  });

let cache: ResourceRegistry | null = null;

function resolveResourceDirs(): string[] {
  return resolveBuiltinMcpSurfaceDirs().map((directory) => path.join(directory, RESOURCES_SUBDIR));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTemplateMatcher(uriTemplate: string): { regex: RegExp; params: string[] } {
  const params: string[] = [];
  const pattern = escapeRegExp(uriTemplate).replace(/\\\{\s*([a-zA-Z0-9_]+)\s*\\\}/g, (_match, name: string) => {
    params.push(name);
    return '([^/]+)';
  });

  return { regex: new RegExp(`^${pattern}$`), params };
}

function parseResourceFile(filePath: string): ResourceDefinition {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
  const parsed = resourceFileSchema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`).join('; ');
    throw new Error(`Invalid resource file ${filePath}: ${details}`);
  }

  const file = parsed.data;

  return {
    id: file.id,
    kind: file.kind,
    order: file.order ?? DEFAULT_ORDER,
    uri: file.kind === 'static' ? (file.uri ?? null) : null,
    uriTemplate: file.kind === 'template' ? (file.uriTemplate ?? null) : null,
    name: file.name,
    mimeType: file.mimeType ?? DEFAULT_MIME_TYPE,
    description: file.description,
    list: file.list
      ? {
          scope: file.list.scope,
          name: file.list.name,
          description: file.list.description,
          defaults: file.list.defaults ?? {},
        }
      : null,
  };
}

function loadRegistry(): ResourceRegistry {
  if (cache) {
    return cache;
  }

  const loaded = new Map<string, ResourceDefinition>();

  for (const directory of resolveResourceDirs()) {
    let entries: string[];

    try {
      entries = fs.readdirSync(directory);
    } catch {
      continue;
    }

    const fileNames = entries.filter((entry) => entry.endsWith(RESOURCES_EXTENSION)).sort();

    for (const fileName of fileNames) {
      const definition = parseResourceFile(path.join(directory, fileName));

      // The first MCP surface directory wins, so the package definitions take precedence
      if (!loaded.has(definition.id)) {
        loaded.set(definition.id, definition);
      }
    }
  }

  const definitions = Array.from(loaded.values()).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const matchers: ResourceMatcher[] = [];

  for (const definition of definitions) {
    if (definition.kind === 'template' && definition.uriTemplate) {
      matchers.push({ definition, ...buildTemplateMatcher(definition.uriTemplate) });
    }
  }

  cache = { definitions, matchers };
  return cache;
}

function renderText(text: string, vars: Record<string, string>, defaults: Record<string, string> = {}): string {
  return text.replace(PLACEHOLDER_PATTERN, (_match, name: string) => {
    const value = vars[name];
    return value ? value : (defaults[name] ?? '');
  });
}

function renderUri(uriTemplate: string, vars: Record<string, string>): string {
  return uriTemplate.replace(URI_PARAMETER_PATTERN, (_match, name: string) => vars[name] ?? '');
}

/**
 * Get all resource definitions loaded from the resource JSON files
 */
export function getResourceDefinitions(): ResourceDefinition[] {
  return loadRegistry().definitions;
}

/**
 * Static resources that can be read without any arguments
 */
export function getStaticResources(): Resource[] {
  return getResourceDefinitions()
    .filter((definition) => definition.kind === 'static' && definition.uri)
    .map((definition) => ({
      uri: definition.uri as string,
      name: definition.name,
      mimeType: definition.mimeType,
      description: definition.description,
    }));
}

/**
 * Resource templates for parametrized URIs
 */
export function getResourceTemplates(): ResourceTemplate[] {
  return getResourceDefinitions()
    .filter((definition) => definition.kind === 'template' && definition.uriTemplate)
    .map((definition) => ({
      uriTemplate: definition.uriTemplate as string,
      name: definition.name,
      mimeType: definition.mimeType,
      description: definition.description,
    }));
}

/**
 * Enumerable resource definitions for a scope, in definition order
 */
export function getListSpecs(scope: ResourceListScope): Array<{ definition: ResourceDefinition; list: ResourceListSpec }> {
  return getResourceDefinitions()
    .filter((definition) => definition.list?.scope === scope)
    .map((definition) => ({ definition, list: definition.list as ResourceListSpec }));
}

/**
 * Build a concrete resource entry for an enumerable definition
 */
export function buildListedResource(definition: ResourceDefinition, vars: Record<string, string>): Resource {
  const list = definition.list as ResourceListSpec;

  return {
    uri: renderUri(definition.uriTemplate ?? '', vars),
    name: renderText(list.name, vars, list.defaults),
    mimeType: definition.mimeType,
    description: renderText(list.description, vars, list.defaults),
  };
}

/**
 * Match a URI against the static resources and the resource templates
 */
export function resolveResourceRequest(uri: string): { definition: ResourceDefinition; params: Record<string, string> } | null {
  const registry = loadRegistry();

  for (const definition of registry.definitions) {
    if (definition.kind === 'static' && definition.uri === uri) {
      return { definition, params: {} };
    }
  }

  for (const matcher of registry.matchers) {
    const match = matcher.regex.exec(uri);

    if (!match) {
      continue;
    }

    const params: Record<string, string> = {};
    matcher.params.forEach((name, index) => {
      params[name] = match[index + 1];
    });

    return { definition: matcher.definition, params };
  }

  return null;
}
