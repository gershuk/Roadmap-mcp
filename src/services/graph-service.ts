import { storage as defaultStorage, type ProjectStorage } from '../storage/index.js';
import type { Graph, GraphAnalysis, GraphEdge, GraphNode, ProjectData } from '../models/index.js';
import type {
  AddGraphEdgeData,
  AddGraphNodeData,
  BatchUpdateGraphNodesData,
  CreateGraphData,
  GraphMutationChanges,
  GraphMutationResult,
  ServiceResult,
  UpdateGraphEdgeData,
  UpdateGraphData,
  UpdateGraphNodeData,
} from './types.js';

function generateGraphId(): string {
  return `graph_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

function generateGraphEdgeId(): string {
  return `depedge_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

function getGraphs(projectData: ProjectData): Graph[] {
  if (!projectData.graphs) {
    projectData.graphs = [];
  }
  return projectData.graphs;
}

function findGraph(projectData: ProjectData, graphId: string): Graph | undefined {
  return getGraphs(projectData).find((graph) => graph.id === graphId);
}

function cloneGraph(graph: Graph): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node })),
    edges: graph.edges.map((edge) => ({ ...edge })),
  };
}

function applyNodeUpdate(node: GraphNode, data: UpdateGraphNodeData): void {
  if (data.x !== undefined) {
    node.x = data.x;
  }
  if (data.y !== undefined) {
    node.y = data.y;
  }
  if (data.collapsed !== undefined) {
    node.collapsed = data.collapsed;
  }
  if (data.note !== undefined) {
    node.note = data.note;
  }
}

function createMutationChanges(partial?: Partial<GraphMutationChanges>): GraphMutationChanges {
  return {
    addedNodeIds: partial?.addedNodeIds ?? [],
    updatedNodeIds: partial?.updatedNodeIds ?? [],
    removedNodeIds: partial?.removedNodeIds ?? [],
    addedEdgeIds: partial?.addedEdgeIds ?? [],
    updatedEdgeIds: partial?.updatedEdgeIds ?? [],
    removedEdgeIds: partial?.removedEdgeIds ?? [],
  };
}

function buildAdjacency(graph: Graph): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();

  for (const node of graph.nodes) {
    adjacency.set(node.taskId, []);
  }

  for (const edge of graph.edges) {
    const neighbors = adjacency.get(edge.fromTaskId);
    if (neighbors) {
      neighbors.push(edge.toTaskId);
    }
  }

  return adjacency;
}

function canReach(adjacency: Map<string, string[]>, startId: string, targetId: string): boolean {
  if (startId === targetId) {
    return true;
  }

  const visited = new Set<string>();
  const stack = [startId];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || visited.has(current)) {
      continue;
    }

    visited.add(current);
    const neighbors = adjacency.get(current) ?? [];
    for (const neighbor of neighbors) {
      if (neighbor === targetId) {
        return true;
      }
      if (!visited.has(neighbor)) {
        stack.push(neighbor);
      }
    }
  }

  return false;
}

