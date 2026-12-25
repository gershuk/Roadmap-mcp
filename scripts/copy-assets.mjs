import { cpSync, mkdirSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(rootDir, 'dist', 'assets');
const assets = [
  [
    ['src', 'storage', 'builtin-templates'],
    ['assets', 'builtin-templates'],
  ],
  [
    ['src', 'mcp', 'defaults'],
    ['assets', 'mcp', 'defaults'],
  ],
];

rmSync(assetsDir, { recursive: true, force: true });

for (const [sourceSegments, targetSegments] of assets) {
  const sourceDir = join(rootDir, ...sourceSegments);
  const targetDir = join(rootDir, 'dist', ...targetSegments);

  mkdirSync(dirname(targetDir), { recursive: true });
  cpSync(sourceDir, targetDir, { recursive: true });
}
