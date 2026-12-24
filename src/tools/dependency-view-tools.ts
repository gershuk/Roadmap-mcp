import { z } from 'zod';

import type { DependencyView, Task, TaskSummary } from '../models/index.js';
import type { DependencyViewMutationChanges, DependencyViewMutationResult } from '../services/types.js';
import {
  DependencyViewService,
  TaskService,
  computeDependencyViewLayout,
  DEFAULT_DEPENDENCY_VIEW_LAYOUT_CONFIG,
  DEFAULT_DEPENDENCY_VIEW_LAYOUT_DIRECTION,
} from '../services/index.js';
import { storage } from '../storage/index.js';

const dependencyViewService = new DependencyViewService(storage);

function toDependencyViewSummary(view: {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  revision: number;
  nodes: Array<{ taskId: string }>;
  edges: Array<{ id: string }>;
}) {
  return {
    id: view.id,
    projectId: view.projectId,
    name: view.name,
    description: view.description,
    dimension: view.dimension,
    revision: view.revision,
    nodeCount: view.nodes.length,
    edgeCount: view.edges.length,
  };
}

function toTaskSummary(task: Task): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    assignee: task.assignee,
    tags: [...task.tags],
  };
}

function toAgentDependencyView(
  view: DependencyView,
  tasks: Task[]
): {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  revision: number;
  nodeCount: number;
  edgeCount: number;
  nodes: Array<{
    taskId: string;
    task: TaskSummary;
  }>;
  edges: Array<{
    id: string;
    fromTaskId: string;
    toTaskId: string;
  }>;
} {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));

  return {
    ...toDependencyViewSummary(view),
    nodes: view.nodes.flatMap((node) => {
      const task = tasksById.get(node.taskId);
      if (!task) {
        return [];
      }

      return [{
        taskId: node.taskId,
        task: toTaskSummary(task),
      }];
    }),
    edges: view.edges.map((edge) => ({
      id: edge.id,
      fromTaskId: edge.fromTaskId,
      toTaskId: edge.toTaskId,
    })),
  };
}

function toDependencyViewMutationResult(
  mutation: DependencyViewMutationResult
): {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  revision: number;
  nodeCount: number;
  edgeCount: number;
  changes: DependencyViewMutationChanges;
} {
  return {
    ...toDependencyViewSummary(mutation.view),
    changes: mutation.changes,
  };
}

const NullableString = z.string().nullable();

export const createDependencyViewTool = {
  name: 'create_dependency_view',
  description: 'Create a dependency planning view inside a project. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    name: z.string().min(1, 'View name is required'),
    description: z.string().default(''),
    dimension: NullableString.optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    name: string;
    description: string;
    dimension?: string | null;
    verbose?: boolean;
  }) {
    const result = await dependencyViewService.create(input.projectId, input);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data : toDependencyViewSummary(result.data),
    };
  },
};

export const listDependencyViewsTool = {
  name: 'list_dependency_views',
  description: 'List dependency planning views in a project. Returns summaries by default; set includeTasks=true for Agent-friendly task snapshots or verbose=true for raw node and edge data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    includeTasks: z.boolean().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; includeTasks?: boolean; verbose?: boolean }) {
    const result = await dependencyViewService.list(input.projectId);
    if (!result.success) {
      return result;
    }

    if (input.verbose) {
      return {
        success: true,
        data: result.data,
      };
    }

    if (input.includeTasks) {
      const projectData = await storage.readProject(input.projectId);
      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${input.projectId}' not found`,
          code: 'NOT_FOUND' as const,
        };
      }

      return {
        success: true,
        data: result.data.map((view) => toAgentDependencyView(view, projectData.tasks)),
      };
    }

    return {
      success: true,
      data: result.data.map(toDependencyViewSummary),
    };
  },
};

export const getDependencyViewTool = {
  name: 'get_dependency_view',
  description: 'Get a dependency planning view by project ID and view ID. Returns Agent-friendly task snapshots by default; set verbose=true for raw node and edge data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; viewId: string; verbose?: boolean }) {
    const result = await dependencyViewService.get(input.projectId, input.viewId);
    if (!result.success) {
      return result;
    }

    if (input.verbose) {
      return {
        success: true,
        data: result.data,
      };
    }

    const projectData = await storage.readProject(input.projectId);
    if (!projectData) {
      return {
        success: false,
        error: `Project with ID '${input.projectId}' not found`,
        code: 'NOT_FOUND' as const,
      };
    }

    return {
      success: true,
      data: toAgentDependencyView(result.data, projectData.tasks),
    };
  },
};

