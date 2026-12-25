import { createRequire } from 'module';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type CallToolRequest,
  type GetPromptRequest,
  type ListPromptsRequest,
  type ListResourcesRequest,
  type ListResourceTemplatesRequest,
  type ListToolsRequest,
  type ReadResourceRequest,
} from '@modelcontextprotocol/sdk/types.js';

import { storage } from '../storage/index.js';

import { getAllPrompts, getPromptByName } from './prompts/index.js';
import { getAllResources, getAllResourceTemplates, handleResourceRequest } from './resources/index.js';
import { allTools, executeTool, toToolDescriptor, type McpTool } from './tools/tool-registry.js';

/**
 * Options of the MCP server abstraction; every dependency can be overridden for tests
 */
export interface McpServerOptions {
  name?: string;
  version?: string;
  tools?: readonly McpTool[];
  onStartup?: () => Promise<void>;
}

function resolveServerVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const packageJson = require('../../package.json') as { version?: string };
    return packageJson.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * MCP server: owns the protocol surface (tools, resources, prompts) and the server lifecycle
 */
export class McpServer {
  private readonly name: string;
  private readonly version: string;
  private readonly tools: readonly McpTool[];
  private readonly toolsByName: Map<string, McpTool>;
  private readonly onStartup: () => Promise<void>;
  private server: Server | null = null;

  constructor(options: McpServerOptions = {}) {
    this.name = options.name ?? 'roadmap-mcp';
    this.version = options.version ?? resolveServerVersion();
    this.tools = options.tools ?? allTools;
    this.toolsByName = new Map(this.tools.map((tool) => [tool.name, tool]));
    this.onStartup =
      options.onStartup ??
      (async () => {
        await storage.migrateTaskDescriptions();
      });
  }

  /**
   * Build the SDK server with the MCP handlers registered
   */
  create(): Server {
    if (this.server) {
      return this.server;
    }

    const server = new Server(
      {
        name: this.name,
        version: this.version,
      },
      {
        capabilities: {
          tools: {},
          resources: {},
          prompts: {},
        },
      }
    );

    server.setRequestHandler(ListToolsRequestSchema, async (_request: ListToolsRequest) => {
      return { tools: this.tools.map(toToolDescriptor) };
    });

    server.setRequestHandler(CallToolRequestSchema, async (request: CallToolRequest) => {
      const { name, arguments: args } = request.params;
      const tool = this.toolsByName.get(name);

      if (!tool) {
        throw new Error(`Unknown tool: ${name}`);
      }

      try {
        const result = await executeTool(tool, args);
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: 'text' as const,
              text: `Tool execution failed: ${errorMessage}`,
            },
          ],
          isError: true,
        };
      }
    });

    server.setRequestHandler(ListResourcesRequestSchema, async (_request: ListResourcesRequest) => {
      const resources = await getAllResources();
      return { resources };
    });

    server.setRequestHandler(ListResourceTemplatesRequestSchema, async (_request: ListResourceTemplatesRequest) => {
      const resourceTemplates = getAllResourceTemplates();
      return { resourceTemplates };
    });

    server.setRequestHandler(ReadResourceRequestSchema, async (request: ReadResourceRequest) => {
      const uri = request.params.uri;
      const resourceContent = await handleResourceRequest(uri);

      if (!resourceContent) {
        throw new Error(`Resource not found: ${uri}`);
      }

      return { contents: [resourceContent] };
    });

    server.setRequestHandler(ListPromptsRequestSchema, async (_request: ListPromptsRequest) => {
      const prompts = getAllPrompts();
      return { prompts };
    });

    server.setRequestHandler(GetPromptRequestSchema, async (request: GetPromptRequest) => {
      const { name, arguments: args } = request.params;
      const promptResult = getPromptByName(name, args as Record<string, string> | undefined);

      if (!promptResult) {
        throw new Error(`Prompt not found: ${name}`);
      }

      return promptResult;
    });

    this.server = server;
    return server;
  }

  /**
   * Connect the server to a transport (stdio by default in start())
   */
  async connect(transport: Transport): Promise<void> {
    await this.create().connect(transport);
  }

  /**
   * Create the server, run the startup hook and connect the stdio transport
   */
  async start(): Promise<void> {
    const server = this.create();

    console.error('Roadmap-mcp Server starting...');

    try {
      await this.onStartup();
      await server.connect(new StdioServerTransport());
      console.error('Roadmap-mcp Server connected and ready');
    } catch (error) {
      console.error('Failed to start server:', error);
      throw error;
    }
  }

  /**
   * Close the server and its transport
   */
  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    await this.server.close();
    this.server = null;
  }
}
