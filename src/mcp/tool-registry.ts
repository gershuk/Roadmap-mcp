import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { zodToJsonSchema } from 'zod-to-json-schema';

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
  createGraphTool,
  listGraphsTool,
  getGraphTool,
  updateGraphTool,
  deleteGraphTool,
  addTaskTool,
  updateGraphNodeTool,
  batchUpdateGraphNodesTool,
  removeTaskTool,
  addGraphEdgeTool,
  updateGraphEdgeTool,
  removeEdgeTool,
  layoutGraphTool,
  analyzeGraphTool,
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

/**
 * A tool as exposed through MCP: name, description, input schema (Zod or plain JSON schema) and execute
 */
export interface McpTool {
  name: string;
  description: string;
  inputSchema?: unknown;
  parameters?: unknown;
  execute: (args: never) => unknown;
}

/**
 * Every public tool of the server, in listing order
 */
export const allTools: readonly McpTool[] = [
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
  createGraphTool,
  listGraphsTool,
  getGraphTool,
  updateGraphTool,
  deleteGraphTool,
  addTaskTool,
  updateGraphNodeTool,
  batchUpdateGraphNodesTool,
  removeTaskTool,
  addGraphEdgeTool,
  updateGraphEdgeTool,
  removeEdgeTool,
  layoutGraphTool,
  analyzeGraphTool,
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

/**
 * Convert a tool input schema into the JSON schema shown to MCP clients
 */
export function toToolDescriptor(tool: McpTool): Tool {
  const rawSchema = (tool.parameters ?? tool.inputSchema) as { type?: string } | undefined;
  let inputSchema: Tool['inputSchema'];

  if (!rawSchema) {
    inputSchema = { type: 'object' };
  } else if (rawSchema.type === 'object') {
    inputSchema = rawSchema as Tool['inputSchema'];
  } else {
    inputSchema = (zodToJsonSchema(rawSchema as never, {
      name: tool.name,
      $refStrategy: 'none',
    }).definitions?.[tool.name] as Tool['inputSchema'] | undefined) ?? { type: 'object' };
  }

  return {
    name: tool.name,
    description: tool.description,
    inputSchema,
  };
}

/**
 * Execute a tool with the arguments received from the MCP client
 */
export async function executeTool(tool: McpTool, args: unknown): Promise<unknown> {
  return await tool.execute(args as never);
}
