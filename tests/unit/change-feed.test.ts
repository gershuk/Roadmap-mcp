import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Request, Response } from 'express';
import { ProjectChangeFeed } from '../../src/web/change-feed.js';
import { ProjectStorage } from '../../src/storage/index.js';

function createFakeClient() {
  const chunks: string[] = [];
  const req = new EventEmitter();
  const res = {
    status: () => res,
    setHeader: () => res,
    flushHeaders: () => undefined,
    write: (chunk: string) => {
      chunks.push(chunk);
      return true;
    },
    end: () => undefined,
    writableEnded: false,
    destroyed: false,
  };

  return { req, res, chunks };
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  throw new Error('Timed out waiting for condition');
}

describe('ProjectChangeFeed', () => {
  let tempDir: string;
  let feed: ProjectChangeFeed;
  let client: ReturnType<typeof createFakeClient>;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-feed-test-'));
    const feedStorage = new ProjectStorage({ storageDir: tempDir });
    feed = new ProjectChangeFeed((listener) => feedStorage.subscribeToProjectChanges(listener));
    client = createFakeClient();
    feed.registerClient(client.req as unknown as Request, client.res as unknown as Response);
  });

  afterEach(async () => {
    client.req.emit('close');
    feed.stop();
    await rm(tempDir, { recursive: true, force: true });
  });

  const payload = () => client.chunks.join('');
  const changeEvents = () => payload().split('event: project-changed').length - 1;

  it('sends a hello event when a client connects', () => {
    expect(payload()).toContain('event: hello');
    expect(payload()).toContain('retry:');
  });

  it('emits project-changed when a project file appears', async () => {
    feed.start();
    await writeFile(join(tempDir, 'proj_a.json'), JSON.stringify({ version: 1 }), 'utf-8');

    await waitFor(() => changeEvents() === 1);

    expect(payload()).toContain('"projectId":"proj_a"');
  });

  it('does not emit for files that already existed on start', async () => {
    await writeFile(join(tempDir, 'proj_existing.json'), JSON.stringify({ version: 1 }), 'utf-8');
    feed.start();
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(changeEvents()).toBe(0);
  });

  it('ignores storage temp files', async () => {
    feed.start();
    await writeFile(join(tempDir, '.proj_a.json.123-456-abc.tmp'), '{}', 'utf-8');
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(changeEvents()).toBe(0);

    await writeFile(join(tempDir, 'proj_a.json'), JSON.stringify({ version: 1 }), 'utf-8');
    await waitFor(() => changeEvents() === 1);
  });

  it('coalesces rapid writes into a single event', async () => {
    feed.start();

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await writeFile(join(tempDir, 'proj_burst.json'), JSON.stringify({ attempt }), 'utf-8');
      await new Promise((resolve) => setTimeout(resolve, 40));
    }

    await waitFor(() => changeEvents() >= 1);
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(changeEvents()).toBe(1);
  });
});
