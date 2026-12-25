/**
 * Task entity, search filters and summary types
 */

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
