import { spawn } from 'child_process';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = process.env.E2E_PORT ?? '7870';
const homeDir = mkdtempSync(join(tmpdir(), 'roadmap-mcp-e2e-'));

const child = spawn(process.execPath, [join(rootDir, 'dist', 'app.js')], {
  cwd: rootDir,
  env: {
    ...process.env,
    HOME: homeDir,
    HOST: '127.0.0.1',
    PORT: port,
  },
  stdio: 'inherit',
});

function shutdown(signal) {
  child.kill(signal);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

child.on('exit', (code, signal) => {
  rmSync(homeDir, { recursive: true, force: true });
  process.exit(code ?? (signal ? 1 : 0));
});
