/**
 * Project template entity and lookup types
 */

export type ProjectTemplatePriority = 'low' | 'medium' | 'high' | 'critical';

export interface ProjectTemplateTask {
  title: string;
  description: string;
  priority?: ProjectTemplatePriority;
  tags?: string[];
  estimatedHours?: number;
}

export interface ProjectTemplateMetadata {
  name: string;
  description: string;
  projectType: string;
  tasks: ProjectTemplateTask[];
  tags: Array<{ name: string; color: string }>;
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
