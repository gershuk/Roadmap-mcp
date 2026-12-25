/**
 * Aggregated project statistics used by read models
 */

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
  completed: number;
  inProgress: number;
  review: number;
  todo: number;
  completionPercentage: number;
  overdueTasks: Array<{ id: string; title: string; dueDate: string | null; status: string }>;
  priorityBreakdown: { critical: number; high: number; medium: number; low: number };
  daysRemaining: number | null;
  updatedAt: string;
}
