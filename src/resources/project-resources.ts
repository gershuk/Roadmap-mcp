import type {
  Resource,
  ResourceTemplate,
  TextResourceContents,
} from '@modelcontextprotocol/sdk/types.js';
import { ProjectTemplateService, TaskTemplateService } from '../services/index.js';
import { storage } from '../storage/index.js';

/**
 * Static resources that can be read without any arguments
 */
export const staticResources: Resource[] = [
  {
    uri: 'roadmap://projects',
    name: 'Project List',
    mimeType: 'application/json',
    description: 'Returns a list of all projects with basic metadata',
  },
  {
    uri: 'roadmap://project-templates',
    name: 'Project Templates',
    mimeType: 'application/json',
    description: 'Returns built-in and user project templates with task and tag counts',
  },
  {
    uri: 'roadmap://task-templates',
    name: 'Task Templates',
    mimeType: 'application/json',
    description: 'Returns built-in and user task templates including their markdown bodies',
  },
];

/**
 * Resource templates for roadmap projects. Clients that support resource
 * templates substitute the placeholders to read a concrete resource.
 */
export const projectResourceTemplates: ResourceTemplate[] = [
  {
    uriTemplate: 'roadmap://project/{projectId}',
    name: 'Project Details',
    mimeType: 'application/json',
    description: 'Returns detailed information about a specific project including tasks, tags and dependency view summaries',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/tasks',
    name: 'Project Tasks',
    mimeType: 'application/json',
    description: 'Returns all tasks for a specific project, grouped by status',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/progress',
    name: 'Project Progress',
    mimeType: 'application/json',
    description: 'Returns progress statistics for a specific project',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/dependency-views',
    name: 'Project Dependency Views',
    mimeType: 'application/json',
    description: 'Returns the dependency views (planning graphs) of a project with node and edge counts',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/tasks-full',
    name: 'Project Tasks With Content',
    mimeType: 'application/json',
    description: 'Returns all tasks of a project with metadata and their markdown description bodies',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/tasks/{taskId}',
    name: 'Task File',
    mimeType: 'text/markdown',
    description: 'Returns the markdown description file of a task as plain text',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/tasks/{taskId}/meta',
    name: 'Task Metadata',
    mimeType: 'application/json',
    description: 'Returns the full state of a task: status, priority, tags, dates, assignee and the description file path',
  },
  {
    uriTemplate: 'roadmap://project/{projectId}/dependency-views/{viewId}',
    name: 'Dependency View Details',
    mimeType: 'application/json',
    description: 'Returns a single dependency view with its nodes, edges and edge descriptions',
  },
  {
    uriTemplate: 'roadmap://project-templates/{templateName}',
    name: 'Project Template Details',
    mimeType: 'application/json',
    description: 'Returns one project template with its tasks, tags, priorities and estimated hours',
  },
  {
    uriTemplate: 'roadmap://task-templates/{name}',
    name: 'Task Template Details',
    mimeType: 'application/json',
    description: 'Returns one reusable task template including its markdown body',
  },
];

/**
 * Resource URI patterns for matching
 */
const RESOURCE_PATTERNS = {
  projectList: /^roadmap:\/\/projects$/,
  projectTemplates: /^roadmap:\/\/project-templates$/,
  taskTemplates: /^roadmap:\/\/task-templates$/,
  projectDetails: /^roadmap:\/\/project\/([^/]+)$/,
  projectTasks: /^roadmap:\/\/project\/([^/]+)\/tasks$/,
  projectProgress: /^roadmap:\/\/project\/([^/]+)\/progress$/,
  projectDependencyViews: /^roadmap:\/\/project\/([^/]+)\/dependency-views$/,
  projectDependencyView: /^roadmap:\/\/project\/([^/]+)\/dependency-views\/([^/]+)$/,
  projectTasksFull: /^roadmap:\/\/project\/([^/]+)\/tasks-full$/,
  projectTaskMeta: /^roadmap:\/\/project\/([^/]+)\/tasks\/([^/]+)\/meta$/,
  projectTaskFile: /^roadmap:\/\/project\/([^/]+)\/tasks\/([^/]+)$/,
  projectTemplateDetail: /^roadmap:\/\/project-templates\/([^/]+)$/,
  taskTemplateDetail: /^roadmap:\/\/task-templates\/([^/]+)$/,
};

