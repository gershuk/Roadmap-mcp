/**
 * Dependency view (planning graph) entities and analysis result
 */

export interface DependencyViewNode {
  taskId: string;
  x: number;
  y: number;
  collapsed: boolean;
  note: string | null;
}

export interface DependencyViewEdge {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  kind: 'hard';
  description?: string | null;
  createdAt: string; // ISO 8601 datetime string
}

export interface DependencyView {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dimension: string | null;
  createdAt: string; // ISO 8601 datetime string
  updatedAt: string; // ISO 8601 datetime string
  revision: number;
  nodes: DependencyViewNode[];
  edges: DependencyViewEdge[];
}

export interface DependencyViewAnalysis {
  viewId: string;
  revision: number;
  topologicalOrder: string[];
  layers: string[][];
  readyTaskIds: string[];
  blockedTaskIds: string[];
  roots: string[];
  leaves: string[];
  isolatedTaskIds: string[];
}
