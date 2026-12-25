/**
 * Graph entities and analysis result
 */

export interface GraphNode {
  taskId: string;
  x: number;
  y: number;
  collapsed: boolean;
  note: string | null;
}

export interface GraphEdge {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  kind: 'hard';
  description?: string | null;
  createdAt: string; // ISO 8601 datetime string
}

export interface Graph {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  createdAt: string; // ISO 8601 datetime string
  updatedAt: string; // ISO 8601 datetime string
  revision: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphAnalysis {
  graphId: string;
  revision: number;
  topologicalOrder: string[];
  layers: string[][];
  readyTaskIds: string[];
  blockedTaskIds: string[];
  roots: string[];
  leaves: string[];
  isolatedTaskIds: string[];
}
