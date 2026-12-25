import ElkConstructor from 'elkjs/lib/elk.bundled.js';
import type { ELK, ElkExtendedEdge, ElkNode, LayoutOptions } from 'elkjs/lib/elk-api.js';

export type { ELK, ElkExtendedEdge, ElkNode, LayoutOptions };

const ElkBundled = ElkConstructor as unknown as new () => ELK;

export function createElk(): ELK {
  return new ElkBundled();
}
