import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer as createNetServer } from 'net';

vi.mock('open', () => ({
  default: vi.fn().mockResolvedValue(undefined),
}));

import open from 'open';
import { closeWebInterfaceTool, openWebInterfaceTool } from '../../src/tools/web-tools.js';

function portFromUrl(url: string): number {
  return Number(new URL(url).port);
}

async function holdOccupiedPort(): Promise<{ port: number; release: () => Promise<void> }> {
  const server = createNetServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  return {
    port,
    release: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

describe('web tools', () => {
  afterEach(async () => {
    await closeWebInterfaceTool.execute();
    vi.clearAllMocks();
  });

  it('should open browser again when server is already running on same port', async () => {
    const first = await openWebInterfaceTool.execute({ port: 0 });
    const port = portFromUrl(first.url);

    const second = await openWebInterfaceTool.execute({ port });

    expect(first.url).toBe(`http://localhost:${port}`);
    expect(second.url).toBe(`http://localhost:${port}`);
    expect(second.message).toBe('Web interface is already running');
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('should fail when requesting a different port while server is running', async () => {
    const first = await openWebInterfaceTool.execute({ port: 0 });
    const runningPort = portFromUrl(first.url);

    await expect(openWebInterfaceTool.execute({ port: 0 })).rejects.toThrow(
      `Web interface is already running on port ${runningPort}`,
    );
  });

  it('should close running server and allow opening again', async () => {
    await openWebInterfaceTool.execute({ port: 0 });
    const closeResult = await closeWebInterfaceTool.execute();
    const reopen = await openWebInterfaceTool.execute({ port: 0 });

    expect(closeResult).toEqual({ message: 'Web interface stopped' });
    expect(reopen.url).toMatch(/^http:\/\/localhost:\d+$/);
  });

  it('should fail with clear message when requested port is occupied', async () => {
    const holder = await holdOccupiedPort();

    try {
      await expect(openWebInterfaceTool.execute({ port: holder.port })).rejects.toThrow(
        `Failed to start web interface: Port ${holder.port} is already in use`,
      );
    } finally {
      await holder.release();
    }
  });
});
