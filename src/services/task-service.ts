/**
 * Task Service - Unified business logic for task operations
 * Extracted from task-tools.ts to enable reuse across different interfaces
 */

import type {
  ProjectData,
  Task,
  TaskDependencyState,
  TaskDescriptionFile,
  TaskDescriptionMigrationResult,
  TaskReadinessEntry,
  TaskSearchFilters,
  TaskSearchResult,
  TaskStatus,
} from '../models/index.js';
import { isTaskDescriptionPath, storage } from '../storage/index.js';
import { buildTaskFileTemplate, normalizeTaskDescription, summarizeTaskDescription } from './task-description.js';
import { buildProjectDependencyIndex } from './task-dependency-service.js';
import type { ServiceResult, CreateTaskData, UpdateTaskData, BatchUpdateTaskData, BatchUpdateResult } from './types.js';

/**
 * Generate a unique task ID
 * Format: task_${timestamp}_${random}
 */
function generateTaskId(): string {
  return `task_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Calculate completedAt based on status change
 * - When status changes to 'done', set completedAt to current time
 * - When status changes from 'done' to other, clear completedAt
 * - Otherwise, preserve existing completedAt
 */
function calculateCompletedAt(
  currentStatus: TaskStatus,
  newStatus: TaskStatus | undefined,
  existingCompletedAt: string | null,
  now: string
): string | null {
  // Status is not being updated
  if (!newStatus) {
    return existingCompletedAt;
  }

  // Status changing to 'done'
  if (newStatus === 'done' && currentStatus !== 'done') {
    return now;
  }

  // Status changing from 'done' to something else
  if (currentStatus === 'done' && newStatus !== 'done') {
    return null;
  }

  // Status changing but not involving 'done' transition
  return existingCompletedAt;
}

function findInvalidTagIds(projectData: ProjectData, tagIds: string[]): string[] {
  const validTagIds = new Set(projectData.tags.map((tag) => tag.id));
  return tagIds.filter((tagId) => !validTagIds.has(tagId));
}

/**
 * TaskService - Business logic for task operations
 */
export const TaskService = {
  /**
   * Create a new task in a project
   * @param projectId - The project ID
   * @param data - Task creation data
   * @returns The created task or error
   */
  async create(projectId: string, data: CreateTaskData): Promise<ServiceResult<Task>> {
    let createdTaskId: string | null = null;

    try {
      const result = await storage.mutateProject<ServiceResult<Task>>(projectId, async (projectData) => {
        const incomingTagIds = data.tags ?? [];
        const invalidTagIds = findInvalidTagIds(projectData, incomingTagIds);
        if (invalidTagIds.length > 0) {
          return {
            result: {
              success: false,
              error: `Invalid tag IDs for project '${projectId}': ${invalidTagIds.join(', ')}`,
              code: 'VALIDATION_ERROR',
            } satisfies ServiceResult<Task>,
            shouldSave: false,
          };
        }

        const now = new Date().toISOString();
        const taskId = generateTaskId();
        const descriptionContent = normalizeTaskDescription(data.title, data.description);
        const descriptionPath = await storage.writeTaskDescriptionFile(projectId, taskId, descriptionContent);
        createdTaskId = taskId;
        const status = data.status ?? 'todo';

        const task: Task = {
          id: taskId,
          projectId,
          title: data.title,
          description: descriptionPath,
          summary: summarizeTaskDescription(descriptionContent),
          status,
          priority: data.priority ?? 'medium',
          tags: incomingTagIds,
          dueDate: data.dueDate ?? null,
          assignee: data.assignee ?? null,
          createdAt: now,
          updatedAt: now,
          completedAt: status === 'done' ? now : null,
        };

        projectData.tasks.push(task);
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: task,
          } satisfies ServiceResult<Task>,
          shouldSave: true,
        };
      });

      if (result === null) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      if (!result.success && createdTaskId) {
        await storage.deleteTaskDescriptionFile(projectId, createdTaskId);
      }

      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create task',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Get a specific task by project ID and task ID
   * @param projectId - The project ID
   * @param taskId - The task ID
   * @returns The task or error
   */
  async get(projectId: string, taskId: string): Promise<ServiceResult<Task>> {
    try {
      const projectData = await storage.readProject(projectId);
      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      const task = projectData.tasks.find((t) => t.id === taskId);
      if (!task) {
        return {
          success: false,
          error: `Task with ID '${taskId}' not found in project '${projectId}'`,
          code: 'NOT_FOUND',
        };
      }

      return {
        success: true,
        data: task,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get task',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Update an existing task
   * Handles completedAt automatically based on status changes
   * @param projectId - The project ID
   * @param taskId - The task ID
   * @param data - Task update data
   * @returns The updated task or error
   */
  async update(projectId: string, taskId: string, data: UpdateTaskData): Promise<ServiceResult<Task>> {
    try {
      const result = await storage.mutateProject<ServiceResult<Task>>(projectId, async (projectData) => {
        const taskIndex = projectData.tasks.findIndex((t) => t.id === taskId);
        if (taskIndex === -1) {
          return {
            result: {
              success: false,
              error: `Task with ID '${taskId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            } satisfies ServiceResult<Task>,
            shouldSave: false,
          };
        }

        const updateKeys = Object.keys(data);
        if (updateKeys.length === 0) {
          return {
            result: {
              success: false,
              error: 'At least one field to update is required',
              code: 'VALIDATION_ERROR',
            } satisfies ServiceResult<Task>,
            shouldSave: false,
          };
        }

        if (data.tags) {
          const invalidTagIds = findInvalidTagIds(projectData, data.tags);
          if (invalidTagIds.length > 0) {
            return {
              result: {
                success: false,
                error: `Invalid tag IDs for project '${projectId}': ${invalidTagIds.join(', ')}`,
                code: 'VALIDATION_ERROR',
              } satisfies ServiceResult<Task>,
              shouldSave: false,
            };
          }
        }

        const now = new Date().toISOString();
        const existingTask = projectData.tasks[taskIndex];
        const { description: descriptionContent, ...restData } = data;
        const completedAt = calculateCompletedAt(existingTask.status, data.status, existingTask.completedAt, now);

        let descriptionPath = existingTask.description;
        let summary = existingTask.summary;

        if (descriptionContent !== undefined) {
          const content = normalizeTaskDescription(existingTask.title, descriptionContent);
          descriptionPath = await storage.writeTaskDescriptionFile(projectId, taskId, content);
          summary = summarizeTaskDescription(content);
        }

        const updatedTask: Task = {
          ...existingTask,
          ...restData,
          description: descriptionPath,
          summary,
          id: existingTask.id,
          projectId: existingTask.projectId,
          createdAt: existingTask.createdAt,
          updatedAt: now,
          completedAt,
        };

        projectData.tasks[taskIndex] = updatedTask;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: updatedTask,
          } satisfies ServiceResult<Task>,
          shouldSave: true,
        };
      });

      if (result === null) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update task',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Delete a task by project ID and task ID
   * @param projectId - The project ID
   * @param taskId - The task ID
   * @returns Void or error
   */
  async delete(projectId: string, taskId: string): Promise<ServiceResult<void>> {
    try {
      const result = await storage.mutateProject<ServiceResult<void>>(projectId, async (projectData) => {
        const taskIndex = projectData.tasks.findIndex((t) => t.id === taskId);
        if (taskIndex === -1) {
          return {
            result: {
              success: false,
              error: `Task with ID '${taskId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            } satisfies ServiceResult<void>,
            shouldSave: false,
          };
        }

        const now = new Date().toISOString();
        projectData.tasks.splice(taskIndex, 1);

        for (const graph of projectData.graphs ?? []) {
          const nextNodes = graph.nodes.filter((node) => node.taskId !== taskId);
          const nextEdges = graph.edges.filter((edge) => edge.fromTaskId !== taskId && edge.toTaskId !== taskId);

          if (nextNodes.length !== graph.nodes.length || nextEdges.length !== graph.edges.length) {
            graph.nodes = nextNodes;
            graph.edges = nextEdges;
            graph.updatedAt = now;
            graph.revision += 1;
          }
        }

        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: undefined,
          } satisfies ServiceResult<void>,
          shouldSave: true,
        };
      });

      if (result === null) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      if (result.success) {
        await storage.deleteTaskDescriptionFile(projectId, taskId);
      }

      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete task',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Search tasks across all projects with filters
   */
  async search(filters: TaskSearchFilters = {}): Promise<ServiceResult<TaskSearchResult[]>> {
    try {
      const projects = await storage.readAllProjects();
      const results: TaskSearchResult[] = [];

      for (const projectData of projects) {
        if (filters.projectId && projectData.project.id !== filters.projectId) {
          continue;
        }

        for (const task of projectData.tasks) {
          if (filters.status && task.status !== filters.status) {
            continue;
          }
          if (filters.priority && task.priority !== filters.priority) {
            continue;
          }
          if (filters.assignee && task.assignee !== filters.assignee) {
            continue;
          }
          if (filters.dueBefore && task.dueDate && task.dueDate > filters.dueBefore) {
            continue;
          }
          if (filters.dueAfter && task.dueDate && task.dueDate < filters.dueAfter) {
            continue;
          }
          if (filters.tags && filters.tags.length > 0 && !filters.tags.some((tag) => task.tags.includes(tag))) {
            continue;
          }
          if (filters.searchText) {
            const searchText = filters.searchText.toLowerCase();
            const legacyDescription = isTaskDescriptionPath(task.description) ? '' : task.description;

            if (
              !task.title.toLowerCase().includes(searchText) &&
              !(task.summary ?? '').toLowerCase().includes(searchText) &&
              !legacyDescription.toLowerCase().includes(searchText)
            ) {
              continue;
            }
          }

          if (filters.includeCompleted !== true && task.status === 'done') {
            continue;
          }

          results.push({ task, project: projectData.project });
        }
      }

      return { success: true, data: results };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to search tasks',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * List tasks with optional filters
   */
  async list(filters: TaskSearchFilters = {}): Promise<ServiceResult<Task[]>> {
    const result = await TaskService.search(filters);
    if (!result.success) {
      return { success: false, error: result.error, code: result.code };
    }

    return { success: true, data: result.data.map((entry) => entry.task) };
  },

  /**
   * List tasks with dependency readiness (ready/blockedBy) computed from project graphs
   */
  async listWithReadiness(filters: TaskSearchFilters, options: { readyOnly?: boolean } = {}): Promise<ServiceResult<TaskReadinessEntry[]>> {
    const searchResult = await TaskService.search(filters);
    if (!searchResult.success) {
      return { success: false, error: searchResult.error, code: searchResult.code };
    }

    try {
      const dependencyIndexByProject = new Map<string, Map<string, TaskDependencyState>>();
      const entries: TaskReadinessEntry[] = [];

      for (const { task, project } of searchResult.data) {
        let index = dependencyIndexByProject.get(project.id);
        if (!index) {
          const projectData = await storage.readProject(project.id);
          index = projectData ? buildProjectDependencyIndex(projectData) : new Map<string, TaskDependencyState>();
          dependencyIndexByProject.set(project.id, index);
        }

        const dependency = index.get(task.id) ?? { ready: task.status !== 'done', blockedBy: [] };
        if (options.readyOnly && !dependency.ready) {
          continue;
        }

        entries.push({ task, project, dependency });
      }

      return { success: true, data: entries };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list tasks',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  /**
   * Read the markdown description file of a task
   */
  async readDescription(projectId: string, taskId: string): Promise<TaskDescriptionFile | null> {
    return storage.readTaskDescription(projectId, taskId);
  },

  /**
   * Move legacy inline task descriptions into markdown files and refresh summaries
   */
  async migrateDescriptions(): Promise<TaskDescriptionMigrationResult> {
    const projects = await storage.readAllProjects();
    let filesCreated = 0;
    let tasksUpdated = 0;

    for (const projectData of projects) {
      const projectId = projectData.project.id;

      await storage.mutateProject(projectId, async (currentProjectData) => {
        let shouldSave = false;

        for (const task of currentProjectData.tasks) {
          const descriptionIsPath = isTaskDescriptionPath(task.description);
          const existingContent = descriptionIsPath ? await storage.readTaskFileContent(task.description) : null;

          if (existingContent !== null) {
            if (!task.summary) {
              task.summary = summarizeTaskDescription(existingContent);
              shouldSave = true;
              tasksUpdated += 1;
            }
            continue;
          }

          const content = descriptionIsPath ? buildTaskFileTemplate(task.title) : normalizeTaskDescription(task.title, task.description);
          task.description = await storage.writeTaskDescriptionFile(projectId, task.id, content);
          task.summary = summarizeTaskDescription(content);
          filesCreated += 1;
          tasksUpdated += 1;
          shouldSave = true;
        }

        if (shouldSave) {
          currentProjectData.project.updatedAt = new Date().toISOString();
        }

        return { result: undefined, shouldSave };
      });
    }

    return { filesCreated, tasksUpdated };
  },

  /**
   * Update multiple tasks at once
   * @param projectId - The project ID
   * @param taskIds - Array of task IDs to update
   * @param data - Batch update data
   * @returns Batch update result or error
   */
  async batchUpdate(projectId: string, taskIds: string[], data: BatchUpdateTaskData): Promise<ServiceResult<BatchUpdateResult>> {
    try {
      const result = await storage.mutateProject<ServiceResult<BatchUpdateResult>>(projectId, async (projectData) => {
        const now = new Date().toISOString();
        const updatedTasks: Task[] = [];
        const notFoundIds: string[] = [];

        for (const taskId of taskIds) {
          const taskIndex = projectData.tasks.findIndex((t) => t.id === taskId);
          if (taskIndex === -1) {
            notFoundIds.push(taskId);
            continue;
          }

          const existingTask = projectData.tasks[taskIndex];
          let updatedTags = existingTask.tags ?? [];

          if (data.tags) {
            const invalidTagIds = findInvalidTagIds(projectData, data.tags);
            if (invalidTagIds.length > 0) {
              return {
                result: {
                  success: false,
                  error: `Invalid tag IDs for project '${projectId}': ${invalidTagIds.join(', ')}`,
                  code: 'VALIDATION_ERROR',
                } satisfies ServiceResult<BatchUpdateResult>,
                shouldSave: false,
              };
            }
          }

          if (data.tags) {
            const existingTags = existingTask.tags ?? [];
            switch (data.tagOperation) {
              case 'add':
                updatedTags = [...new Set([...existingTags, ...data.tags])];
                break;
              case 'remove':
                updatedTags = existingTags.filter((tag) => !data.tags!.includes(tag));
                break;
              case 'replace':
              default:
                updatedTags = data.tags;
                break;
            }
          }

          const completedAt = calculateCompletedAt(existingTask.status, data.status, existingTask.completedAt, now);

          const updatedTask: Task = {
            ...existingTask,
            ...(data.status && { status: data.status }),
            ...(data.priority && { priority: data.priority }),
            tags: updatedTags,
            updatedAt: now,
            completedAt,
          };

          projectData.tasks[taskIndex] = updatedTask;
          updatedTasks.push(updatedTask);
        }

        if (updatedTasks.length === 0) {
          return {
            result: {
              success: false,
              error: 'No tasks were found to update',
              code: 'NOT_FOUND',
            } satisfies ServiceResult<BatchUpdateResult>,
            shouldSave: false,
          };
        }

        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              updatedTasks,
              updatedCount: updatedTasks.length,
              notFoundIds: notFoundIds.length > 0 ? notFoundIds : undefined,
            },
          } satisfies ServiceResult<BatchUpdateResult>,
          shouldSave: true,
        };
      });

      if (result === null) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to batch update tasks',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
