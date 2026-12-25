/**
 * Task entity, search filters, summaries, task templates and next-task types
 */

import type { Project } from './project.js';

export type TaskStatus = 'todo' | 'in-progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical';

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string;
  summary?: string;
  status: TaskStatus;
  priority: TaskPriority;
  tags: string[]; // Array of tag IDs
  dueDate: string | null; // ISO 8601 date string or null
  assignee: string | null;
  createdAt: string; // ISO 8601 datetime string
  updatedAt: string; // ISO 8601 datetime string
  completedAt: string | null; // ISO 8601 datetime string or null
}

// Filter types for search operations
export interface TaskSearchFilters {
  projectId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  tags?: string[];
  assignee?: string;
  dueBefore?: string; // ISO 8601 date string
  dueAfter?: string; // ISO 8601 date string
  searchText?: string;
  includeCompleted?: boolean; // Whether to include completed (done) tasks, default: false
}

export interface TaskSearchResult {
  task: Task;
  project: Project;
}

export interface TaskDescriptionFile {
  path: string;
  content: string;
}

export interface TaskDescriptionWriteResult {
  path: string;
  summary: string;
}

export interface TaskDescriptionMigrationResult {
  filesCreated: number;
  tasksUpdated: number;
}

// Summary types for compact tool responses (verbose=false)
export interface TaskSummary {
  id: string;
  title: string;
  summary?: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  assignee: string | null;
  tags: string[];
}

export interface TaskDependencyState {
  ready: boolean;
  blockedBy: string[];
}

export interface TaskReadinessEntry {
  task: Task;
  project: Project;
  dependency: TaskDependencyState;
}

export interface TaskDependencyReference {
  graphId: string;
  graphName: string;
  taskId: string;
  title: string;
  description: string | null;
}

export type TaskTemplatePriority = 'low' | 'medium' | 'high' | 'critical';

export interface TaskTemplate {
  name: string;
  title: string;
  description: string;
  priority: TaskTemplatePriority;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTaskTemplateInput {
  name: string;
  description: string;
  title?: string;
  priority?: TaskTemplatePriority;
}

export interface NextTaskBlocker {
  id: string;
  title: string;
  status: TaskStatus;
  graphId: string;
  graphName: string;
  description: string | null;
}

export interface NextTaskEntry {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  summary?: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  assignee: string | null;
  tags: string[];
  ready: boolean;
  blockedBy: NextTaskBlocker[];
}

export interface NextTaskCounts {
  ready: number;
  blocked: number;
  considered: number;
}

export interface NextTaskResult {
  tasks: NextTaskEntry[];
  counts: NextTaskCounts;
  analyzedProjects: number;
}
