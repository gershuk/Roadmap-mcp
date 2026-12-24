import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

/**
 * Get the storage directory for roadmap-skill projects
 * Returns: ~/.roadmap-skill/projects
 */
export function getStorageDir(): string {
  const homeDir = os.homedir();
  return path.join(homeDir, '.roadmap-skill', 'projects');
}

/**
 * Get the directory that holds user templates
 * Returns: ~/.roadmap-skill/templates
 */
export function getUserTemplatesDir(storageDir: string = getStorageDir()): string {
  return path.join(path.dirname(path.resolve(storageDir)), 'templates');
}

/**
 * Resolve candidate directories with built-in templates shipped with the package
 */
export function resolveBuiltinTemplatesDirs(): string[] {
  const candidates: string[] = [];

  try {
    const require = createRequire(import.meta.url);
    const packageRoot = path.dirname(require.resolve('../../package.json'));
    candidates.push(path.join(packageRoot, 'templates'));
  } catch {
    // package.json is not resolvable in bundled builds
  }

  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.join(currentDir, 'templates'));
    candidates.push(path.join(currentDir, '..', 'templates'));
    candidates.push(path.join(currentDir, '..', '..', 'templates'));
  } catch {
    // import.meta.url is unavailable
  }

  candidates.push(path.join(process.cwd(), 'templates'));

  return candidates.filter((candidate, index) => candidates.indexOf(candidate) === index && fs.existsSync(candidate));
}
