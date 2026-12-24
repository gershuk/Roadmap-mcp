import * as fs from 'fs/promises';
import * as path from 'path';

import { z } from 'zod';

import { storage } from '../storage/index.js';

export const PROJECT_MARKER_FILE = '.roadmap-skill.json';

interface ProjectMarker {
  projectId: string;
  projectName?: string;
}

function parseMarker(content: string, markerPath: string): ProjectMarker {
  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error(
      `Invalid ${PROJECT_MARKER_FILE} marker at "${markerPath}": ${error instanceof Error ? error.message : 'unreadable JSON'}`
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid ${PROJECT_MARKER_FILE} marker at "${markerPath}": expected an object with a projectId`);
  }

  const marker = parsed as { projectId?: unknown; projectName?: unknown };

  if (typeof marker.projectId !== 'string' || marker.projectId.trim().length === 0) {
    throw new Error(`Invalid ${PROJECT_MARKER_FILE} marker at "${markerPath}": projectId is required`);
  }

  return {
    projectId: marker.projectId.trim(),
    projectName: typeof marker.projectName === 'string' ? marker.projectName : undefined,
  };
}

/**
 * Walk up from a folder (or file) to the filesystem root and return the nearest project marker.
 * Nested folders with their own marker therefore win over a marker in a parent folder.
 */
export async function findNearestProjectMarker(
  startPath: string
): Promise<{ markerPath: string; projectId: string; projectName?: string } | null> {
  let current = path.resolve(startPath);

  try {
    const stat = await fs.stat(current);
    if (stat.isFile()) {
      current = path.dirname(current);
    }
  } catch {
    // The path may not exist yet; walking up from it still makes sense
  }

  while (true) {
    const markerPath = path.join(current, PROJECT_MARKER_FILE);
    let content: string | null = null;

    try {
      content = await fs.readFile(markerPath, 'utf8');
    } catch {
      content = null;
    }

    if (content !== null) {
      const marker = parseMarker(content, markerPath);
      return { markerPath, projectId: marker.projectId, projectName: marker.projectName };
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export const resolveProjectTool = {
  name: 'resolve_project',
  description: `Resolve the roadmap project for a folder. Walks up from the given path (default: the MCP server working directory) through its parent folders and reads the nearest "${PROJECT_MARKER_FILE}" marker, so a marker in a nested subfolder wins over a marker in a parent folder. Returns the project id, marker path and a project summary.`,
  inputSchema: z.object({
    path: z.string().min(1).optional(),
  }),
  async execute(input: { path?: string }) {
    const startPath = input.path?.trim() || process.cwd();

    try {
      const marker = await findNearestProjectMarker(startPath);

      if (!marker) {
        return {
          success: false,
          error: `No ${PROJECT_MARKER_FILE} marker found from "${startPath}" up to the filesystem root`,
          code: 'NOT_FOUND',
        };
      }

      const projectData = await storage.readProject(marker.projectId);

      if (!projectData) {
        return {
          success: false,
          error: `Project '${marker.projectId}' referenced by "${marker.markerPath}" was not found`,
          code: 'NOT_FOUND',
        };
      }

      return {
        success: true,
        data: {
          projectId: marker.projectId,
          markerPath: marker.markerPath,
          project: {
            id: projectData.project.id,
            name: projectData.project.name,
            description: projectData.project.description,
            projectType: projectData.project.projectType,
            status: projectData.project.status,
            startDate: projectData.project.startDate,
            targetDate: projectData.project.targetDate,
          },
          taskCount: projectData.tasks.length,
          dependencyViewCount: Array.isArray(projectData.dependencyViews) ? projectData.dependencyViews.length : 0,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to resolve project marker',
        code: 'VALIDATION_ERROR',
      };
    }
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
    const requestedPath = input.path?.trim() || process.cwd();

    try {
      const projectData = await storage.readProject(input.projectId);

      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${input.projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      let directory = path.resolve(requestedPath);
      const stat = await fs.stat(directory).catch(() => null);
      if (stat && stat.isFile()) {
        directory = path.dirname(directory);
      }

      await fs.mkdir(directory, { recursive: true });
      const markerPath = path.join(directory, PROJECT_MARKER_FILE);
      const existing = await fs.readFile(markerPath, 'utf8').catch(() => null);

      const payload = {
        projectId: input.projectId,
        projectName: projectData.project.name,
      };
      await fs.writeFile(markerPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

      return {
        success: true,
        data: {
          projectId: input.projectId,
          projectName: projectData.project.name,
          markerPath,
          replaced: existing !== null,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to write workspace marker',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
