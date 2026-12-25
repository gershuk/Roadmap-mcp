/**
 * Project entity, project data document, template and statistics types
 */

import type { Graph } from './graph.js';
import type { Tag } from './tag.js';
import type { Task, TaskPriority, TaskStatus } from './task.js';

export type ProjectType = 'roadmap' | 'skill-tree' | 'kanban';
export type ProjectStatus = 'active' | 'completed' | 'archived';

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
  tags?: Array<Pick<Tag, 'id' | 'name' | 'color'>>;
}

export interface ProjectData {
  version: number;
  project: Project;
  tasks: Task[];
  tags: Tag[];
  graphs: Graph[];
}

export interface ProjectTemplateTask {
  title: string;
  description: string;
  priority?: TaskPriority;
  tags?: string[];
  estimatedHours?: number;
}

export interface ProjectTemplateMetadata {
  name: string;
  description: string;
  projectType: ProjectType;
  tasks: ProjectTemplateTask[];
  tags: Array<Pick<Tag, 'name' | 'color'>>;
}

export interface ProjectTemplatePreview extends ProjectTemplateMetadata {
  source: 'builtin' | 'user';
}

export interface LoadedProjectTemplate {
  name: string;
  source: 'builtin' | 'user';
  template: ProjectTemplateMetadata;
}

export interface SavedProjectTemplate {
  name: string;
  file: string;
}

export interface TaskStatusCounts {
  todo: number;
  inProgress: number;
  review: number;
  done: number;
}

export interface ProjectDetailsStats {
  taskCount: number;
  tagCount: number;
  graphCount: number;
  completedTasks: number;
  inProgressTasks: number;
}

export interface ProjectProgressStats {
  total: number;
  statusCounts: TaskStatusCounts;
  completionPercentage: number;
  overdueTasks: Array<{ id: string; title: string; dueDate: string | null; status: TaskStatus }>;
  priorityBreakdown: Record<TaskPriority, number>;
  daysRemaining: number | null;
  updatedAt: string;
}