function analyzeGraph(graph: Graph): GraphAnalysis {
  const nodeIds = graph.nodes.map((node) => node.taskId);
  const adjacency = buildAdjacency(graph);
  const indegree = new Map<string, number>(nodeIds.map((nodeId) => [nodeId, 0]));
  const outgoing = new Map<string, number>(nodeIds.map((nodeId) => [nodeId, 0]));

  for (const edge of graph.edges) {
    indegree.set(edge.toTaskId, (indegree.get(edge.toTaskId) ?? 0) + 1);
    outgoing.set(edge.fromTaskId, (outgoing.get(edge.fromTaskId) ?? 0) + 1);
  }

  const queue = nodeIds.filter((nodeId) => (indegree.get(nodeId) ?? 0) === 0);
  const indegreeCopy = new Map(indegree);
  const topologicalOrder: string[] = [];
  const layerByTask = new Map<string, number>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
      continue;
    }

    topologicalOrder.push(current);
    const currentLayer = layerByTask.get(current) ?? 0;
    const neighbors = adjacency.get(current) ?? [];

    for (const neighbor of neighbors) {
      layerByTask.set(neighbor, Math.max(layerByTask.get(neighbor) ?? 0, currentLayer + 1));
      const nextIndegree = (indegreeCopy.get(neighbor) ?? 0) - 1;
      indegreeCopy.set(neighbor, nextIndegree);
      if (nextIndegree === 0) {
        queue.push(neighbor);
      }
    }
  }

  const layers: string[][] = [];
  for (const nodeId of topologicalOrder) {
    const layerIndex = layerByTask.get(nodeId) ?? 0;
    if (!layers[layerIndex]) {
      layers[layerIndex] = [];
    }
    layers[layerIndex].push(nodeId);
  }

  return {
    graphId: graph.id,
    revision: graph.revision,
    topologicalOrder,
    layers,
    readyTaskIds: nodeIds.filter((nodeId) => (indegree.get(nodeId) ?? 0) === 0),
    blockedTaskIds: nodeIds.filter((nodeId) => (indegree.get(nodeId) ?? 0) > 0),
    roots: nodeIds.filter((nodeId) => (indegree.get(nodeId) ?? 0) === 0),
    leaves: nodeIds.filter((nodeId) => (outgoing.get(nodeId) ?? 0) === 0),
    isolatedTaskIds: nodeIds.filter((nodeId) => (indegree.get(nodeId) ?? 0) === 0 && (outgoing.get(nodeId) ?? 0) === 0),
  };
}

export class GraphService {
  private storage: ProjectStorage;

  constructor(storage: ProjectStorage = defaultStorage) {
    this.storage = storage;
  }

