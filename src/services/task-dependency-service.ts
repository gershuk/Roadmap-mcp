import type { NextTaskBlocker, ProjectData, TaskDependencyReference, TaskDependencyState } from '../models/index.js';

/**
 * Build a ready/blocked index for the tasks of a project using its graphs.
 * A task is blocked when an edge points to it from a task that is not done yet.
 */
export function buildProjectDependencyIndex(projectData: ProjectData): Map<string, TaskDependencyState> {
  const taskById = new Map(projectData.tasks.map((task) => [task.id, task]));
  const blockedByTaskId = new Map<string, string[]>();

  for (const graph of projectData.graphs ?? []) {
    for (const edge of graph.edges) {
      const blocker = taskById.get(edge.fromTaskId);
      if (!blocker || blocker.status === 'done') {
        continue;
      }

      const blockers = blockedByTaskId.get(edge.toTaskId) ?? [];
      if (!blockers.includes(edge.fromTaskId)) {
        blockers.push(edge.fromTaskId);
      }
      blockedByTaskId.set(edge.toTaskId, blockers);
    }
  }

  const index = new Map<string, TaskDependencyState>();
  for (const task of projectData.tasks) {
    const blockedBy = blockedByTaskId.get(task.id) ?? [];
    index.set(task.id, {
      ready: task.status !== 'done' && blockedBy.length === 0,
      blockedBy,
    });
  }

  return index;
}

/**
 * Collect unfinished tasks that block the given task across every graph of its project
 */
export function collectTaskBlockers(projectData: ProjectData, taskId: string): NextTaskBlocker[] {
  const taskById = new Map(projectData.tasks.map((task) => [task.id, task]));
  const blockers: NextTaskBlocker[] = [];
  const seen = new Set<string>();

  for (const graph of projectData.graphs ?? []) {
    for (const edge of graph.edges) {
      if (edge.toTaskId !== taskId) {
        continue;
      }

      const blocker = taskById.get(edge.fromTaskId);
      if (!blocker || blocker.status === 'done') {
        continue;
      }

      const key = `${graph.id}:${edge.fromTaskId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      blockers.push({
        id: blocker.id,
        title: blocker.title,
        status: blocker.status,
        graphId: graph.id,
        graphName: graph.name,
        description: edge.description ?? null,
      });
    }
  }

  return blockers;
}

/**
 * Collect incoming and outgoing edges of a task across every graph
 */
export function collectTaskDependencies(
  projectData: {
    tasks: Array<{ id: string; title: string }>;
    graphs?: Array<{ id: string; name: string; edges: Array<{ fromTaskId: string; toTaskId: string; description?: string | null }> }>;
  },
  taskId: string
): { blockedBy: TaskDependencyReference[]; blocks: TaskDependencyReference[] } {
  const titleByTaskId = new Map(projectData.tasks.map((task) => [task.id, task.title]));
  const blockedBy: TaskDependencyReference[] = [];
  const blocks: TaskDependencyReference[] = [];

  for (const graph of projectData.graphs ?? []) {
    for (const edge of graph.edges) {
      const description = edge.description ?? null;
      if (edge.toTaskId === taskId) {
        blockedBy.push({
          graphId: graph.id,
          graphName: graph.name,
          taskId: edge.fromTaskId,
          title: titleByTaskId.get(edge.fromTaskId) ?? edge.fromTaskId,
          description,
        });
      }
      if (edge.fromTaskId === taskId) {
        blocks.push({
          graphId: graph.id,
          graphName: graph.name,
          taskId: edge.toTaskId,
          title: titleByTaskId.get(edge.toTaskId) ?? edge.toTaskId,
          description,
        });
      }
    }
  }

  return { blockedBy, blocks };
}

/**
 * Collect unique task IDs a task is blocked by and blocks, without descriptions
 */
export function collectTaskDependencyIds(
  projectData: { graphs?: Array<{ edges: Array<{ fromTaskId: string; toTaskId: string }> }> },
  taskId: string
): { blockedBy: string[]; blocks: string[] } {
  const blockedBy = new Set<string>();
  const blocks = new Set<string>();

  for (const graph of projectData.graphs ?? []) {
    for (const edge of graph.edges) {
      if (edge.toTaskId === taskId) {
        blockedBy.add(edge.fromTaskId);
      }
      if (edge.fromTaskId === taskId) {
        blocks.add(edge.toTaskId);
      }
    }
  }

  return { blockedBy: [...blockedBy], blocks: [...blocks] };
}
