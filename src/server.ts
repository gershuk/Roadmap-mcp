import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  type CallToolRequest,
  type ListToolsRequest,
  type ListResourcesRequest,
  type ListResourceTemplatesRequest,
  type ReadResourceRequest,
  type ListPromptsRequest,
  type GetPromptRequest,
} from '@modelcontextprotocol/sdk/types.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { createRequire } from 'module';

import { storage } from './storage/index.js';

import {
  createProjectTool,
  listProjectsTool,
  getProjectTool,
  updateProjectTool,
  deleteProjectTool,
  createTaskTool,
  listTasksTool,
  getTaskTool,
  getNextTasksTool,
  resolveProjectTool,
  linkWorkspaceTool,
  updateTaskTool,
  deleteTaskTool,
  batchUpdateTasksTool,
  createTagTool,
  listTagsTool,
  updateTagTool,
  deleteTagTool,
  getTasksByTagTool,
  createDependencyViewTool,
  listDependencyViewsTool,
  getDependencyViewTool,
  updateDependencyViewTool,
  deleteDependencyViewTool,
  addTaskTool,
  updateDependencyViewNodeTool,
  batchUpdateDependencyViewNodesTool,
  removeTaskTool,
  addDependencyViewEdgeTool,
  updateDependencyViewEdgeTool,
  removeEdgeTool,
  layoutDependencyViewTool,
  analyzeDependencyViewTool,
  openWebInterfaceTool,
  closeWebInterfaceTool,
  exportBackupTool,
  importBackupTool,
  listTemplatesTool,
  getTemplateTool,
  applyTemplateTool,
  saveProjectAsTemplateTool,
  deleteTemplateTool,
  listTaskTemplatesTool,
  getTaskTemplateTool,
  createTaskTemplateTool,
  saveTaskAsTemplateTool,
  deleteTaskTemplateTool,
  createTaskFromTemplateTool,
} from './tools/index.js';
import { getAllResources, getAllResourceTemplates, handleResourceRequest } from './resources/index.js';
import { getAllPrompts, getPromptByName } from './prompts/index.js';

const allTools = [
  createProjectTool,
  listProjectsTool,
  getProjectTool,
  updateProjectTool,
  deleteProjectTool,
  createTaskTool,
  listTasksTool,
  getTaskTool,
  getNextTasksTool,
  resolveProjectTool,
  linkWorkspaceTool,
  updateTaskTool,
  deleteTaskTool,
  batchUpdateTasksTool,
  createTagTool,
  listTagsTool,
  updateTagTool,
  deleteTagTool,
  getTasksByTagTool,
  createDependencyViewTool,
  listDependencyViewsTool,
  getDependencyViewTool,
  updateDependencyViewTool,
  deleteDependencyViewTool,
  addTaskTool,
  updateDependencyViewNodeTool,
  batchUpdateDependencyViewNodesTool,
  removeTaskTool,
  addDependencyViewEdgeTool,
  updateDependencyViewEdgeTool,
  removeEdgeTool,
  layoutDependencyViewTool,
  analyzeDependencyViewTool,
  openWebInterfaceTool,
  closeWebInterfaceTool,
  exportBackupTool,
  importBackupTool,
  listTemplatesTool,
  getTemplateTool,
  applyTemplateTool,
  saveProjectAsTemplateTool,
  deleteTemplateTool,
  listTaskTemplatesTool,
  getTaskTemplateTool,
  createTaskTemplateTool,
  saveTaskAsTemplateTool,
  deleteTaskTemplateTool,
  createTaskFromTemplateTool,
];

const toolMap = new Map(allTools.map((tool) => [tool.name, tool]));

function resolveServerVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const packageJson = require('../package.json') as { version?: string };
    return packageJson.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function createServer(): Server {
  const server = new Server(
    {
      name: 'roadmap-mcp',
      version: resolveServerVersion(),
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
    return {
      tools: allTools.map((tool) => {
        const rawSchema = (tool as any).parameters || (tool as any).inputSchema;
        let inputSchema: Record<string, unknown>;

        if (!rawSchema) {
          inputSchema = { type: 'object' };
        } else if (rawSchema.type === 'object') {
          inputSchema = rawSchema;
        } else {
          inputSchema = zodToJsonSchema(rawSchema, {
            name: tool.name,
            $refStrategy: 'none',
          }).definitions?.[tool.name] || { type: 'object' };
        }

        return {
          name: tool.name,
          description: tool.description,
          inputSchema,
        };
      }),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request: CallToolRequest) => {
    const { name, arguments: args } = request.params;
    const tool = toolMap.get(name);

    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }

    try {
      const result = await tool.execute(args as never);
      return {
        content: [
          {
            type: 'text',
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

    return {
      contents: [resourceContent],
    };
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

  return server;
}

export async function startServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();

  console.error('Roadmap-mcp Server starting...');

  try {
    await storage.migrateTaskDescriptions();
    await server.connect(transport);
    console.error('Roadmap-mcp Server connected and ready');
  } catch (error) {
    console.error('Failed to start server:', error);
    throw error;
  }
}
