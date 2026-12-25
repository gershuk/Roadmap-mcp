import { z } from 'zod';
import { TaskService, TaskTemplateService } from '../../services/index.js';
import { storage } from '../../storage/index.js';
import { normalizeTaskTemplateName } from '../../storage/task-templates.js';
import type { Task, TaskSummary } from '../../models/index.js';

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

export const listTaskTemplatesTool = {
  name: 'list_task_templates',
  description: 'List reusable task templates (built-in and user defined) with their markdown bodies.',
  inputSchema: z.object({}),
  async execute() {
    return TaskTemplateService.list();
  },
};

export const getTaskTemplateTool = {
  name: 'get_task_template',
  description: 'Get a reusable task template by name.',
  inputSchema: z.object({
    name: z.string().min(1, 'Template name is required'),
  }),
  async execute(input: { name: string }) {
    return TaskTemplateService.get(input.name);
  },
};

export const createTaskTemplateTool = {
  name: 'create_task_template',
  description:
    'Create or overwrite a user task template. Built-in task templates are read-only and cannot be overwritten. The description is the markdown body of tasks created from this template; keep it atomic (one responsibility, one verifiable outcome) and follow the task file template: Goal, Context, Scope (in/out), Acceptance criteria, Implementation notes, Risks and open questions, Verification.',
  inputSchema: z.object({
    name: z.string().min(1, 'Template name is required'),
    description: z.string().min(1, 'Template description is required'),
    title: z.string().optional(),
    priority: TaskPriorityEnum.optional(),
  }),
  async execute(input: { name: string; description: string; title?: string; priority?: 'low' | 'medium' | 'high' | 'critical' }) {
    return TaskTemplateService.save(input);
  },
};

export const saveTaskAsTemplateTool = {
  name: 'save_task_as_template',
  description:
    'Save an existing task as a reusable user task template. The task markdown description file becomes the template body and title and priority default to the task values; pass templateName to control the template name. Built-in template names are reserved and cannot be overwritten.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    templateName: z.string().min(1).optional(),
    title: z.string().min(1).optional(),
    priority: TaskPriorityEnum.optional(),
  }),
  async execute(input: {
    projectId: string;
    taskId: string;
    templateName?: string;
    title?: string;
    priority?: 'low' | 'medium' | 'high' | 'critical';
  }) {
    const taskResult = await TaskService.get(input.projectId, input.taskId);
    if (!taskResult.success) {
      return taskResult;
    }

    const description = await storage.readTaskDescription(input.projectId, input.taskId);
    const body = description?.content?.trim();
    if (!body) {
      return {
        success: false,
        error: 'Task has no description content to save as a template',
        code: 'VALIDATION_ERROR',
      };
    }

    const task = taskResult.data;
    const templateName = input.templateName?.trim() || normalizeTaskTemplateName(task.title);
    if (!templateName) {
      return {
        success: false,
        error: 'Unable to derive a template name from the task title; pass templateName explicitly',
        code: 'VALIDATION_ERROR',
      };
    }

    const result = await TaskTemplateService.save({
      name: templateName,
      description: body,
      title: input.title ?? task.title,
      priority: input.priority ?? task.priority,
    });

    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: {
        template: result.data,
        sourceTask: { projectId: input.projectId, taskId: input.taskId, title: task.title },
      },
    };
  },
};

export const deleteTaskTemplateTool = {
  name: 'delete_task_template',
  description: 'Delete a user task template by name. Built-in task templates cannot be deleted.',
  inputSchema: z.object({
    name: z.string().min(1, 'Template name is required'),
  }),
  async execute(input: { name: string }) {
    return TaskTemplateService.remove(input.name);
  },
};

export const createTaskFromTemplateTool = {
  name: 'create_task_from_template',
  description:
    'Create a task in a project from a task template. The template markdown becomes the task description file; title and priority can be overridden. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    templateName: z.string().min(1, 'Template name is required'),
    title: z.string().optional(),
    priority: TaskPriorityEnum.optional(),
    tags: z.array(z.string()).default([]),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    templateName: string;
    title?: string;
    priority?: 'low' | 'medium' | 'high' | 'critical';
    tags: string[];
    verbose?: boolean;
  }) {
    const result = await TaskTemplateService.createTask(input.projectId, input.templateName, {
      title: input.title,
      priority: input.priority,
      tags: input.tags,
    });

    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data : toTaskSummary(result.data),
    };
  },
};
