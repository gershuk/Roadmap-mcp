import { z } from 'zod';

import type { Graph, Task, TaskSummary } from '../../models/index.js';
import type { GraphMutationChanges, GraphMutationResult } from '../../services/types.js';
import {
  GraphService,
  ProjectService,
  TaskService,
  computeGraphLayout,
  DEFAULT_GRAPH_LAYOUT_CONFIG,
  DEFAULT_GRAPH_LAYOUT_DIRECTION,
} from '../../services/index.js';

const graphService = new GraphService();

async function readProjectData(projectId: string) {
  const result = await ProjectService.get(projectId);
  return result.success ? result.data : null;
}

function toGraphSummary(graph: {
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
    id: graph.id,
    projectId: graph.projectId,
    name: graph.name,
    description: graph.description,
    dimension: graph.dimension,
    revision: graph.revision,
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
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

function toAgentGraph(
  graph: Graph,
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
    ...toGraphSummary(graph),
    nodes: graph.nodes.flatMap((node) => {
      const task = tasksById.get(node.taskId);
      if (!task) {
        return [];
      }

      return [
        {
          taskId: node.taskId,
          task: toTaskSummary(task),
        },
      ];
    }),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      fromTaskId: edge.fromTaskId,
      toTaskId: edge.toTaskId,
    })),
  };
}

function toGraphMutationResult(mutation: GraphMutationResult): {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  revision: number;
  nodeCount: number;
  edgeCount: number;
  changes: GraphMutationChanges;
} {
  return {
    ...toGraphSummary(mutation.graph),
    changes: mutation.changes,
  };
}

const NullableString = z.string().nullable();

export const createGraphTool = {
  name: 'create_graph',
  description: 'Create a graph inside a project. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    name: z.string().min(1, 'Graph name is required'),
    description: z.string().default(''),
    dimension: NullableString.optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; name: string; description: string; dimension?: string | null; verbose?: boolean }) {
    const result = await graphService.create(input.projectId, input);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data : toGraphSummary(result.data),
    };
  },
};

export const listGraphsTool = {
  name: 'list_graphs',
  description:
    'List graphs in a project. Returns summaries by default; set includeTasks=true for Agent-friendly task snapshots or verbose=true for raw node and edge data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    includeTasks: z.boolean().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; includeTasks?: boolean; verbose?: boolean }) {
    const result = await graphService.list(input.projectId);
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
      const projectData = await readProjectData(input.projectId);
      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${input.projectId}' not found`,
          code: 'NOT_FOUND' as const,
        };
      }

      return {
        success: true,
        data: result.data.map((graph) => toAgentGraph(graph, projectData.tasks)),
      };
    }

    return {
      success: true,
      data: result.data.map(toGraphSummary),
    };
  },
};

export const getGraphTool = {
  name: 'get_graph',
  description:
    'Get a graph by project ID and graph ID. Returns Agent-friendly task snapshots by default; set verbose=true for raw node and edge data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; graphId: string; verbose?: boolean }) {
    const result = await graphService.get(input.projectId, input.graphId);
    if (!result.success) {
      return result;
    }

    if (input.verbose) {
      return {
        success: true,
        data: result.data,
      };
    }

    const projectData = await readProjectData(input.projectId);
    if (!projectData) {
      return {
        success: false,
        error: `Project with ID '${input.projectId}' not found`,
        code: 'NOT_FOUND' as const,
      };
    }

    return {
      success: true,
      data: toAgentGraph(result.data, projectData.tasks),
    };
  },
};

export const updateGraphTool = {
  name: 'update_graph',
  description: 'Update graph metadata. Returns summary by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    dimension: NullableString.optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    graphId: string;
    name?: string;
    description?: string;
    dimension?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, graphId, verbose, ...updateData } = input;
    const result = await graphService.update(projectId, graphId, updateData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data : toGraphSummary(result.data),
    };
  },
};

export const deleteGraphTool = {
  name: 'delete_graph',
  description: 'Delete a graph by project ID and graph ID',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
  }),
  async execute(input: { projectId: string; graphId: string }) {
    const result = await graphService.delete(input.projectId, input.graphId);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: { deleted: true },
    };
  },
};

export const addTaskTool = {
  name: 'add_task',
  description: 'Add an existing task into a graph. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    x: z.number().optional(),
    y: z.number().optional(),
    collapsed: z.boolean().optional(),
    note: NullableString.optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    graphId: string;
    taskId: string;
    x?: number;
    y?: number;
    collapsed?: boolean;
    note?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, graphId, verbose, ...nodeData } = input;
    const result = await graphService.addNode(projectId, graphId, nodeData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.graph : toGraphMutationResult(result.data),
    };
  },
};

export const updateGraphNodeTool = {
  name: 'update_graph_node',
  description:
    'Update a task node inside a graph: layout (x, y), collapsed, note, and the task fields priority and tags (existing tag IDs from the same project) that are shown on the node. Pass at least one field. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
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
    graphId: string;
    taskId: string;
    x?: number;
    y?: number;
    collapsed?: boolean;
    note?: string | null;
    priority?: 'low' | 'medium' | 'high' | 'critical';
    tags?: string[];
    verbose?: boolean;
  }) {
    const { projectId, graphId, taskId, verbose, priority, tags, ...nodeData } = input;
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
      const graphResult = await graphService.get(projectId, graphId);
      if (!graphResult.success) {
        return graphResult;
      }

      return {
        success: true,
        data: verbose
          ? graphResult.data
          : {
              id: graphResult.data.id,
              projectId: graphResult.data.projectId,
              taskId,
              task: updatedTask ? toTaskSummary(updatedTask) : null,
            },
      };
    }

    const result = await graphService.updateNode(projectId, graphId, taskId, nodeData);
    if (!result.success) {
      return result;
    }

    const baseData = verbose ? result.data.graph : toGraphMutationResult(result.data);
    return {
      success: true,
      data: updatedTask && !verbose ? { ...baseData, task: toTaskSummary(updatedTask) } : baseData,
    };
  },
};

