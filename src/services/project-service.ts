import type { CreateProjectInput, ProjectData, ProjectListEntry, UpdateProjectInput } from '../models/index.js';
import { storage } from '../storage/index.js';
import type { ServiceResult } from './types.js';

function generateProjectId(): string {
  return `proj_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Project Service - business rules for project lifecycle
 */
export const ProjectService = {
  async create(input: CreateProjectInput): Promise<ServiceResult<ProjectData>> {
    try {
      const now = new Date().toISOString();
      const projectData: ProjectData = {
        version: 1,
        project: {
          id: generateProjectId(),
          name: input.name,
          description: input.description,
          projectType: input.projectType,
          status: 'active',
          startDate: input.startDate,
          targetDate: input.targetDate,
          createdAt: now,
          updatedAt: now,
        },
        tasks: [],
        tags: [],
        graphs: [],
      };

      await storage.saveProject(projectData);
      return { success: true, data: projectData };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create project',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async get(projectId: string): Promise<ServiceResult<ProjectData>> {
    try {
      const projectData = await storage.readProject(projectId);
      if (!projectData) {
        return { success: false, error: `Project with ID '${projectId}' not found`, code: 'NOT_FOUND' };
      }

      return { success: true, data: projectData };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get project',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async list(): Promise<ServiceResult<ProjectListEntry[]>> {
    try {
      const projects = await storage.readAllProjects();
      const entries = projects
        .map((projectData) => ({ project: projectData.project, taskCount: projectData.tasks.length }))
        .sort((a, b) => new Date(b.project.updatedAt).getTime() - new Date(a.project.updatedAt).getTime());

      return { success: true, data: entries };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list projects',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async update(projectId: string, input: UpdateProjectInput): Promise<ServiceResult<ProjectData>> {
    try {
      const updated = await storage.mutateProject<ProjectData>(projectId, (projectData) => {
        projectData.project = {
          ...projectData.project,
          ...input,
          updatedAt: new Date().toISOString(),
        };

        return { result: projectData, shouldSave: true };
      });

      if (!updated) {
        return { success: false, error: `Project with ID '${projectId}' not found`, code: 'NOT_FOUND' };
      }

      return { success: true, data: updated };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update project',
        code: 'INTERNAL_ERROR',
      };
    }
  },

  async delete(projectId: string): Promise<ServiceResult<void>> {
    try {
      const deleted = await storage.deleteProject(projectId);
      if (!deleted) {
        return { success: false, error: `Project with ID '${projectId}' not found`, code: 'NOT_FOUND' };
      }

      return { success: true, data: undefined };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete project',
        code: 'INTERNAL_ERROR',
      };
    }
  },
};
