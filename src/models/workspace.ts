/**
 * Workspace marker resolution types
 */

import type { Project } from './project.js';

export interface ProjectMarker {
  projectId: string;
  projectName?: string;
}

export interface WorkspaceResolution {
  projectId: string;
  markerPath: string;
  project: Pick<Project, 'id' | 'name' | 'description' | 'projectType' | 'status' | 'startDate' | 'targetDate'>;
  taskCount: number;
  graphCount: number;
}

export interface WorkspaceLinkResult {
  projectId: string;
  projectName: string;
  markerPath: string;
  replaced: boolean;
}
