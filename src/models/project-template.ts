/**
 * Project template entity and lookup types
 */

import type { ProjectType } from './project.js';
import type { Tag } from './tag.js';
import type { TaskPriority } from './task.js';

export interface ProjectTemplateTask {
  title: string;
  description: string;
  priority?: TaskPriority;
  tags?: string[];
  estimatedHours?: number;
}

export interface ProjectTemplateMetadata {
  name: string;
  description: string;
  projectType: ProjectType;
  tasks: ProjectTemplateTask[];
  tags: Array<Pick<Tag, 'name' | 'color'>>;
}

export interface ProjectTemplatePreview extends ProjectTemplateMetadata {
  source: 'builtin' | 'user';
}

export interface LoadedProjectTemplate {
  name: string;
  source: 'builtin' | 'user';
  template: ProjectTemplateMetadata;
}

export interface SavedProjectTemplate {
  name: string;
  file: string;
}
