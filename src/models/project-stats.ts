/**
 * Aggregated project statistics used by read models
 */

import type { TaskPriority, TaskStatus } from './task.js';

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
