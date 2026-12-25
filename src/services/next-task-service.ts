import type { NextTaskEntry, NextTaskResult, Task } from '../models/index.js';
import { storage } from '../storage/index.js';
import { collectTaskBlockers } from './task-dependency-service.js';
import type { ServiceResult } from './types.js';

const PRIORITY_ORDER: Record<Task['priority'], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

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

export interface NextTasksInput {
  projectId?: string;
  limit?: number;
  includeBlocked?: boolean;
  assignee?: string;
}

/**
 * Next Task Service - dependency-aware recommendation of the next work items
 */
export const NextTaskService = {
  async getNextTasks(input: NextTasksInput): Promise<ServiceResult<NextTaskResult>> {
    try {
      const limit = input.limit ?? 3;
      const projectIds: string[] = [];

      if (input.projectId) {
        projectIds.push(input.projectId);
      } else {
        const projects = await storage.readAllProjects();
        const activeProjects = projects
          .filter((projectData) => projectData.project.status === 'active')
          .sort((a, b) => new Date(b.project.updatedAt).getTime() - new Date(a.project.updatedAt).getTime());

        for (const projectData of activeProjects) {
          projectIds.push(projectData.project.id);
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
          const blockers = collectTaskBlockers(projectData, task.id);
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

      const tasks = input.includeBlocked ? [...ready, ...blocked].slice(0, limit) : ready.slice(0, limit);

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
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