  async create(projectId: string, data: CreateGraphData): Promise<ServiceResult<Graph>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<Graph>>(projectId, async (projectData) => {
        const graphs = getGraphs(projectData);
        const name = data.name.trim();
        if (!name) {
          return {
            result: {
              success: false,
              error: 'Dependency graph name is required',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const now = new Date().toISOString();
        const graph: Graph = {
          id: generateGraphId(),
          projectId,
          name,
          description: data.description,
          dimension: data.dimension ?? null,
          createdAt: now,
          updatedAt: now,
          revision: 1,
          nodes: [],
          edges: [],
        };

        graphs.push(graph);
        projectData.project.updatedAt = now;

        return {
          result: { success: true, data: graph },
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
        error: error instanceof Error ? error.message : 'Failed to create graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async list(projectId: string): Promise<ServiceResult<Graph[]>> {
    try {
      const projectData = await this.storage.readProject(projectId);
      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      return { success: true, data: getGraphs(projectData).map(cloneGraph) };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list graphs',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async get(projectId: string, graphId: string): Promise<ServiceResult<Graph>> {
    try {
      const projectData = await this.storage.readProject(projectId);
      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      const graph = findGraph(projectData, graphId);
      if (!graph) {
        return {
          success: false,
          error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
          code: 'NOT_FOUND',
        };
      }

      return { success: true, data: cloneGraph(graph) };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async update(projectId: string, graphId: string, data: UpdateGraphData): Promise<ServiceResult<Graph>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<Graph>>(projectId, async (projectData) => {
        if (Object.keys(data).length === 0) {
          return {
            result: {
              success: false,
              error: 'At least one field to update is required',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        if (data.name !== undefined && !data.name.trim()) {
          return {
            result: {
              success: false,
              error: 'Dependency graph name cannot be empty',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const now = new Date().toISOString();
        graph.name = data.name?.trim() ?? graph.name;
        if (data.description !== undefined) {
          graph.description = data.description;
        }
        if (data.dimension !== undefined) {
          graph.dimension = data.dimension;
        }
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: { success: true, data: cloneGraph(graph) },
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
        error: error instanceof Error ? error.message : 'Failed to update graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async delete(projectId: string, graphId: string): Promise<ServiceResult<void>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<void>>(projectId, async (projectData) => {
        const graphs = getGraphs(projectData);
        const graphIndex = graphs.findIndex((graph) => graph.id === graphId);
        if (graphIndex === -1) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        graphs.splice(graphIndex, 1);
        projectData.project.updatedAt = new Date().toISOString();

        return {
          result: { success: true, data: undefined },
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
        error: error instanceof Error ? error.message : 'Failed to delete graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async addNode(projectId: string, graphId: string, data: AddGraphNodeData): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        const task = projectData.tasks.find((item) => item.id === data.taskId);
        if (!task) {
          return {
            result: {
              success: false,
              error: `Task with ID '${data.taskId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        if (graph.nodes.some((node) => node.taskId === data.taskId)) {
          return {
            result: {
              success: false,
              error: `Task '${data.taskId}' is already in graph '${graphId}'`,
              code: 'DUPLICATE_ERROR',
            },
            shouldSave: false,
          };
        }

        const node: GraphNode = {
          taskId: data.taskId,
          x: data.x ?? 0,
          y: data.y ?? 0,
          collapsed: data.collapsed ?? false,
          note: data.note ?? null,
        };

        const now = new Date().toISOString();
        graph.nodes.push(node);
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({ addedNodeIds: [data.taskId] }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to add task to graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async updateNode(
    projectId: string,
    graphId: string,
    taskId: string,
    data: UpdateGraphNodeData
  ): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        if (Object.keys(data).length === 0) {
          return {
            result: {
              success: false,
              error: 'At least one node field to update is required',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        const node = graph.nodes.find((item) => item.taskId === taskId);
        if (!node) {
          return {
            result: {
              success: false,
              error: `Task '${taskId}' is not present in graph '${graphId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        applyNodeUpdate(node, data);

        const now = new Date().toISOString();
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({ updatedNodeIds: [taskId] }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to update graph node',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async batchUpdateNodes(projectId: string, graphId: string, data: BatchUpdateGraphNodesData): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        if (data.nodes.length === 0) {
          return {
            result: {
              success: false,
              error: 'At least one node update is required',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        for (const nodeUpdate of data.nodes) {
          const node = graph.nodes.find((item) => item.taskId === nodeUpdate.taskId);
          if (!node) {
            return {
              result: {
                success: false,
                error: `Task '${nodeUpdate.taskId}' is not present in graph '${graphId}'`,
                code: 'NOT_FOUND',
              },
              shouldSave: false,
            };
          }

          applyNodeUpdate(node, nodeUpdate);
        }

        const now = new Date().toISOString();
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({
                updatedNodeIds: [...new Set(data.nodes.map((node) => node.taskId))],
              }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to batch update graph nodes',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async removeNode(projectId: string, graphId: string, taskId: string): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        const nodeIndex = graph.nodes.findIndex((node) => node.taskId === taskId);
        if (nodeIndex === -1) {
          return {
            result: {
              success: false,
              error: `Task '${taskId}' is not present in graph '${graphId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        graph.nodes.splice(nodeIndex, 1);
        const removedEdgeIds = graph.edges.filter((edge) => edge.fromTaskId === taskId || edge.toTaskId === taskId).map((edge) => edge.id);
        graph.edges = graph.edges.filter((edge) => edge.fromTaskId !== taskId && edge.toTaskId !== taskId);

        const now = new Date().toISOString();
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({
                removedNodeIds: [taskId],
                removedEdgeIds,
              }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to remove task from graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async addEdge(projectId: string, graphId: string, data: AddGraphEdgeData): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        if (data.fromTaskId === data.toTaskId) {
          return {
            result: {
              success: false,
              error: 'A task cannot depend on itself',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const nodeIds = new Set(graph.nodes.map((node) => node.taskId));
        if (!nodeIds.has(data.fromTaskId) || !nodeIds.has(data.toTaskId)) {
          return {
            result: {
              success: false,
              error: 'Both tasks must be present in the graph before connecting them',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const duplicateEdge = graph.edges.find((edge) => edge.fromTaskId === data.fromTaskId && edge.toTaskId === data.toTaskId);
        if (duplicateEdge) {
          return {
            result: {
              success: false,
              error: 'That dependency already exists in the graph',
              code: 'DUPLICATE_ERROR',
            },
            shouldSave: false,
          };
        }

        const adjacency = buildAdjacency(graph);
        if (canReach(adjacency, data.toTaskId, data.fromTaskId)) {
          return {
            result: {
              success: false,
              error: 'Adding this dependency would create a cycle',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const now = new Date().toISOString();
        const edge: GraphEdge = {
          id: generateGraphEdgeId(),
          fromTaskId: data.fromTaskId,
          toTaskId: data.toTaskId,
          kind: 'hard',
          description: data.description ?? null,
          createdAt: now,
        };

        graph.edges.push(edge);
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({ addedEdgeIds: [edge.id] }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to add dependency edge',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async updateEdge(
    projectId: string,
    graphId: string,
    edgeId: string,
    data: UpdateGraphEdgeData
  ): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        if (Object.keys(data).length === 0) {
          return {
            result: {
              success: false,
              error: 'At least one edge field to update is required',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        const edge = graph.edges.find((item) => item.id === edgeId);
        if (!edge) {
          return {
            result: {
              success: false,
              error: `Dependency edge with ID '${edgeId}' not found in graph '${graphId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        const nextFromTaskId = data.fromTaskId ?? edge.fromTaskId;
        const nextToTaskId = data.toTaskId ?? edge.toTaskId;

        if (nextFromTaskId === nextToTaskId) {
          return {
            result: {
              success: false,
              error: 'A task cannot depend on itself',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const nodeIds = new Set(graph.nodes.map((node) => node.taskId));
        if (!nodeIds.has(nextFromTaskId) || !nodeIds.has(nextToTaskId)) {
          return {
            result: {
              success: false,
              error: 'Both tasks must be present in the graph before updating an edge',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        const duplicateEdge = graph.edges.find(
          (item) => item.id !== edgeId && item.fromTaskId === nextFromTaskId && item.toTaskId === nextToTaskId
        );
        if (duplicateEdge) {
          return {
            result: {
              success: false,
              error: 'That dependency already exists in the graph',
              code: 'DUPLICATE_ERROR',
            },
            shouldSave: false,
          };
        }

        const adjacency = buildAdjacency({
          ...graph,
          edges: graph.edges.filter((item) => item.id !== edgeId).map((item) => ({ ...item })),
        });
        if (canReach(adjacency, nextToTaskId, nextFromTaskId)) {
          return {
            result: {
              success: false,
              error: 'Updating this dependency would create a cycle',
              code: 'VALIDATION_ERROR',
            },
            shouldSave: false,
          };
        }

        edge.fromTaskId = nextFromTaskId;
        edge.toTaskId = nextToTaskId;
        if (data.description !== undefined) {
          edge.description = data.description;
        }

        const now = new Date().toISOString();
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({ updatedEdgeIds: [edgeId] }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to update dependency edge',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async removeEdge(projectId: string, graphId: string, edgeId: string): Promise<ServiceResult<GraphMutationResult>> {
    try {
      const result = await this.storage.mutateProject<ServiceResult<GraphMutationResult>>(projectId, async (projectData) => {
        const graph = findGraph(projectData, graphId);
        if (!graph) {
          return {
            result: {
              success: false,
              error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        const edgeIndex = graph.edges.findIndex((edge) => edge.id === edgeId);
        if (edgeIndex === -1) {
          return {
            result: {
              success: false,
              error: `Dependency edge with ID '${edgeId}' not found in graph '${graphId}'`,
              code: 'NOT_FOUND',
            },
            shouldSave: false,
          };
        }

        graph.edges.splice(edgeIndex, 1);
        const now = new Date().toISOString();
        graph.updatedAt = now;
        graph.revision += 1;
        projectData.project.updatedAt = now;

        return {
          result: {
            success: true,
            data: {
              graph: cloneGraph(graph),
              changes: createMutationChanges({ removedEdgeIds: [edgeId] }),
            },
          },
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
        error: error instanceof Error ? error.message : 'Failed to remove dependency edge',
        code: 'INTERNAL_ERROR',
      };
    }
  }

  async analyze(projectId: string, graphId: string): Promise<ServiceResult<GraphAnalysis>> {
    try {
      const projectData = await this.storage.readProject(projectId);
      if (!projectData) {
        return {
          success: false,
          error: `Project with ID '${projectId}' not found`,
          code: 'NOT_FOUND',
        };
      }

      const graph = findGraph(projectData, graphId);
      if (!graph) {
        return {
          success: false,
          error: `Dependency graph with ID '${graphId}' not found in project '${projectId}'`,
          code: 'NOT_FOUND',
        };
      }

      return {
        success: true,
        data: analyzeGraph(graph),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to analyze graph',
        code: 'INTERNAL_ERROR',
      };
    }
  }
}
