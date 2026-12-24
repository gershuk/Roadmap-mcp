import { z } from 'zod';

import { storage } from '../storage/index.js';
import type { ProjectData, Task } from '../models/index.js';

const PRIORITY_ORDER: Record<Task['priority'], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

interface BlockerInfo {
  id: string;
  title: string;
  status: Task['status'];
  viewId: string;
  viewName: string;
  description: string | null;
}

interface NextTaskEntry {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  summary?: string;
  status: Task['status'];
  priority: Task['priority'];
  dueDate: string | null;
  assignee: string | null;
  tags: string[];
  ready: boolean;
  blockedBy: BlockerInfo[];
}

/**
 * Collect unfinished tasks that block the given task across every dependency view of its project
 */
function collectBlockers(projectData: ProjectData, taskId: string): BlockerInfo[] {
  const taskById = new Map(projectData.tasks.map((task) => [task.id, task]));
  const blockers: BlockerInfo[] = [];
  const seen = new Set<string>();

  for (const view of projectData.dependencyViews ?? []) {
    for (const edge of view.edges) {
      if (edge.toTaskId !== taskId) {
        continue;
      }

      const blocker = taskById.get(edge.fromTaskId);
      if (!blocker || blocker.status === 'done') {
        continue;
      }

      const key = `${view.id}:${edge.fromTaskId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      blockers.push({
        id: blocker.id,
        title: blocker.title,
        status: blocker.status,
        viewId: view.id,
        viewName: view.name,
        description: edge.description ?? null,
      });
    }
  }

  return blockers;
}

function compareCandidates(a: NextTaskEntry, b: NextTaskEntry): number {
  const priorityDiff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
  if (priorityDiff !== 0) {
    return priorityDiff;
  }

  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
    return a.dueDate.localeCompare(b.dueDate);
  }
  if (a.dueDate && !b.dueDate) {
    return -1;
  }
  if (!a.dueDate && b.dueDate) {
    return 1;
  }

  return a.title.localeCompare(b.title);
}

export const getNextTasksTool = {
  name: 'get_next_tasks',
  description: 'Recommend the next tasks to work on, taking dependencies into account. A task is ready when no unfinished task blocks it in the project dependency views; blocked tasks are skipped unless includeBlocked=true. Todo and in-progress tasks are considered and ready tasks are ranked by priority, then due date. Without projectId the active projects are analyzed.',
  inputSchema: z.object({
    projectId: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(20).default(3),
    includeBlocked: z.boolean().optional(),
    assignee: z.string().optional(),
  }),
  async execute(input: {
    projectId?: string;
    limit?: number;
    includeBlocked?: boolean;
    assignee?: string;
  }) {
    try {
      const limit = input.limit ?? 3;
      const projectIds: string[] = [];

      if (input.projectId) {
        projectIds.push(input.projectId);
      } else {
        const projects = await storage.listProjects();
        for (const entry of projects) {
          if (entry.project.status === 'active') {
            projectIds.push(entry.project.id);
          }
        }
      }

      const ready: NextTaskEntry[] = [];
      const blocked: NextTaskEntry[] = [];
      let considered = 0;

      for (const projectId of projectIds) {
        const projectData = await storage.readProject(projectId);
        if (!projectData) {
          continue;
        }

        for (const task of projectData.tasks) {
          if (task.status === 'done' || task.status === 'review') {
            continue;
          }
          if (input.assignee && task.assignee !== input.assignee) {
            continue;
          }

          considered += 1;
          const blockers = collectBlockers(projectData, task.id);
          const entry: NextTaskEntry = {
            id: task.id,
            projectId,
            projectName: projectData.project.name,
            title: task.title,
            summary: task.summary,
            status: task.status,
            priority: task.priority,
            dueDate: task.dueDate,
            assignee: task.assignee,
            tags: task.tags,
            ready: blockers.length === 0,
            blockedBy: blockers,
          };

          if (entry.ready) {
            ready.push(entry);
          } else {
            blocked.push(entry);
          }
        }
      }

      ready.sort(compareCandidates);
      blocked.sort(compareCandidates);

      const tasks = input.includeBlocked
        ? [...ready, ...blocked].slice(0, limit)
        : ready.slice(0, limit);

      return {
        success: true,
        data: {
          tasks,
          counts: {
            ready: ready.length,
            blocked: blocked.length,
            considered,
          },
          analyzedProjects: projectIds.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to compute next tasks',
      };
    }
  },
};
