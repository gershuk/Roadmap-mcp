import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { RoadmapApp } from '../../src/app.js';
import { storage } from '../../src/storage/index.js';

describe('RoadmapApp', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    const tempDir = mkdtempSync(join(tmpdir(), 'roadmap-mcp-app-test-'));
    tempDirs.push(tempDir);
    Object.defineProperty(storage, 'storageDir', { value: join(tempDir, 'projects'), writable: true, configurable: true });
  });

  it('serves the REST API, the MCP endpoint and the web UI on one port', async () => {
    const app = new RoadmapApp({ port: 0, host: '127.0.0.1' });
    const port = await app.start();

    expect(port).toBeGreaterThan(0);
    expect(app.runningPort).toBe(port);

    const meta = await fetch(`http://127.0.0.1:${port}/api/meta`);
    expect(meta.status).toBe(200);
    const metaBody = (await meta.json()) as { version: string; repositoryUrl: string };
    expect(metaBody.repositoryUrl).toContain('github.com/gershuk/Roadmap-mcp');

    const projects = await fetch(`http://127.0.0.1:${port}/api/projects`);
    expect(projects.status).toBe(200);
    expect(await projects.json()).toEqual([]);

    const client = new Client({ name: 'app-test-client', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`));
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(46);
    expect(tools.tools.map((tool) => tool.name)).not.toContain('open_web_interface');

    const listed = await client.callTool({ name: 'list_projects', arguments: {} });
    const listedText = (listed.content as Array<{ text: string }>)[0].text;
    expect(JSON.parse(listedText).success).toBe(true);

    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((prompt) => prompt.name)).not.toContain('open-web-ui');

    const resources = await client.listResources();
    expect(resources.resources.map((resource) => resource.uri)).toContain('roadmap://projects');

    await client.close();
    await app.stop();
    expect(app.runningPort).toBeNull();
  });

  it('stops accepting connections after stop', async () => {
    const app = new RoadmapApp({ port: 0, host: '127.0.0.1' });
    const port = await app.start();

    await app.stop();

    await expect(fetch(`http://127.0.0.1:${port}/api/meta`)).rejects.toThrow();
  });
});
