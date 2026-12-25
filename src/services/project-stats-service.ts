import type { ProjectData, ProjectDetailsStats, ProjectProgressStats, Task, TaskStatusCounts } from '../models/index.js';

function calculateDaysRemaining(targetDate: string): number | null {
  const target = new Date(targetDate);
  const now = new Date();
  const diffTime = target.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : null;
}

export function groupTasksByStatus(tasks: Task[]): Record<keyof TaskStatusCounts, Task[]> {
  return {
    todo: tasks.filter((task) => task.status === 'todo'),
    inProgress: tasks.filter((task) => task.status === 'in-progress'),
    review: tasks.filter((task) => task.status === 'review'),
    done: tasks.filter((task) => task.status === 'done'),
  };
}

export function countTasksByStatus(tasks: Task[]): TaskStatusCounts {
  const groups = groupTasksByStatus(tasks);
  return {
    todo: groups.todo.length,
    inProgress: groups.inProgress.length,
    review: groups.review.length,
    done: groups.done.length,
  };
}

export function getProjectDetailsStats(projectData: ProjectData): ProjectDetailsStats {
  const graphs = Array.isArray(projectData.graphs) ? projectData.graphs : [];
  const statusCounts = countTasksByStatus(projectData.tasks);

  return {
    taskCount: projectData.tasks.length,
    tagCount: projectData.tags.length,
    graphCount: graphs.length,
    completedTasks: statusCounts.done,
    inProgressTasks: statusCounts.inProgress,
  };
}

export function getProjectProgressStats(projectData: ProjectData): ProjectProgressStats {
  const tasks = projectData.tasks;
  const statusCounts = countTasksByStatus(tasks);
  const totalTasks = tasks.length;
  const completionPercentage = totalTasks > 0 ? Math.round((statusCounts.done / totalTasks) * 100) : 0;
  const now = new Date().toISOString();
  const overdueTasks = tasks.filter((task) => task.dueDate && task.dueDate < now && task.status !== 'done');

  return {
    total: totalTasks,
    statusCounts,
    completionPercentage,
    overdueTasks: overdueTasks.map((task) => ({
      id: task.id,
      title: task.title,
      dueDate: task.dueDate,
      status: task.status,
    })),
    priorityBreakdown: {
      critical: tasks.filter((task) => task.priority === 'critical').length,
      high: tasks.filter((task) => task.priority === 'high').length,
      medium: tasks.filter((task) => task.priority === 'medium').length,
      low: tasks.filter((task) => task.priority === 'low').length,
    },
    daysRemaining: calculateDaysRemaining(projectData.project.targetDate),
    updatedAt: projectData.project.updatedAt,
  };
}
