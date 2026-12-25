import * as os from 'os';
import * as path from 'path';

import { resolveAssetDir } from '../runtime-paths.js';

/**
 * Get the storage directory for Roadmap-mcp projects
 * Returns: ~/.roadmap-mcp/projects
 */
export function getStorageDir(): string {
  const homeDir = os.homedir();
  return path.join(homeDir, '.roadmap-mcp', 'projects');
}

/**
 * Get the directory that holds user templates
 * Returns: ~/.roadmap-mcp/templates
 */
export function getUserTemplatesDir(storageDir: string = getStorageDir()): string {
  return path.join(path.dirname(path.resolve(storageDir)), 'templates');
}

/**
 * Get the directory with built-in project and task templates shipped with the package
 */
export function getBuiltinTemplatesDir(): string {
  return resolveAssetDir('builtinTemplates');
}
