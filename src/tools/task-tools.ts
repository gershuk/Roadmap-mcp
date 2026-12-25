import { z } from 'zod';
import { TaskService } from '../services/index.js';
import { storage } from '../storage/index.js';
import type { ProjectData, Task, TaskSummary } from '../models/index.js';

const TaskStatusEnum = z.enum(['todo', 'in-progress', 'review', 'done']);
const TaskPriorityEnum = z.enum(['low', 'medium', 'high', 'critical']);

function toTaskSummary(task: Task): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    summary: task.summary,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    assignee: task.assignee,
    tags: task.tags,
  };
}

interface TaskDependencyState {
  ready: boolean;
  blockedBy: string[];
}

/**
 * Build a ready/blocked index for the tasks of a project using its dependency views.
 * A task is blocked when an edge points to it from a task that is not done yet.
 */
function buildProjectDependencyIndex(projectData: ProjectData): Map<string, TaskDependencyState> {
  const taskById = new Map(projectData.tasks.map((task) => [task.id, task]));
  const blockedByTaskId = new Map<string, string[]>();

  for (const view of projectData.dependencyViews ?? []) {
    for (const edge of view.edges) {
      const blocker = taskById.get(edge.fromTaskId);
      if (!blocker || blocker.status === 'done') {
        continue;
      }

      const blockers = blockedByTaskId.get(edge.toTaskId) ?? [];
      if (!blockers.includes(edge.fromTaskId)) {
        blockers.push(edge.fromTaskId);
      }
      blockedByTaskId.set(edge.toTaskId, blockers);
    }
  }

  const index = new Map<string, TaskDependencyState>();
  for (const task of projectData.tasks) {
    const blockedBy = blockedByTaskId.get(task.id) ?? [];
    index.set(task.id, {
      ready: task.status !== 'done' && blockedBy.length === 0,
      blockedBy,
    });
  }

  return index;
}
export const createTaskTool = {
  name: 'create_task',
  description:
    'Create a new task in a project. The description is the markdown body of the task file that is written to the project task folder; keep the task atomic (one responsibility, one verifiable outcome) and follow the task file template: Goal, Context, Scope (in/out), Acceptance criteria, Implementation notes, Risks and open questions, Verification. tags must be existing tag IDs from the same project. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    title: z.string().min(1, 'Task title is required'),
    description: z.string(),
    status: TaskStatusEnum.default('todo'),
    priority: TaskPriorityEnum.default('medium'),
    tags: z.array(z.string()).default([]),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    assignee: z.string().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    title: string;
    description: string;
    status: 'todo' | 'in-progress' | 'review' | 'done';
    priority: 'low' | 'medium' | 'high' | 'critical';
    tags: string[];
    dueDate?: string;
    assignee?: string;
    verbose?: boolean;
  }) {
    const result = await TaskService.create(input.projectId, {
      title: input.title,
      description: input.description,
      status: input.status,
      priority: input.priority,
      tags: input.tags,
      dueDate: input.dueDate,
      assignee: input.assignee,
    });
    if (!result.success) return result;
    return {
      success: true,
      data: input.verbose ? result.data : toTaskSummary(result.data),
    };
  },
};

export const listTasksTool = {
  name: 'list_tasks',
  description:
    'List tasks with optional filters. By default, completed (done) tasks are excluded. Set includeCompleted=true to include them. Without projectId tasks from all projects are returned. Every task carries ready (not done and nothing blocks it) and blockedBy (IDs of unfinished tasks that block it, computed from the project dependency views); set readyOnly=true to return only ready tasks. Returns summaries by default; set verbose=true for full task data.',
  inputSchema: z.object({
    projectId: z.string().optional(),
    status: TaskStatusEnum.optional(),
    priority: TaskPriorityEnum.optional(),
    tags: z.array(z.string()).optional(),
    assignee: z.string().optional(),
    dueBefore: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    dueAfter: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    includeCompleted: z.boolean().optional(),
    readyOnly: z.boolean().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId?: string;
    status?: 'todo' | 'in-progress' | 'review' | 'done';
    priority?: 'low' | 'medium' | 'high' | 'critical';
    tags?: string[];
    assignee?: string;
    dueBefore?: string;
    dueAfter?: string;
    includeCompleted?: boolean;
    readyOnly?: boolean;
    verbose?: boolean;
  }) {
    try {
      const results = await storage.searchTasks({
        projectId: input.projectId,
        status: input.status,
        priority: input.priority,
        tags: input.tags,
        assignee: input.assignee,
        dueBefore: input.dueBefore,
        dueAfter: input.dueAfter,
        includeCompleted: input.includeCompleted,
      });

      const dependencyIndexByProject = new Map<string, Map<string, TaskDependencyState>>();
      const getDependencyState = async (projectId: string, task: Task): Promise<TaskDependencyState> => {
        let index = dependencyIndexByProject.get(projectId);
        if (!index) {
          const projectData = await storage.readProject(projectId);
          index = projectData ? buildProjectDependencyIndex(projectData) : new Map<string, TaskDependencyState>();
          dependencyIndexByProject.set(projectId, index);
        }
        return index.get(task.id) ?? { ready: task.status !== 'done', blockedBy: [] };
      };

      const entries: Array<{ task: Task; dependency: TaskDependencyState }> = [];
      for (const result of results) {
        const dependency = await getDependencyState(result.project.id, result.task);
        if (input.readyOnly && !dependency.ready) {
          continue;
        }
        entries.push({ task: result.task, dependency });
      }

      return {
        success: true,
        data: input.verbose
          ? entries.map(({ task, dependency }) => ({ ...task, ...dependency }))
          : entries.map(({ task, dependency }) => ({ ...toTaskSummary(task), ...dependency })),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list tasks',
      };
    }
  },
};

