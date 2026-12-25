/**
 * Service layer type definitions
 * Provides unified result types and data shapes
 */

import type { Task, Tag, TaskStatus, TaskPriority, Graph } from '../models/index.js';

// ============================================================================
// Result Types
// ============================================================================

/**
 * Error codes for service operations
 */
export type ErrorCode = 'NOT_FOUND' | 'VALIDATION_ERROR' | 'DUPLICATE_ERROR' | 'UNAUTHORIZED' | 'INTERNAL_ERROR';

/**
 * Service result type - discriminated union for success/failure
 */
export type ServiceResult<T> = { success: true; data: T } | { success: false; error: string; code: ErrorCode };

// ============================================================================
// Task Service Types
// ============================================================================

export interface CreateTaskData {
  title: string;
  description: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  tags?: string[];
  dueDate?: string | null;
  assignee?: string | null;
}

export interface UpdateTaskData {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  tags?: string[];
  dueDate?: string | null;
  assignee?: string | null;
}

export interface BatchUpdateTaskData {
  status?: TaskStatus;
  priority?: TaskPriority;
  tags?: string[];
  tagOperation?: 'add' | 'remove' | 'replace';
}

export interface BatchUpdateResult {
  updatedTasks: Task[];
  updatedCount: number;
  notFoundIds?: string[];
}

export interface CreateGraphData {
  name: string;
  description: string;
  dimension?: string | null;
}

export interface UpdateGraphData {
  name?: string;
  description?: string;
  dimension?: string | null;
}

export interface AddGraphNodeData {
  taskId: string;
  x?: number;
  y?: number;
  collapsed?: boolean;
  note?: string | null;
}

export interface UpdateGraphNodeData {
  x?: number;
  y?: number;
  collapsed?: boolean;
  note?: string | null;
}

export interface BatchUpdateGraphNodesData {
  nodes: Array<{
    taskId: string;
    x?: number;
    y?: number;
    collapsed?: boolean;
    note?: string | null;
  }>;
}

export interface AddGraphEdgeData {
  fromTaskId: string;
  toTaskId: string;
  description?: string | null;
}

export interface UpdateGraphEdgeData {
  fromTaskId?: string;
  toTaskId?: string;
  description?: string | null;
}

export interface GraphMutationChanges {
  addedNodeIds: string[];
  updatedNodeIds: string[];
  removedNodeIds: string[];
  addedEdgeIds: string[];
  updatedEdgeIds: string[];
  removedEdgeIds: string[];
}

export interface GraphMutationResult {
  graph: Graph;
  changes: GraphMutationChanges;
}

// ============================================================================
// Tag Service Types
// ============================================================================

export interface CreateTagData {
  name: string;
  color?: string;
  description?: string;
}

export interface UpdateTagData {
  name?: string;
  color?: string;
  description?: string;
}

export interface DeleteTagResult {
  deleted: true;
  tag: Tag;
  tasksUpdated: number;
}

export interface TasksByTagResult {
  tag: Tag;
  tasks: Task[];
  count: number;
}
