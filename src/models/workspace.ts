/**
 * Workspace marker resolution types
 */

export interface ProjectMarker {
  projectId: string;
  projectName?: string;
}

export interface WorkspaceResolution {
  projectId: string;
  markerPath: string;
  project: {
    id: string;
    name: string;
    description: string;
    projectType: string;
    status: string;
    startDate: string;
    targetDate: string;
  };
  taskCount: number;
  graphCount: number;
}

export interface WorkspaceLinkResult {
  projectId: string;
  projectName: string;
  markerPath: string;
  replaced: boolean;
}