export const updateDependencyViewTool = {
  name: 'update_dependency_view',
  description: 'Update dependency planning view metadata. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    dimension: NullableString.optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    viewId: string;
    name?: string;
    description?: string;
    dimension?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, viewId, verbose, ...updateData } = input;
    const result = await dependencyViewService.update(projectId, viewId, updateData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data : toDependencyViewSummary(result.data),
    };
  },
};

export const deleteDependencyViewTool = {
  name: 'delete_dependency_view',
  description: 'Delete a dependency planning view by project ID and view ID',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
  }),
  async execute(input: { projectId: string; viewId: string }) {
    const result = await dependencyViewService.delete(input.projectId, input.viewId);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: { deleted: true },
    };
  },
};

export const addTaskToDependencyViewTool = {
  name: 'add_task_to_dependency_view',
  description: 'Add an existing task into a dependency planning view. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    x: z.number().optional(),
    y: z.number().optional(),
    collapsed: z.boolean().optional(),
    note: NullableString.optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    viewId: string;
    taskId: string;
    x?: number;
    y?: number;
    collapsed?: boolean;
    note?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, viewId, verbose, ...nodeData } = input;
    const result = await dependencyViewService.addNode(projectId, viewId, nodeData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.view : toDependencyViewMutationResult(result.data),
    };
  },
};

export const updateDependencyViewNodeTool = {
  name: 'update_dependency_view_node',
  description: 'Update a task node inside a dependency planning view: layout (x, y), collapsed, note, and the task fields priority and tags (existing tag IDs from the same project) that are shown on the node. Pass at least one field. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    x: z.number().optional(),
    y: z.number().optional(),
    collapsed: z.boolean().optional(),
    note: NullableString.optional(),
    priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    tags: z.array(z.string()).optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    viewId: string;
    taskId: string;
    x?: number;
    y?: number;
    collapsed?: boolean;
    note?: string | null;
    priority?: 'low' | 'medium' | 'high' | 'critical';
    tags?: string[];
    verbose?: boolean;
  }) {
    const { projectId, viewId, taskId, verbose, priority, tags, ...nodeData } = input;
    const hasNodeFields = Object.keys(nodeData).length > 0;
    const hasTaskFields = priority !== undefined || tags !== undefined;

    if (!hasNodeFields && !hasTaskFields) {
      return {
        success: false,
        error: 'At least one node field to update is required',
        code: 'VALIDATION_ERROR',
      };
    }

    let updatedTask: Task | null = null;
    if (hasTaskFields) {
      const taskResult = await TaskService.update(projectId, taskId, { priority, tags });
      if (!taskResult.success) {
        return taskResult;
      }
      updatedTask = taskResult.data;
    }

    if (!hasNodeFields) {
      const viewResult = await dependencyViewService.get(projectId, viewId);
      if (!viewResult.success) {
        return viewResult;
      }

      return {
        success: true,
        data: verbose
          ? viewResult.data
          : {
              id: viewResult.data.id,
              projectId: viewResult.data.projectId,
              taskId,
              task: updatedTask ? toTaskSummary(updatedTask) : null,
            },
      };
    }

    const result = await dependencyViewService.updateNode(projectId, viewId, taskId, nodeData);
    if (!result.success) {
      return result;
    }

    const baseData = verbose ? result.data.view : toDependencyViewMutationResult(result.data);
    return {
      success: true,
      data: updatedTask && !verbose
        ? { ...baseData, task: toTaskSummary(updatedTask) }
        : baseData,
    };
  },
};

export const batchUpdateDependencyViewNodesTool = {
  name: 'batch_update_dependency_view_nodes',
  description: 'Update multiple task nodes inside a dependency planning view: layout (x, y), collapsed, note, and the task fields priority and tags (existing tag IDs from the same project) shown on each node. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    nodes: z.array(z.object({
      taskId: z.string().min(1, 'Task ID is required'),
      x: z.number().optional(),
      y: z.number().optional(),
      collapsed: z.boolean().optional(),
      note: NullableString.optional(),
      priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
      tags: z.array(z.string()).optional(),
    })).min(1, 'At least one node update is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    viewId: string;
    nodes: Array<{
      taskId: string;
      x?: number;
      y?: number;
      collapsed?: boolean;
      note?: string | null;
      priority?: 'low' | 'medium' | 'high' | 'critical';
      tags?: string[];
    }>;
    verbose?: boolean;
  }) {
    const { projectId, viewId, verbose, nodes } = input;
    const nodeUpdates: Array<{
      taskId: string;
      x?: number;
      y?: number;
      collapsed?: boolean;
      note?: string | null;
    }> = [];

    for (const node of nodes) {
      const { taskId, priority, tags, ...nodeFields } = node;

      if (priority !== undefined || tags !== undefined) {
        const taskResult = await TaskService.update(projectId, taskId, { priority, tags });
        if (!taskResult.success) {
          return taskResult;
        }
      }

      if (Object.keys(nodeFields).length > 0) {
        nodeUpdates.push({ taskId, ...nodeFields });
      }
    }

    if (nodeUpdates.length === 0) {
      const viewResult = await dependencyViewService.get(projectId, viewId);
      if (!viewResult.success) {
        return viewResult;
      }

      return {
        success: true,
        data: verbose ? viewResult.data : toDependencyViewSummary(viewResult.data),
      };
    }

    const result = await dependencyViewService.batchUpdateNodes(projectId, viewId, { nodes: nodeUpdates });
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.view : toDependencyViewMutationResult(result.data),
    };
  },
};

