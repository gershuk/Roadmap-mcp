import type { Graph } from '../../../models/index.js';

export type GraphSummary = Pick<Graph, 'id' | 'name' | 'description' | 'dimension' | 'revision'> & {
  nodeCount?: number;
};
