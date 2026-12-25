import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

/**
 * Resolve candidate directories with built-in MCP surface definitions shipped with the package
 * (prompts and resource definitions live in src/mcp/defaults/)
 */
export function resolveBuiltinMcpDefaultDirs(): string[] {
  const candidates: string[] = [];

  try {
    const require = createRequire(import.meta.url);
    const packageRoot = path.dirname(require.resolve('../../package.json'));
    candidates.push(path.join(packageRoot, 'src', 'mcp', 'defaults'));
  } catch {
    // package.json is not resolvable in bundled builds
  }

  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.join(currentDir, 'defaults'));
    candidates.push(path.join(currentDir, '..', 'defaults'));
    candidates.push(path.join(currentDir, '..', '..', 'defaults'));
    candidates.push(path.join(currentDir, '..', 'src', 'mcp', 'defaults'));
    candidates.push(path.join(currentDir, '..', '..', 'src', 'mcp', 'defaults'));
  } catch {
    // import.meta.url is unavailable
  }

  candidates.push(path.join(process.cwd(), 'src', 'mcp', 'defaults'));

  return candidates.filter((candidate, index) => candidates.indexOf(candidate) === index && fs.existsSync(candidate));
}
