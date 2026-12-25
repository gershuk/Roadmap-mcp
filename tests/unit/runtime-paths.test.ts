import { existsSync } from 'fs';
import { join } from 'path';

import { describe, expect, it } from 'vitest';

import { getAppRoot, resolveAssetDir } from '../../src/runtime-paths.js';
import { getBuiltinTemplatesDir } from '../../src/storage/paths.js';

describe('runtime paths', () => {
  it('resolves built-in templates and MCP defaults', () => {
    const appRoot = getAppRoot();
    const builtinTemplatesDir = resolveAssetDir('builtinTemplates');
    const mcpDefaultsDir = resolveAssetDir('mcpDefaults');

    expect(builtinTemplatesDir).toBe(getBuiltinTemplatesDir());
    expect(existsSync(appRoot)).toBe(true);
    expect(existsSync(join(builtinTemplatesDir, 'project', 'web-app.json'))).toBe(true);
    expect(existsSync(join(builtinTemplatesDir, 'task', 'feature.json'))).toBe(true);
    expect(existsSync(join(mcpDefaultsDir, 'prompts', 'quick-capture.json'))).toBe(true);
    expect(existsSync(join(mcpDefaultsDir, 'resources', 'projects.json'))).toBe(true);
  });
});