export const batchUpdateGraphNodesTool = {
  name: 'batch_update_graph_nodes',
  description:
    'Update multiple task nodes inside a graph: layout (x, y), collapsed, note, and the task fields priority and tags (existing tag IDs from the same project) shown on each node. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    nodes: z
      .array(
        z.object({
          taskId: z.string().min(1, 'Task ID is required'),
          x: z.number().optional(),
          y: z.number().optional(),
          collapsed: z.boolean().optional(),
          note: NullableString.optional(),
          priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
          tags: z.array(z.string()).optional(),
        })
      )
      .min(1, 'At least one node update is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    graphId: string;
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
    const { projectId, graphId, verbose, nodes } = input;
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
      const graphResult = await graphService.get(projectId, graphId);
      if (!graphResult.success) {
        return graphResult;
      }

      return {
        success: true,
        data: verbose ? graphResult.data : toGraphSummary(graphResult.data),
      };
    }

    const result = await graphService.batchUpdateNodes(projectId, graphId, { nodes: nodeUpdates });
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.graph : toGraphMutationResult(result.data),
    };
  },
};

export const removeTaskTool = {
  name: 'remove_task',
  description:
    'Remove a task node from a graph. Connected edges are removed too. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    taskId: z.string().min(1, 'Task ID is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; graphId: string; taskId: string; verbose?: boolean }) {
    const result = await graphService.removeNode(input.projectId, input.graphId, input.taskId);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data.graph : toGraphMutationResult(result.data),
    };
  },
};

export const addGraphEdgeTool = {
  name: 'add_graph_edge',
  description:
    'Create a dependency edge between two tasks already present in a graph. The description explains why the dependency exists. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    fromTaskId: z.string().min(1, 'Source task ID is required'),
    toTaskId: z.string().min(1, 'Target task ID is required'),
    description: z.string().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    graphId: string;
    fromTaskId: string;
    toTaskId: string;
    description?: string;
    verbose?: boolean;
  }) {
    const { projectId, graphId, verbose, ...edgeData } = input;
    const result = await graphService.addEdge(projectId, graphId, edgeData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.graph : toGraphMutationResult(result.data),
    };
  },
};

export const removeEdgeTool = {
  name: 'remove_edge',
  description: 'Remove a dependency edge from a graph. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    edgeId: z.string().min(1, 'Edge ID is required'),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; graphId: string; edgeId: string; verbose?: boolean }) {
    const result = await graphService.removeEdge(input.projectId, input.graphId, input.edgeId);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: input.verbose ? result.data.graph : toGraphMutationResult(result.data),
    };
  },
};

export const updateGraphEdgeTool = {
  name: 'update_graph_edge',
  description:
    'Update the direction or the description of a dependency edge inside a graph. Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    edgeId: z.string().min(1, 'Edge ID is required'),
    fromTaskId: z.string().min(1).optional(),
    toTaskId: z.string().min(1).optional(),
    description: z.string().nullable().optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: {
    projectId: string;
    graphId: string;
    edgeId: string;
    fromTaskId?: string;
    toTaskId?: string;
    description?: string | null;
    verbose?: boolean;
  }) {
    const { projectId, graphId, edgeId, verbose, ...edgeData } = input;
    const result = await graphService.updateEdge(projectId, graphId, edgeId, edgeData);
    if (!result.success) {
      return result;
    }

    return {
      success: true,
      data: verbose ? result.data.graph : toGraphMutationResult(result.data),
    };
  },
};

export const layoutGraphTool = {
  name: 'layout_graph',
  description:
    'Recompute the automatic node layout (layered) for a graph and persist the new x/y coordinates of every node. Choose the layered direction (horizontal layers left to right by default, or vertical layers top to bottom). Returns summary plus changed ids by default; set verbose=true for full data.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
    direction: z.enum(['horizontal', 'vertical']).optional(),
    verbose: z.boolean().optional(),
  }),
  async execute(input: { projectId: string; graphId: string; direction?: 'horizontal' | 'vertical'; verbose?: boolean }) {
    const graphResult = await graphService.get(input.projectId, input.graphId);
    if (!graphResult.success) {
      return graphResult;
    }

    try {
      const graph = graphResult.data;
      const positions = await computeGraphLayout(
        graph.nodes,
        graph.edges,
        DEFAULT_GRAPH_LAYOUT_CONFIG,
        input.direction ?? DEFAULT_GRAPH_LAYOUT_DIRECTION
      );
      const nodes = graph.nodes.map((node) => ({
        taskId: node.taskId,
        x: positions[node.taskId]?.x ?? node.x,
        y: positions[node.taskId]?.y ?? node.y,
      }));

      const result = await graphService.batchUpdateNodes(input.projectId, input.graphId, { nodes });
      if (!result.success) {
        return result;
      }

      return {
        success: true,
        data: input.verbose ? result.data.graph : toGraphMutationResult(result.data),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to layout graph',
      };
    }
  },
};

export const analyzeGraphTool = {
  name: 'analyze_graph',
  description: 'Analyze a graph and return topological layers, ready tasks, blocked tasks, roots, leaves, and isolated tasks.',
  inputSchema: z.object({
    projectId: z.string().min(1, 'Project ID is required'),
    graphId: z.string().min(1, 'Graph ID is required'),
  }),
  async execute(input: { projectId: string; graphId: string }) {
    return await graphService.analyze(input.projectId, input.graphId);
  },
};
