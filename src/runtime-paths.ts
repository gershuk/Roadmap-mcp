import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const APP_ROOT_ENV = 'ROADMAP_MCP_ROOT';

export type RuntimeAsset = 'builtinTemplates' | 'mcpDefaults';

const ASSET_LAYOUTS: Record<RuntimeAsset, { source: string[]; dist: string[] }> = {
  builtinTemplates: { source: ['src', 'storage', 'builtin-templates'], dist: ['assets', 'builtin-templates'] },
  mcpDefaults: { source: ['src', 'mcp', 'defaults'], dist: ['assets', 'mcp', 'defaults'] },
};

function getModuleDir(): string {
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
}

export function getAppRoot(): string {
  const override = process.env[APP_ROOT_ENV]?.trim();

  if (override) {
    const resolved = path.resolve(override);

    if (!fs.existsSync(resolved)) {
      throw new Error(`ROADMAP_MCP_ROOT points to a missing directory: ${resolved}`);
    }

    return resolved;
  }

  for (const start of [getModuleDir(), process.cwd()]) {
    let current = path.resolve(start);

    while (true) {
      if (fs.existsSync(path.join(current, 'package.json'))) {
        return current;
      }

      const parent = path.dirname(current);

      if (parent === current) {
        break;
      }

      current = parent;
    }
  }

  throw new Error(`Unable to locate the Roadmap-mcp root directory from ${getModuleDir()}; set ${APP_ROOT_ENV}`);
}

export function resolveAssetDir(asset: RuntimeAsset): string {
  const layout = ASSET_LAYOUTS[asset];
  const moduleDir = getModuleDir();
  const root = getAppRoot();
  const relativeModuleDir = path.relative(root, moduleDir);
  const runningFromDist = relativeModuleDir === 'dist' || relativeModuleDir.startsWith(`dist${path.sep}`);
  const sourceDir = path.join(root, ...layout.source);
  const distDir = path.join(root, 'dist', ...layout.dist);
  const candidates = runningFromDist ? [distDir, sourceDir] : [sourceDir, distDir];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(`Unable to locate runtime assets '${asset}'; checked: ${candidates.join(', ')}`);
}
