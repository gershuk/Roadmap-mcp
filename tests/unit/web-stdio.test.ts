import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer as createNetServer } from 'net';

vi.mock('open', () => ({
  default: vi.fn().mockResolvedValue(undefined),
}));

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

describe('MCP stdio stdout purity', () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(
      (_chunk: unknown, _encodingOrCb?: unknown, _cb?: unknown): boolean => {
        throw new Error(
          `process.stdout.write called during MCP tool execution — stdout must carry only JSON-RPC frames. Got: ${String(_chunk).slice(0, 200)}`,
        );
      },
    );
  });

  afterEach(async () => {
    stdoutSpy.mockRestore();
    await closeWebInterfaceTool.execute();
    vi.clearAllMocks();
  });

  it('open_web_interface does not write to stdout', async () => {
    const result = await openWebInterfaceTool.execute({ port: 0 });
    expect(result.url).toMatch(/^http:\/\/localhost:\d+$/);
    expect(portFromUrl(result.url)).toBeGreaterThan(0);
    expect(stdoutSpy).not.toHaveBeenCalled();
  });

  it('close_web_interface does not write to stdout', async () => {
    await openWebInterfaceTool.execute({ port: 0 });

    stdoutSpy.mockClear();

    const result = await closeWebInterfaceTool.execute();
    expect(result).toEqual({ message: 'Web interface stopped' });
    expect(stdoutSpy).not.toHaveBeenCalled();
  });

  it('open_web_interface on already-running port does not write to stdout', async () => {
    const first = await openWebInterfaceTool.execute({ port: 0 });
    const port = portFromUrl(first.url);

    stdoutSpy.mockClear();

    const second = await openWebInterfaceTool.execute({ port });
    expect(second.message).toBe('Web interface is already running');
    expect(stdoutSpy).not.toHaveBeenCalled();
  });

  it('open_web_interface failure does not write to stdout', async () => {
    const holder = await holdOccupiedPort();

    try {
      await expect(openWebInterfaceTool.execute({ port: holder.port })).rejects.toThrow(
        `Failed to start web interface: Port ${holder.port} is already in use`,
      );
      expect(stdoutSpy).not.toHaveBeenCalled();
    } finally {
      await holder.release();
    }
  });
});