export const getTaskTool = {
  name: 'get_task',
  description: 'Get a specific task by project ID and task ID, including the markdown content of its description file.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
  }),
  async execute(input: { projectId: string; taskId: string }) {
    const result = await TaskService.get(input.projectId, input.taskId);
    if (!result.success) {
      return result;
    }

    const description = await storage.readTaskDescription(input.projectId, input.taskId);
    return {
      success: true,
      data: {
        ...result.data,
        descriptionContent: description ? description.content : null,
      },
    };
  },
};

export const updateTaskTool = {
  name: 'update_task',
  description:
    'Update an existing task. The description is the full markdown body of the task file and replaces the file content; keep the task atomic (one responsibility, one verifiable outcome) and follow the task file template: Goal, Context, Scope (in/out), Acceptance criteria, Implementation notes, Risks and open questions, Verification. tags must be existing tag IDs from the same project. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    status: TaskStatusEnum.optional(),
    priority: TaskPriorityEnum.optional(),
    tags: z.array(z.string()).optional(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .nullable(),
    assignee: z.string().optional().nullable(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    taskId: string;
    title?: string;
    description?: string;
    status?: 'todo' | 'in-progress' | 'review' | 'done';
    priority?: 'low' | 'medium' | 'high' | 'critical';
    tags?: string[];
    dueDate?: string | null;
    assignee?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, taskId, verbose, ...updateData } = input;
    const result = await TaskService.update(projectId, taskId, updateData);
    if (!result.success) return result;
    return {
      success: true,
      data: verbose ? result.data : toTaskSummary(result.data),
    };
  },
};

export const deleteTaskTool = {
  name: 'delete_task',
  description: 'Delete a task by project ID and task ID',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
  }),
  async execute(input: { projectId: string; taskId: string }) {
    const result = await TaskService.delete(input.projectId, input.taskId);

    // Keep backward compatibility: convert data: undefined to { deleted: true }
    if (result.success) {
      return {
        success: true,
        data: { deleted: true },
      };
    }

    return result;
  },
};

export const batchUpdateTasksTool = {
  name: 'batch_update_tasks',
  description:
    'Update multiple tasks at once. tags must be existing tag IDs from the same project. Returns summaries by default; set verbose=true for full task data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    taskIds: z.array(z.string()).min(1, 'At least one task ID is required'),
    status: TaskStatusEnum.optional(),
    priority: TaskPriorityEnum.optional(),
    tags: z.array(z.string()).optional(),
    tagOperation: z.enum(['add', 'remove', 'replace']).default('replace'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    taskIds: string[];
    status?: 'todo' | 'in-progress' | 'review' | 'done';
    priority?: 'low' | 'medium' | 'high' | 'critical';
    tags?: string[];
    tagOperation?: 'add' | 'remove' | 'replace';
    verbose?: boolean;
  }) {
    const { projectId, taskIds, tagOperation, verbose, ...restData } = input;
    const result = await TaskService.batchUpdate(projectId, taskIds, {
      ...restData,
      tagOperation,
    });
    if (!result.success) return result;
    return {
      success: true,
      data: {
        updatedTasks: verbose ? result.data.updatedTasks : result.data.updatedTasks.map(toTaskSummary),
        updatedCount: result.data.updatedCount,
        notFoundIds: result.data.notFoundIds,
      },
    };
  },
};
