/**
 * Next-task recommendation types
 */

export interface NextTaskBlocker {
  id: string;
  title: string;
  status: 'todo' | 'in-progress' | 'review' | 'done';
  graphId: string;
  graphName: string;
  description: string | null;
}

export interface NextTaskEntry {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  summary?: string;
  status: 'todo' | 'in-progress' | 'review' | 'done';
  priority: 'low' | 'medium' | 'high' | 'critical';
  dueDate: string | null;
  assignee: string | null;
  tags: string[];
  ready: boolean;
  blockedBy: NextTaskBlocker[];
}

export interface NextTaskCounts {
  ready: number;
  blocked: number;
  considered: number;
}

export interface NextTaskResult {
  tasks: NextTaskEntry[];
  counts: NextTaskCounts;
  analyzedProjects: number;
}