export const removeTaskFromDependencyViewTool = {
  name: 'remove_task_from_dependency_view',
  description: 'Remove a task node from a dependency planning view. Connected edges are removed too. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; viewId: string; taskId: string; verbose?: boolean }) {
    const result = await dependencyViewService.removeNode(input.projectId, input.viewId, input.taskId);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data.view : toDependencyViewMutationResult(result.data),
    };
  },
};

export const addDependencyViewEdgeTool = {
  name: 'add_dependency_view_edge',
  description: 'Create a dependency edge between two tasks already present in a dependency planning view. The description explains why the dependency exists. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    fromTaskId: z.string().min(1, 'Source task ID is required'),
    toTaskId: z.string().min(1, 'Target task ID is required'),
    description: z.string().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    viewId: string;
    fromTaskId: string;
    toTaskId: string;
    description?: string;
    verbose?: boolean;
  }) {
    const { projectId, viewId, verbose, ...edgeData } = input;
    const result = await dependencyViewService.addEdge(projectId, viewId, edgeData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.view : toDependencyViewMutationResult(result.data),
    };
  },
};

export const removeDependencyViewEdgeTool = {
  name: 'remove_dependency_view_edge',
  description: 'Remove a dependency edge from a dependency planning view. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    edgeId: z.string().min(1, 'Edge ID is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; viewId: string; edgeId: string; verbose?: boolean }) {
    const result = await dependencyViewService.removeEdge(input.projectId, input.viewId, input.edgeId);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data.view : toDependencyViewMutationResult(result.data),
    };
  },
};

export const updateDependencyViewEdgeTool = {
  name: 'update_dependency_view_edge',
  description: 'Update the direction or the description of a dependency edge inside a dependency planning view. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    edgeId: z.string().min(1, 'Edge ID is required'),
    fromTaskId: z.string().min(1).optional(),
    toTaskId: z.string().min(1).optional(),
    description: z.string().nullable().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    viewId: string;
    edgeId: string;
    fromTaskId?: string;
    toTaskId?: string;
    description?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, viewId, edgeId, verbose, ...edgeData } = input;
    const result = await dependencyViewService.updateEdge(projectId, viewId, edgeId, edgeData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.view : toDependencyViewMutationResult(result.data),
    };
  },
};

export const layoutDependencyViewTool = {
  name: 'layout_dependency_view',
  description: 'Recompute the automatic node layout (layered) for a dependency planning view and persist the new x/y coordinates of every node. Choose the layered direction (horizontal layers left to right by default, or vertical layers top to bottom). Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
    direction: z.enum(['horizontal', 'vertical']).optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; viewId: string; direction?: 'horizontal' | 'vertical'; verbose?: boolean }) {
    const viewResult = await dependencyViewService.get(input.projectId, input.viewId);
    if (!viewResult.success) {
      return viewResult;
    }

    try {
      const view = viewResult.data;
      const positions = await computeDependencyViewLayout(
        view.nodes,
        view.edges,
        DEFAULT_DEPENDENCY_VIEW_LAYOUT_CONFIG,
        input.direction ?? DEFAULT_DEPENDENCY_VIEW_LAYOUT_DIRECTION
      );
      const nodes = view.nodes.map((node) => ({
        taskId: node.taskId,
        x: positions[node.taskId]?.x ?? node.x,
        y: positions[node.taskId]?.y ?? node.y,
      }));

      const result = await dependencyViewService.batchUpdateNodes(input.projectId, input.viewId, { nodes });
      if (!result.success) {
        return result;
      }

      return {
        success: true,
        data: input.verbose ? result.data.view : toDependencyViewMutationResult(result.data),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to layout dependency view',
      };
    }
  },
};

export const analyzeDependencyViewTool = {
  name: 'analyze_dependency_view',
  description: 'Analyze a dependency planning view and return topological layers, ready tasks, blocked tasks, roots, leaves, and isolated tasks.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    viewId: z.string().min(1, 'View ID is required'),
  }),
  async execute(input: { projectId: string; viewId: string }) {
    return await dependencyViewService.analyze(input.projectId, input.viewId);
  },
};
