/**
 * Project storage document that aggregates everything stored per project
 */

import type { DependencyView } from './dependency-view.js';
import type { Project } from './project.js';
import type { Tag } from './tag.js';
import type { Task } from './task.js';

export interface ProjectData {
  version: number;
  project: Project;
  tasks: Task[];
  tags: Tag[];
  dependencyViews: DependencyView[];
}
