import * as fs from 'fs';
import * as path from 'path';

import type { GetPromptResult, Prompt, PromptMessage } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import { resolveBuiltinMcpSurfaceDirs } from '../../utils/path-helpers.js';

/**
 * Prompts are JSON files in the built-in MCP surface directory (src/mcp/surface/prompts)
 * and are discovered at runtime, so a new file is a new prompt without code changes
 */
const PROMPTS_SUBDIR = 'prompts';
const PROMPTS_EXTENSION = '.json';
const MISSING_ARGUMENT = '[not provided]';
const DEFAULT_PROMPT_ORDER = Number.MAX_SAFE_INTEGER;
const PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

const promptArgumentSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  required: z.boolean().default(false),
});

const promptFileSchema = z.object({
  name: z.string().min(1),
  order: z.number().int().optional(),
  description: z.string().min(1),
  resultDescription: z.string().min(1).optional(),
  arguments: z.array(promptArgumentSchema).default([]),
  template: z.string().min(1),
});

interface LoadedPrompt {
  prompt: Prompt;
  order: number;
  resultDescription: string;
  template: string;
}

let cache: Map<string, LoadedPrompt> | null = null;

function resolvePromptDirs(): string[] {
  return resolveBuiltinMcpSurfaceDirs().map((directory) => path.join(directory, PROMPTS_SUBDIR));
}

function validatePlaceholders(name: string, filePath: string, template: string, declared: Set<string>): void {
  for (const match of template.matchAll(PLACEHOLDER_PATTERN)) {
    const placeholder = match[1];

    if (!declared.has(placeholder)) {
      throw new Error(`Prompt '${name}' in ${filePath} uses undeclared argument '{{${placeholder}}}'`);
    }
  }
}

function parsePromptFile(filePath: string): LoadedPrompt {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
  const parsed = promptFileSchema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`).join('; ');
    throw new Error(`Invalid prompt file ${filePath}: ${details}`);
  }

  const file = parsed.data;
  const argumentsList = file.arguments.map((arg) => ({
    name: arg.name,
    description: arg.description,
    required: arg.required,
  }));

  validatePlaceholders(file.name, filePath, file.template, new Set(argumentsList.map((arg) => arg.name)));

  return {
    prompt: {
      name: file.name,
      description: file.description,
      arguments: argumentsList,
    },
    order: file.order ?? DEFAULT_PROMPT_ORDER,
    resultDescription: file.resultDescription ?? file.description,
    template: file.template,
  };
}

function loadPrompts(): Map<string, LoadedPrompt> {
  if (cache) {
    return cache;
  }

  const loaded = new Map<string, LoadedPrompt>();

  for (const directory of resolvePromptDirs()) {
    let entries: string[];

    try {
      entries = fs.readdirSync(directory);
    } catch {
      continue;
    }

    const fileNames = entries.filter((entry) => entry.endsWith(PROMPTS_EXTENSION)).sort();

    for (const fileName of fileNames) {
      const loadedPrompt = parsePromptFile(path.join(directory, fileName));

      // The first MCP surface directory wins, so the package definitions take precedence
      if (!loaded.has(loadedPrompt.prompt.name)) {
        loaded.set(loadedPrompt.prompt.name, loadedPrompt);
      }
    }
  }

  const ordered = Array.from(loaded.values()).sort((a, b) => a.order - b.order || a.prompt.name.localeCompare(b.prompt.name));
  cache = new Map(ordered.map((entry) => [entry.prompt.name, entry]));
  return cache;
}

function formatArgumentValue(value?: string): string {
  return value && value.trim() ? value.trim() : MISSING_ARGUMENT;
}

function renderTemplate(template: string, args?: Record<string, string>): string {
  return template.replace(PLACEHOLDER_PATTERN, (_match, name: string) => formatArgumentValue(args?.[name]));
}

/**
 * Get all available Prompts with their metadata
 */
export function getAllPrompts(): Prompt[] {
  return Array.from(loadPrompts().values(), (entry) => entry.prompt);
}

/**
 * Build a Prompt result by name, substituting the provided arguments into its template
 */
export function getPromptByName(name: string, args?: Record<string, string>): GetPromptResult | null {
  const loadedPrompt = loadPrompts().get(name);

  if (!loadedPrompt) {
    return null;
  }

  const messages: PromptMessage[] = [
    {
      role: 'user',
      content: {
        type: 'text',
        text: renderTemplate(loadedPrompt.template, args),
      },
    },
  ];

  return {
    description: loadedPrompt.resultDescription,
    messages,
  };
}
