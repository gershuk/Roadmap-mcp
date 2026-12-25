import { z } from 'zod';
import { TaskService } from '../../services/index.js';
import type { Task, TaskSummary } from '../../models/index.js';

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
    'List tasks with optional filters. By default, completed (done) tasks are excluded. Set includeCompleted=true to include them. Without projectId tasks from all projects are returned. Every task carries ready (not done and nothing blocks it) and blockedBy (IDs of unfinished tasks that block it, computed from the project graphs); set readyOnly=true to return only ready tasks. Returns summaries by default; set verbose=true for full task data.',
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
    const result = await TaskService.listWithReadiness(
      {
        projectId: input.projectId,
        status: input.status,
        priority: input.priority,
        tags: input.tags,
        assignee: input.assignee,
        dueBefore: input.dueBefore,
        dueAfter: input.dueAfter,
        includeCompleted: input.includeCompleted,
      },
      { readyOnly: input.readyOnly }
    );

    if (!result.success) return result;

    return {
      success: true,
      data: input.verbose
        ? result.data.map(({ task, dependency }) => ({ ...task, ...dependency }))
        : result.data.map(({ task, dependency }) => ({ ...toTaskSummary(task), ...dependency })),
    };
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

    const description = await TaskService.readDescription(input.projectId, input.taskId);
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