/**
 * Handle resource requests
 * @param uri - The resource URI
 * @returns Resource contents or null if not found
 */
export async function handleResourceRequest(
  uri: string
): Promise<TextResourceContents | null> {
  // Project List: roadmap://projects
  if (RESOURCE_PATTERNS.projectList.test(uri)) {
    return await getProjectListResource(uri);
  }

  // Project Templates: roadmap://project-templates
  if (RESOURCE_PATTERNS.projectTemplates.test(uri)) {
    return await getProjectTemplatesResource(uri);
  }

  // Task Templates: roadmap://task-templates
  if (RESOURCE_PATTERNS.taskTemplates.test(uri)) {
    return await getTaskTemplatesResource(uri);
  }

  // Project Template Details: roadmap://project-templates/{templateName}
  const projectTemplateMatch = uri.match(RESOURCE_PATTERNS.projectTemplateDetail);
  if (projectTemplateMatch) {
    return await getProjectTemplateResource(uri, projectTemplateMatch[1]);
  }

  // Task Template Details: roadmap://task-templates/{name}
  const taskTemplateMatch = uri.match(RESOURCE_PATTERNS.taskTemplateDetail);
  if (taskTemplateMatch) {
    return await getTaskTemplateResource(uri, taskTemplateMatch[1]);
  }

  // Project Tasks With Content: roadmap://project/{projectId}/tasks-full
  const tasksFullMatch = uri.match(RESOURCE_PATTERNS.projectTasksFull);
  if (tasksFullMatch) {
    const projectId = tasksFullMatch[1];
    return await getProjectTasksWithContentResource(uri, projectId);
  }

  // Task Metadata: roadmap://project/{projectId}/tasks/{taskId}/meta
  const taskMetaMatch = uri.match(RESOURCE_PATTERNS.projectTaskMeta);
  if (taskMetaMatch) {
    const [, projectId, taskId] = taskMetaMatch;
    return await getTaskMetaResource(uri, projectId, taskId);
  }

  // Task File: roadmap://project/{projectId}/tasks/{taskId}
  const taskFileMatch = uri.match(RESOURCE_PATTERNS.projectTaskFile);
  if (taskFileMatch) {
    const [, projectId, taskId] = taskFileMatch;
    return await getTaskFileResource(uri, projectId, taskId);
  }

  // Dependency View Details: roadmap://project/{projectId}/dependency-views/{viewId}
  const dependencyViewMatch = uri.match(RESOURCE_PATTERNS.projectDependencyView);
  if (dependencyViewMatch) {
    const [, projectId, viewId] = dependencyViewMatch;
    return await getDependencyViewResource(uri, projectId, viewId);
  }

  // Project Dependency Views: roadmap://project/{projectId}/dependency-views
  const dependencyViewsMatch = uri.match(RESOURCE_PATTERNS.projectDependencyViews);
  if (dependencyViewsMatch) {
    const projectId = dependencyViewsMatch[1];
    return await getDependencyViewsResource(uri, projectId);
  }

  // Project Details: roadmap://project/{projectId}
  const projectDetailsMatch = uri.match(RESOURCE_PATTERNS.projectDetails);
  if (projectDetailsMatch) {
    const projectId = projectDetailsMatch[1];
    return await getProjectDetailsResource(uri, projectId);
  }

  // Project Tasks: roadmap://project/{projectId}/tasks
  const projectTasksMatch = uri.match(RESOURCE_PATTERNS.projectTasks);
  if (projectTasksMatch) {
    const projectId = projectTasksMatch[1];
    return await getProjectTasksResource(uri, projectId);
  }

  // Project Progress: roadmap://project/{projectId}/progress
  const projectProgressMatch = uri.match(RESOURCE_PATTERNS.projectProgress);
  if (projectProgressMatch) {
    const projectId = projectProgressMatch[1];
    return await getProjectProgressResource(uri, projectId);
  }

  return null;
}

