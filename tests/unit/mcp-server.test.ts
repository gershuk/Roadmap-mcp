import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { McpServer } from '../../src/mcp/mcp-server.js';
import { storage } from '../../src/storage/index.js';

async function connectClient(server: McpServer): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

describe('McpServer', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    const tempDir = mkdtempSync(join(tmpdir(), 'roadmap-mcp-server-test-'));
    tempDirs.push(tempDir);
    Object.defineProperty(storage, 'storageDir', { value: join(tempDir, 'projects'), writable: true, configurable: true });
  });

  it('exposes the tools, resources and prompts over the MCP protocol', async () => {
    const server = new McpServer();
    const client = await connectClient(server);

    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(46);
    expect(tools.tools.map((tool) => tool.name)).toContain('create_graph');
    expect(tools.tools.find((tool) => tool.name === 'create_project')?.inputSchema.type).toBe('object');

    const created = await client.callTool({
      name: 'create_project',
      arguments: {
        name: 'Server test',
        description: 'Created through the MCP protocol',
        projectType: 'roadmap',
        startDate: '2026-01-01',
        targetDate: '2026-12-31',
      },
    });
    const createdText = (created.content as Array<{ type: string; text: string }>)[0].text;
    expect(JSON.parse(createdText).success).toBe(true);

    const resources = await client.listResources();
    expect(resources.resources.map((resource) => resource.uri)).toContain('roadmap://projects');

    const templates = await client.listResourceTemplates();
    expect(templates.resourceTemplates.map((template) => template.uriTemplate)).toContain('roadmap://project/{projectId}');

    const read = await client.readResource({ uri: 'roadmap://projects' });
    const readText = (read.contents[0] as { text: string }).text;
    expect(JSON.parse(readText).projects.map((project: { name: string }) => project.name)).toContain('Server test');

    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((prompt) => prompt.name)).toContain('quick-capture');

    const prompt = await client.getPrompt({ name: 'quick-capture', arguments: { idea: 'Switch auth to JWT' } });
    const promptContent = prompt.messages[0].content as { type: string; text: string };
    expect(promptContent.text).toContain('Switch auth to JWT');

    await server.stop();
  });

  it('rejects unknown tools and wraps tool errors', async () => {
    const server = new McpServer({
      tools: [
        {
          name: 'boom',
          description: 'Always throws',
          execute: () => {
            throw new Error('boom failed');
          },
        },
      ],
    });
    const client = await connectClient(server);

    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['boom']);

    const failed = await client.callTool({ name: 'boom', arguments: {} });
    expect(failed.isError).toBe(true);
    expect((failed.content as Array<{ text: string }>)[0].text).toBe('Tool execution failed: boom failed');

    await expect(client.callTool({ name: 'missing_tool', arguments: {} })).rejects.toThrow(/Unknown tool/);

    await server.stop();
  });

  it('reuses the created server instance', () => {
    const server = new McpServer();

    expect(server.create()).toBe(server.create());
  });
});
