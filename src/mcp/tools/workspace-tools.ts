import { z } from 'zod';

import { WorkspaceService } from '../../services/index.js';
import { PROJECT_MARKER_FILE } from '../../services/workspace-service.js';

export { PROJECT_MARKER_FILE };
export { findNearestProjectMarker } from '../../services/workspace-service.js';

export const resolveProjectTool = {
  name: 'resolve_project',
  description: `Resolve the roadmap project for a folder. Walks up from the given path (default: the MCP server working directory) through its parent folders and reads the nearest "${PROJECT_MARKER_FILE}" marker, so a marker in a nested subfolder wins over a marker in a parent folder. Returns the project id, marker path and a project summary.`,
  inputSchema: z.object({
    path: z.string().min(1).optional(),
  }),
  async execute(input: { path?: string }) {
    return WorkspaceService.resolveProject(input.path);
  },
};

export const linkWorkspaceTool = {
  name: 'link_workspace',
  description: `Write a "${PROJECT_MARKER_FILE}" marker with the project id into a folder (default: the MCP server working directory) so resolve_project can find the project from that folder and its subfolders. Overwrites an existing marker in the same folder; markers in subfolders take precedence over parent folders.`,
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    path: z.string().min(1).optional(),
  }),
  async execute(input: { projectId: string; path?: string }) {
    return WorkspaceService.linkWorkspace(input.projectId, input.path);
  },
};
