/**
 * Project entity and project input types
 */

type ProjectType = 'roadmap' | 'skill-tree' | 'kanban';
type ProjectStatus = 'active' | 'completed' | 'archived';

export interface Project {
  id: string;
  name: string;
  description: string;
  projectType: ProjectType;
  status: ProjectStatus;
  startDate: string; // ISO 8601 date string
  targetDate: string; // ISO 8601 date string
  createdAt: string; // ISO 8601 datetime string
  updatedAt: string; // ISO 8601 datetime string
}

export interface CreateProjectInput {
  name: string;
  description: string;
  projectType: ProjectType;
  startDate: string;
  targetDate: string;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  projectType?: ProjectType;
  status?: ProjectStatus;
  startDate?: string;
  targetDate?: string;
}

export interface ProjectListEntry {
  project: Project;
  taskCount: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  projectType: ProjectType;
  status: ProjectStatus;
  targetDate: string;
  taskCount: number;
  graphCount?: number;
  tags?: Array<{ id: string; name: string; color: string }>;
}
