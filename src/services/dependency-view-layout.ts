import ELK, { type ElkExtendedEdge, type ElkNode, type LayoutOptions } from 'elkjs/lib/elk.bundled.js';

import type { DependencyViewEdge, DependencyViewNode } from '../models/index.js';

export type DependencyViewLayoutDirection = 'horizontal' | 'vertical';

export interface DependencyViewLayoutConfig {
  nodeWidth: number;
  nodeHeight: number;
  layerXGap: number;
  nodeGap: number;
}

export const DEFAULT_DEPENDENCY_VIEW_LAYOUT_CONFIG: DependencyViewLayoutConfig = {
  nodeWidth: 276,
  nodeHeight: 144,
  layerXGap: 88,
  nodeGap: 48,
};

export const DEFAULT_DEPENDENCY_VIEW_LAYOUT_DIRECTION: DependencyViewLayoutDirection = 'horizontal';

const elk = new ELK();

function buildLayoutOptions(
  config: DependencyViewLayoutConfig,
  direction: DependencyViewLayoutDirection
): LayoutOptions {
  const nodeGap = Math.max(config.nodeGap, 32);

  return {
    'elk.algorithm': 'layered',
    'elk.direction': direction === 'vertical' ? 'DOWN' : 'RIGHT',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.separateConnectedComponents': 'false',
    'elk.layered.spacing.nodeNodeBetweenLayers': String(Math.max(config.layerXGap, 48)),
    'elk.spacing.nodeNode': String(nodeGap),
    'elk.spacing.componentComponent': String(nodeGap),
    'elk.spacing.edgeEdge': '12',
    'elk.spacing.edgeNode': '14',
    'elk.layered.spacing.edgeNodeBetweenLayers': '14',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    'elk.layered.nodePlacement.favorStraightEdges': 'true',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.unnecessaryBendpoints': 'true',
    'elk.layered.highDegreeNodes.treatment': 'true',
    'elk.layered.highDegreeNodes.threshold': '6',
  };
}

/**
 * Compute the automatic layout for the nodes of a dependency view.
 * Mirrors the layout used by the web workspace so agent and UI produce the same graph.
 */
export async function computeDependencyViewLayout(
  nodes: DependencyViewNode[],
  edges: DependencyViewEdge[],
  config: DependencyViewLayoutConfig = DEFAULT_DEPENDENCY_VIEW_LAYOUT_CONFIG,
  direction: DependencyViewLayoutDirection = DEFAULT_DEPENDENCY_VIEW_LAYOUT_DIRECTION
): Promise<Record<string, { x: number; y: number }>> {
  if (nodes.length === 0) {
    return {};
  }

  const nodeIds = new Set(nodes.map((node) => node.taskId));
  const elkNodes: ElkNode[] = nodes.map((node) => ({
    id: node.taskId,
    width: config.nodeWidth,
    height: config.nodeHeight,
  }));
  const elkEdges: ElkExtendedEdge[] = edges
    .filter((edge) => nodeIds.has(edge.fromTaskId) && nodeIds.has(edge.toTaskId))
    .map((edge) => ({
      id: edge.id,
      sources: [edge.fromTaskId],
      targets: [edge.toTaskId],
    }));

  const layoutedGraph = await elk.layout({
    id: 'dependency-view-root',
    layoutOptions: buildLayoutOptions(config, direction),
    children: elkNodes,
    edges: elkEdges,
  });

  const positions: Record<string, { x: number; y: number }> = {};
  for (const child of layoutedGraph.children ?? []) {
    if (child.x === undefined || child.y === undefined) {
      continue;
    }
    positions[child.id] = {
      x: Math.max(1, Math.round(child.x)),
      y: Math.max(1, Math.round(child.y)),
    };
  }

  return positions;
}