/**
 * Get project list resource
 */
async function getProjectListResource(uri: string): Promise<TextResourceContents> {
  const projects = await storage.listProjects();

  const data = {
    projects: projects.map(p => ({
      id: p.project.id,
      name: p.project.name,
      description: p.project.description,
      status: p.project.status,
      projectType: p.project.projectType,
      taskCount: p.taskCount,
      updatedAt: p.project.updatedAt,
    })),
    totalCount: projects.length,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get project details resource
 */
async function getProjectDetailsResource(
  uri: string,
  projectId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const dependencyViews = Array.isArray(projectData.dependencyViews) ? projectData.dependencyViews : [];

  const data = {
    project: projectData.project,
    tasks: projectData.tasks,
    tags: projectData.tags,
    dependencyViews: dependencyViews.map(view => ({
      id: view.id,
      name: view.name,
      description: view.description,
      dimension: view.dimension,
      nodeCount: view.nodes.length,
      edgeCount: view.edges.length,
      updatedAt: view.updatedAt,
    })),
    stats: {
      taskCount: projectData.tasks.length,
      tagCount: projectData.tags.length,
      dependencyViewCount: dependencyViews.length,
      completedTasks: projectData.tasks.filter(t => t.status === 'done').length,
      inProgressTasks: projectData.tasks.filter(t => t.status === 'in-progress').length,
    },
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get project tasks resource
 */
async function getProjectTasksResource(
  uri: string,
  projectId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const tasksByStatus = {
    todo: projectData.tasks.filter(t => t.status === 'todo'),
    inProgress: projectData.tasks.filter(t => t.status === 'in-progress'),
    review: projectData.tasks.filter(t => t.status === 'review'),
    done: projectData.tasks.filter(t => t.status === 'done'),
  };

  const data = {
    projectId,
    projectName: projectData.project.name,
    tasks: projectData.tasks,
    tasksByStatus,
    summary: {
      total: projectData.tasks.length,
      todo: tasksByStatus.todo.length,
      inProgress: tasksByStatus.inProgress.length,
      review: tasksByStatus.review.length,
      done: tasksByStatus.done.length,
    },
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get project progress resource
 */
async function getProjectProgressResource(
  uri: string,
  projectId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const tasks = projectData.tasks;
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter(t => t.status === 'done').length;
  const inProgressTasks = tasks.filter(t => t.status === 'in-progress').length;
  const reviewTasks = tasks.filter(t => t.status === 'review').length;
  const todoTasks = tasks.filter(t => t.status === 'todo').length;

  const completionPercentage = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  // Calculate overdue tasks
  const now = new Date().toISOString();
  const overdueTasks = tasks.filter(t => 
    t.dueDate && 
    t.dueDate < now && 
    t.status !== 'done'
  );

  // Priority breakdown
  const priorityBreakdown = {
    critical: tasks.filter(t => t.priority === 'critical').length,
    high: tasks.filter(t => t.priority === 'high').length,
    medium: tasks.filter(t => t.priority === 'medium').length,
    low: tasks.filter(t => t.priority === 'low').length,
  };

  const data = {
    projectId,
    projectName: projectData.project.name,
    projectStatus: projectData.project.status,
    dates: {
      startDate: projectData.project.startDate,
      targetDate: projectData.project.targetDate,
      daysRemaining: calculateDaysRemaining(projectData.project.targetDate),
    },
    taskProgress: {
      total: totalTasks,
      completed: completedTasks,
      inProgress: inProgressTasks,
      review: reviewTasks,
      todo: todoTasks,
      completionPercentage,
    },
    overdueTasks: {
      count: overdueTasks.length,
      tasks: overdueTasks.map(t => ({
        id: t.id,
        title: t.title,
        dueDate: t.dueDate,
        status: t.status,
      })),
    },
    priorityBreakdown,
    lastUpdated: projectData.project.updatedAt,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Resolve tag names for a task so resources stay readable without an extra lookup
 */
function resolveTagNames(tagIds: string[], tagNameById: Map<string, string>): string[] {
  return tagIds.map(tagId => tagNameById.get(tagId) ?? tagId);
}

function buildTagNameMap(tags: Array<{ id: string; name: string }>): Map<string, string> {
  return new Map(tags.map(tag => [tag.id, tag.name]));
}

interface TaskDependencyReference {
  viewId: string;
  viewName: string;
  taskId: string;
  title: string;
  description: string | null;
}

/**
 * Collect incoming and outgoing edges of a task across every dependency view
 */
function collectTaskDependencies(
  projectData: { tasks: Array<{ id: string; title: string }>; dependencyViews?: Array<{ id: string; name: string; edges: Array<{ fromTaskId: string; toTaskId: string; description?: string | null }> }> },
  taskId: string
): { blockedBy: TaskDependencyReference[]; blocks: TaskDependencyReference[] } {
  const titleByTaskId = new Map(projectData.tasks.map(task => [task.id, task.title]));
  const blockedBy: TaskDependencyReference[] = [];
  const blocks: TaskDependencyReference[] = [];

  for (const view of projectData.dependencyViews ?? []) {
    for (const edge of view.edges) {
      const description = edge.description ?? null;
      if (edge.toTaskId === taskId) {
        blockedBy.push({
          viewId: view.id,
          viewName: view.name,
          taskId: edge.fromTaskId,
          title: titleByTaskId.get(edge.fromTaskId) ?? edge.fromTaskId,
          description,
        });
      }
      if (edge.fromTaskId === taskId) {
        blocks.push({
          viewId: view.id,
          viewName: view.name,
          taskId: edge.toTaskId,
          title: titleByTaskId.get(edge.toTaskId) ?? edge.toTaskId,
          description,
        });
      }
    }
  }

  return { blockedBy, blocks };
}

/**
 * Collect unique task IDs a task is blocked by and blocks, without descriptions
 */
function collectTaskDependencyIds(
  projectData: { dependencyViews?: Array<{ edges: Array<{ fromTaskId: string; toTaskId: string }> }> },
  taskId: string
): { blockedBy: string[]; blocks: string[] } {
  const blockedBy = new Set<string>();
  const blocks = new Set<string>();

  for (const view of projectData.dependencyViews ?? []) {
    for (const edge of view.edges) {
      if (edge.toTaskId === taskId) {
        blockedBy.add(edge.fromTaskId);
      }
      if (edge.fromTaskId === taskId) {
        blocks.add(edge.toTaskId);
      }
    }
  }

  return { blockedBy: [...blockedBy], blocks: [...blocks] };
}

/**
 * Get the markdown description file of a task as plain text
 */
async function getTaskFileResource(
  uri: string,
  projectId: string,
  taskId: string
): Promise<TextResourceContents | null> {
  const description = await storage.readTaskDescription(projectId, taskId);

  if (!description) {
    return null;
  }

  return {
    uri,
    mimeType: 'text/markdown',
    text: description.content,
  };
}

/**
 * Get the full state and metadata of a task without its markdown body
 */
async function getTaskMetaResource(
  uri: string,
  projectId: string,
  taskId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const task = projectData.tasks.find(item => item.id === taskId);

  if (!task) {
    return null;
  }

  const description = await storage.readTaskDescription(projectId, taskId);
  const tagNameById = buildTagNameMap(projectData.tags);

  const data = {
    projectId,
    projectName: projectData.project.name,
    task: {
      id: task.id,
      projectId: task.projectId,
      title: task.title,
      summary: task.summary ?? null,
      status: task.status,
      priority: task.priority,
      tags: resolveTagNames(task.tags, tagNameById),
      tagIds: task.tags,
      dueDate: task.dueDate,
      assignee: task.assignee,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      completedAt: task.completedAt,
      descriptionPath: description ? description.path : null,
    },
    dependencies: collectTaskDependencies(projectData, taskId),
    taskFileUri: `roadmap://project/${projectId}/tasks/${taskId}`,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get every task of a project with its metadata and markdown body
 */
async function getProjectTasksWithContentResource(
  uri: string,
  projectId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const tagNameById = buildTagNameMap(projectData.tags);
  const tasks: Array<{
    id: string;
    title: string;
    summary: string | null;
    status: string;
    priority: string;
    tags: string[];
    tagIds: string[];
    dueDate: string | null;
    assignee: string | null;
    createdAt: string;
    updatedAt: string;
    completedAt: string | null;
    descriptionPath: string | null;
    descriptionContent: string | null;
    blockedBy: string[];
    blocks: string[];
  }> = [];

  for (const task of projectData.tasks) {
    const description = await storage.readTaskDescription(projectId, task.id);

    tasks.push({
      id: task.id,
      title: task.title,
      summary: task.summary ?? null,
      status: task.status,
      priority: task.priority,
      tags: resolveTagNames(task.tags, tagNameById),
      tagIds: task.tags,
      dueDate: task.dueDate,
      assignee: task.assignee,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      completedAt: task.completedAt,
      descriptionPath: description ? description.path : null,
      descriptionContent: description ? description.content : null,
      ...collectTaskDependencyIds(projectData, task.id),
    });
  }

  const countByStatus = (status: string) => tasks.filter(task => task.status === status).length;

  const data = {
    projectId,
    projectName: projectData.project.name,
    tasks,
    summary: {
      total: tasks.length,
      todo: countByStatus('todo'),
      inProgress: countByStatus('in-progress'),
      review: countByStatus('review'),
      done: countByStatus('done'),
    },
    totalCount: tasks.length,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Calculate days remaining until target date
 */
function calculateDaysRemaining(targetDate: string): number | null {
  const target = new Date(targetDate);
  const now = new Date();
  const diffTime = target.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : null;
}

/**
 * Get project templates resource
 */
async function getProjectTemplatesResource(uri: string): Promise<TextResourceContents> {
  const result = await ProjectTemplateService.list();
  const templates = result.success ? result.data : [];

  const data = {
    templates,
    totalCount: templates.length,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get task templates resource
 */
async function getTaskTemplatesResource(uri: string): Promise<TextResourceContents> {
  const result = await TaskTemplateService.list();
  const templates = result.success ? result.data : [];

  const data = {
    templates: templates.map(template => ({
      name: template.name,
      title: template.title,
      priority: template.priority,
      source: template.source,
      description: template.description,
    })),
    totalCount: templates.length,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get a single project template resource
 */
async function getProjectTemplateResource(
  uri: string,
  templateName: string
): Promise<TextResourceContents | null> {
  const result = await ProjectTemplateService.get(decodeURIComponent(templateName));

  if (!result.success) {
    return null;
  }

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify({ template: result.data }, null, 2),
  };
}

/**
 * Get a single task template resource
 */
async function getTaskTemplateResource(
  uri: string,
  templateName: string
): Promise<TextResourceContents | null> {
  const result = await TaskTemplateService.get(decodeURIComponent(templateName));

  if (!result.success) {
    return null;
  }

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify({ template: result.data }, null, 2),
  };
}

/**
 * Get dependency views list resource
 */
async function getDependencyViewsResource(
  uri: string,
  projectId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const views = Array.isArray(projectData.dependencyViews) ? projectData.dependencyViews : [];

  const data = {
    projectId,
    projectName: projectData.project.name,
    views: views.map(view => ({
      id: view.id,
      name: view.name,
      description: view.description,
      dimension: view.dimension,
      revision: view.revision,
      nodeCount: view.nodes.length,
      edgeCount: view.edges.length,
      edgesWithDescription: view.edges.filter(edge => Boolean(edge.description?.trim())).length,
      updatedAt: view.updatedAt,
    })),
    totalCount: views.length,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get a single dependency view resource with node positions and edge descriptions
 */
async function getDependencyViewResource(
  uri: string,
  projectId: string,
  viewId: string
): Promise<TextResourceContents | null> {
  const projectData = await storage.readProject(projectId);

  if (!projectData) {
    return null;
  }

  const view = (projectData.dependencyViews ?? []).find(item => item.id === viewId);

  if (!view) {
    return null;
  }

  const titleByTaskId = new Map(projectData.tasks.map(task => [task.id, task.title]));

  const data = {
    projectId,
    projectName: projectData.project.name,
    view: {
      id: view.id,
      name: view.name,
      description: view.description,
      dimension: view.dimension,
      revision: view.revision,
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
    },
    nodes: view.nodes.map(node => ({
      taskId: node.taskId,
      title: titleByTaskId.get(node.taskId) ?? node.taskId,
      x: node.x,
      y: node.y,
      collapsed: node.collapsed,
      note: node.note,
    })),
    edges: view.edges.map(edge => ({
      id: edge.id,
      fromTaskId: edge.fromTaskId,
      fromTitle: titleByTaskId.get(edge.fromTaskId) ?? edge.fromTaskId,
      toTaskId: edge.toTaskId,
      toTitle: titleByTaskId.get(edge.toTaskId) ?? edge.toTaskId,
      description: edge.description ?? null,
    })),
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get all readable resources: static ones plus concrete per-project and per-view resources
 */
export async function getAllResources(): Promise<Resource[]> {
  const resources: Resource[] = [...staticResources];

  let projects: Awaited<ReturnType<typeof storage.listProjects>> = [];
  try {
    projects = await storage.listProjects();
  } catch {
    projects = [];
  }

  for (const entry of projects) {
    const { id, name } = entry.project;

    resources.push(
      {
        uri: `roadmap://project/${id}`,
        name: `Project Details: ${name}`,
        mimeType: 'application/json',
        description: `Project details, tasks, tags and dependency view summaries for "${name}"`,
      },
      {
        uri: `roadmap://project/${id}/tasks`,
        name: `Project Tasks: ${name}`,
        mimeType: 'application/json',
        description: `All tasks of "${name}" grouped by status`,
      },
      {
        uri: `roadmap://project/${id}/progress`,
        name: `Project Progress: ${name}`,
        mimeType: 'application/json',
        description: `Progress, overdue work and priority breakdown for "${name}"`,
      },
      {
        uri: `roadmap://project/${id}/tasks-full`,
        name: `Project Tasks With Content: ${name}`,
        mimeType: 'application/json',
        description: `All tasks of "${name}" with metadata and markdown descriptions`,
      },
      {
        uri: `roadmap://project/${id}/dependency-views`,
        name: `Dependency Views: ${name}`,
        mimeType: 'application/json',
        description: `Dependency views (planning graphs) of "${name}"`,
      }
    );

    const projectData = await storage.readProject(id);
    for (const view of projectData?.dependencyViews ?? []) {
      resources.push({
        uri: `roadmap://project/${id}/dependency-views/${view.id}`,
        name: `Dependency View: ${name} / ${view.name}`,
        mimeType: 'application/json',
        description: `Nodes, edges and edge descriptions of the dependency view "${view.name}"`,
      });
    }
  }

  try {
    const projectTemplates = await ProjectTemplateService.list();
    if (projectTemplates.success) {
      for (const template of projectTemplates.data) {
        resources.push({
          uri: `roadmap://project-templates/${template.name}`,
          name: `Project Template: ${template.displayName}`,
          mimeType: 'application/json',
          description: `${template.description || 'Reusable project template'} (${template.taskCount} tasks, ${template.tagCount} tags)`,
        });
      }
    }
  } catch {
    // Template discovery is optional for the resource list
  }

  try {
    const taskTemplates = await TaskTemplateService.list();
    if (taskTemplates.success) {
      for (const template of taskTemplates.data) {
        resources.push({
          uri: `roadmap://task-templates/${template.name}`,
          name: `Task Template: ${template.title}`,
          mimeType: 'application/json',
          description: `Reusable markdown task template (${template.priority}, ${template.source})`,
        });
      }
    }
  } catch {
    // Template discovery is optional for the resource list
  }

  return resources;
}

/**
 * Get all available resource templates
 */
export function getAllResourceTemplates(): ResourceTemplate[] {
  return projectResourceTemplates;
}
