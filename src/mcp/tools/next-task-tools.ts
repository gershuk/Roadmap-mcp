import { z } from 'zod';

import { NextTaskService } from '../../services/index.js';

export const getNextTasksTool = {
  name: 'get_next_tasks',
  description:
    'Recommend the next tasks to work on, taking dependencies into account. A task is ready when no unfinished task blocks it in the project graphs; blocked tasks are skipped unless includeBlocked=true. Todo and in-progress tasks are considered and ready tasks are ranked by priority, then due date. Without projectId the active projects are analyzed.',
  inputSchema: z.object({
    projectId: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(20).default(3),
    includeBlocked: z.boolean().optional(),
    assignee: z.string().optional(),
  }),
  async execute(input: { projectId?: string; limit?: number; includeBlocked?: boolean; assignee?: string }) {
    return NextTaskService.getNextTasks(input);
  },
};
