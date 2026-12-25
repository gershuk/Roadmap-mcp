import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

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
 * Resolve candidate directories with built-in MCP surface definitions shipped with the package
 * (prompts and resource definitions live in src/mcp/defaults/)
 */
export function resolveBuiltinMcpDefaultDirs(): string[] {
  return resolvePackageDirs('src', 'mcp', 'defaults');
}

/**
 * Resolve candidate directories with built-in templates shipped with the package
 * (project and task templates live in src/services/builtin-templates/)
 */
export function resolveBuiltinTemplateDirs(): string[] {
  return resolvePackageDirs('src', 'services', 'builtin-templates');
}

/**
 * Resolve candidate directory paths for a top-level folder shipped with the package
 */
function resolvePackageDirs(...segments: string[]): string[] {
  const candidates: string[] = [];

  try {
    const require = createRequire(import.meta.url);
    const packageRoot = path.dirname(require.resolve('../../package.json'));
    candidates.push(path.join(packageRoot, ...segments));
  } catch {
    // package.json is not resolvable in bundled builds
  }

  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.join(currentDir, ...segments));
    candidates.push(path.join(currentDir, '..', ...segments));
    candidates.push(path.join(currentDir, '..', '..', ...segments));
  } catch {
    // import.meta.url is unavailable
  }

  candidates.push(path.join(process.cwd(), ...segments));

  return candidates.filter((candidate, index) => candidates.indexOf(candidate) === index && fs.existsSync(candidate));
}
