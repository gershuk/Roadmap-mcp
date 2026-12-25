/**
 * Task template entity and input types
 */

export type TaskTemplatePriority = 'low' | 'medium' | 'high' | 'critical';

export interface TaskTemplate {
  name: string;
  title: string;
  description: string;
  priority: TaskTemplatePriority;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTaskTemplateInput {
  name: string;
  description: string;
  title?: string;
  priority?: TaskTemplatePriority;
}
