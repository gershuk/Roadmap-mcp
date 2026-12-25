/**
 * Project storage document that aggregates everything stored per project
 */

import type { Graph } from './graph.js';
import type { Project } from './project.js';
import type { Tag } from './tag.js';
import type { Task } from './task.js';

export interface ProjectData {
  version: number;
  project: Project;
  tasks: Task[];
  tags: Tag[];
  graphs: Graph[];
}
