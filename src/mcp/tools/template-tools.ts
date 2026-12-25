import { z } from 'zod';

import { ProjectTemplateService } from '../../services/project-template-service.js';

export const listTemplatesTool = {
  name: 'list_templates',
  description: 'List all available project templates (built-in and user defined).',
  inputSchema: z.object({}),
  async execute() {
    return await ProjectTemplateService.list();
  },
};

export const getTemplateTool = {
  name: 'get_template',
  description: 'Get detailed information about a specific project template.',
  inputSchema: z.object({
    templateName: z.string().min(1, 'Template name is required'),
  }),
  async execute(input: { templateName: string }) {
    return await ProjectTemplateService.get(input.templateName);
  },
};

export const applyTemplateTool = {
  name: 'apply_template',
  description:
    'Apply a project template: creates a new project, or adds the template tags and tasks to an existing project when projectId is provided. Tasks are created through the task service, so each task gets its markdown description file.',
  inputSchema: z.object({
    templateName: z.string().min(1, 'Template name is required'),
    projectName: z.string().optional(),
    projectId: z.string().optional(),
    description: z.string().optional(),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
      .optional(),
    targetDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
      .optional(),
  }),
  async execute(input: {
    templateName: string;
    projectName?: string;
    projectId?: string;
    description?: string;
    startDate?: string;
    targetDate?: string;
  }) {
    return await ProjectTemplateService.apply(input);
  },
};

export const saveProjectAsTemplateTool = {
  name: 'save_project_as_template',
  description:
    'Save an existing project as a user project template. Task descriptions are exported as markdown bodies and tags are stored by name. Built-in template names are reserved and cannot be overwritten.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    templateName: z.string().optional(),
    description: z.string().optional(),
  }),
  async execute(input: { projectId: string; templateName?: string; description?: string }) {
    return await ProjectTemplateService.saveProject(input);
  },
};

export const deleteTemplateTool = {
  name: 'delete_template',
  description: 'Delete a user project template by name. Built-in templates cannot be deleted.',
  inputSchema: z.object({
    templateName: z.string().min(1, 'Template name is required'),
  }),
  async execute(input: { templateName: string }) {
    return await ProjectTemplateService.remove(input.templateName);
  },
};
