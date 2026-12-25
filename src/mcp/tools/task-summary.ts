import type { Task, TaskSummary } from '../../models/index.js';

interface TaskSummaryOptions {
  includeSummary?: boolean;
}

export function toTaskSummary(task: Task, options: TaskSummaryOptions = {}): TaskSummary {
  const { includeSummary = true } = options;

  return {
    id: task.id,
    title: task.title,
    ...(includeSummary ? { summary: task.summary } : {}),
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    assignee: task.assignee,
    tags: [...task.tags],
  };
}
