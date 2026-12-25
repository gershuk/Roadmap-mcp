import type { Resource, ResourceTemplate, TextResourceContents } from '@modelcontextprotocol/sdk/types.js';
import type { ProjectData, ProjectListEntry } from '../../models/index.js';
import { ProjectService, ProjectTemplateService, TaskService, TaskTemplateService } from '../../services/index.js';
import { collectTaskDependencies, collectTaskDependencyIds } from '../../services/task-dependency-service.js';
import { countTasksByStatus, getProjectDetailsStats, getProjectProgressStats } from '../../services/project-stats-service.js';
import {
  buildListedResource,
  getListSpecs,
  getResourceTemplates,
  getStaticResources,
  resolveResourceRequest,
} from './resource-registry.js';

async function listProjectEntries(): Promise<ProjectListEntry[]> {
  const result = await ProjectService.list();
  return result.success ? result.data : [];
}

async function readProjectData(projectId: string): Promise<ProjectData | null> {
  const result = await ProjectService.get(projectId);
  return result.success ? result.data : null;
}

/**
 * Handle resource requests
 * @param uri - The resource URI
 * @returns Resource contents or null if not found
 */
export async function handleResourceRequest(uri: string): Promise<TextResourceContents | null> {
  const resolved = resolveResourceRequest(uri);

  if (!resolved) {
    return null;
  }

  const { definition, params } = resolved;

  switch (definition.id) {
    case 'projects':
      return await getProjectListResource(uri);
    case 'project-templates':
      return await getProjectTemplatesResource(uri);
    case 'task-templates':
      return await getTaskTemplatesResource(uri);
    case 'project-template-detail':
      return await getProjectTemplateResource(uri, params.templateName);
    case 'task-template-detail':
      return await getTaskTemplateResource(uri, params.name);
    case 'project-tasks-full':
      return await getProjectTasksWithContentResource(uri, params.projectId);
    case 'task-meta':
      return await getTaskMetaResource(uri, params.projectId, params.taskId);
    case 'task-file':
      return await getTaskFileResource(uri, params.projectId, params.taskId);
    case 'graph':
      return await getGraphResource(uri, params.projectId, params.graphId);
    case 'project-graphs':
      return await getGraphsResource(uri, params.projectId);
    case 'project-details':
      return await getProjectDetailsResource(uri, params.projectId);
    case 'project-tasks':
      return await getProjectTasksResource(uri, params.projectId);
    case 'project-progress':
      return await getProjectProgressResource(uri, params.projectId);
    default:
      return null;
  }
}

/**
 * Get project list resource
 */
async function getProjectListResource(uri: string): Promise<TextResourceContents> {
  const projects = await listProjectEntries();

  const data = {
    projects: projects.map((p) => ({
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
async function getProjectDetailsResource(uri: string, projectId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

  if (!projectData) {
    return null;
  }

  const graphs = Array.isArray(projectData.graphs) ? projectData.graphs : [];

  const data = {
    project: projectData.project,
    tasks: projectData.tasks,
    tags: projectData.tags,
    graphs: graphs.map((graph) => ({
      id: graph.id,
      name: graph.name,
      description: graph.description,
      dimension: graph.dimension,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      updatedAt: graph.updatedAt,
    })),
    stats: getProjectDetailsStats(projectData),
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
async function getProjectTasksResource(uri: string, projectId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

  if (!projectData) {
    return null;
  }

  const tasksByStatus = {
    todo: projectData.tasks.filter((t) => t.status === 'todo'),
    inProgress: projectData.tasks.filter((t) => t.status === 'in-progress'),
    review: projectData.tasks.filter((t) => t.status === 'review'),
    done: projectData.tasks.filter((t) => t.status === 'done'),
  };

  const statusCounts = countTasksByStatus(projectData.tasks);

  const data = {
    projectId,
    projectName: projectData.project.name,
    tasks: projectData.tasks,
    tasksByStatus,
    summary: {
      total: projectData.tasks.length,
      todo: statusCounts.todo,
      inProgress: statusCounts.inProgress,
      review: statusCounts.review,
      done: statusCounts.done,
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
async function getProjectProgressResource(uri: string, projectId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

  if (!projectData) {
    return null;
  }

  const stats = getProjectProgressStats(projectData);

  const data = {
    projectId,
    projectName: projectData.project.name,
    projectStatus: projectData.project.status,
    dates: {
      startDate: projectData.project.startDate,
      targetDate: projectData.project.targetDate,
      daysRemaining: stats.daysRemaining,
    },
    taskProgress: {
      total: stats.total,
      completed: stats.completed,
      inProgress: stats.inProgress,
      review: stats.review,
      todo: stats.todo,
      completionPercentage: stats.completionPercentage,
    },
    overdueTasks: {
      count: stats.overdueTasks.length,
      tasks: stats.overdueTasks,
    },
    priorityBreakdown: stats.priorityBreakdown,
    lastUpdated: stats.updatedAt,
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
  return tagIds.map((tagId) => tagNameById.get(tagId) ?? tagId);
}

function buildTagNameMap(tags: Array<{ id: string; name: string }>): Map<string, string> {
  return new Map(tags.map((tag) => [tag.id, tag.name]));
}

/**
 * Get the markdown description file of a task as plain text
 */
async function getTaskFileResource(uri: string, projectId: string, taskId: string): Promise<TextResourceContents | null> {
  const description = await TaskService.readDescription(projectId, taskId);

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
async function getTaskMetaResource(uri: string, projectId: string, taskId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

  if (!projectData) {
    return null;
  }

  const task = projectData.tasks.find((item) => item.id === taskId);

  if (!task) {
    return null;
  }

  const description = await TaskService.readDescription(projectId, taskId);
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
async function getProjectTasksWithContentResource(uri: string, projectId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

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
    const description = await TaskService.readDescription(projectId, task.id);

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

  const countByStatus = (status: string) => tasks.filter((task) => task.status === status).length;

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
    templates: templates.map((template) => ({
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
async function getProjectTemplateResource(uri: string, templateName: string): Promise<TextResourceContents | null> {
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
async function getTaskTemplateResource(uri: string, templateName: string): Promise<TextResourceContents | null> {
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
 * Get graphs list resource
 */
async function getGraphsResource(uri: string, projectId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

  if (!projectData) {
    return null;
  }

  const graphs = Array.isArray(projectData.graphs) ? projectData.graphs : [];

  const data = {
    projectId,
    projectName: projectData.project.name,
    graphs: graphs.map((graph) => ({
      id: graph.id,
      name: graph.name,
      description: graph.description,
      dimension: graph.dimension,
      revision: graph.revision,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      edgesWithDescription: graph.edges.filter((edge) => Boolean(edge.description?.trim())).length,
      updatedAt: graph.updatedAt,
    })),
    totalCount: graphs.length,
  };

  return {
    uri,
    mimeType: 'application/json',
    text: JSON.stringify(data, null, 2),
  };
}

/**
 * Get a single graph resource with node positions and edge descriptions
 */
async function getGraphResource(uri: string, projectId: string, graphId: string): Promise<TextResourceContents | null> {
  const projectData = await readProjectData(projectId);

  if (!projectData) {
    return null;
  }

  const graph = (projectData.graphs ?? []).find((item) => item.id === graphId);

  if (!graph) {
    return null;
  }

  const titleByTaskId = new Map(projectData.tasks.map((task) => [task.id, task.title]));

  const data = {
    projectId,
    projectName: projectData.project.name,
    graph: {
      id: graph.id,
      name: graph.name,
      description: graph.description,
      dimension: graph.dimension,
      revision: graph.revision,
      createdAt: graph.createdAt,
      updatedAt: graph.updatedAt,
    },
    nodes: graph.nodes.map((node) => ({
      taskId: node.taskId,
      title: titleByTaskId.get(node.taskId) ?? node.taskId,
      x: node.x,
      y: node.y,
      collapsed: node.collapsed,
      note: node.note,
    })),
    edges: graph.edges.map((edge) => ({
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
 * Get all readable resources: static ones plus concrete per-project and per-graph resources
 */
export async function getAllResources(): Promise<Resource[]> {
  const resources: Resource[] = [...getStaticResources()];
  const projectListSpecs = getListSpecs('project');
  const graphListSpecs = getListSpecs('graph');
  const projectTemplateListSpecs = getListSpecs('project-template');
  const taskTemplateListSpecs = getListSpecs('task-template');

  let projects: ProjectListEntry[] = [];
  try {
    projects = await listProjectEntries();
  } catch {
    projects = [];
  }

  for (const entry of projects) {
    const { id, name } = entry.project;

    for (const { definition } of projectListSpecs) {
      resources.push(buildListedResource(definition, { projectId: id, projectName: name }));
    }

    const projectData = await readProjectData(id);
    for (const graph of projectData?.graphs ?? []) {
      for (const { definition } of graphListSpecs) {
        resources.push(buildListedResource(definition, { projectId: id, projectName: name, graphId: graph.id, graphName: graph.name }));
      }
    }
  }

  try {
    const projectTemplates = await ProjectTemplateService.list();
    if (projectTemplates.success) {
      for (const template of projectTemplates.data) {
        for (const { definition } of projectTemplateListSpecs) {
          resources.push(
            buildListedResource(definition, {
              templateName: template.name,
              displayName: template.displayName,
              description: template.description ?? '',
              taskCount: String(template.taskCount),
              tagCount: String(template.tagCount),
            })
          );
        }
      }
    }
  } catch {
    // Template discovery is optional for the resource list
  }

  try {
    const taskTemplates = await TaskTemplateService.list();
    if (taskTemplates.success) {
      for (const template of taskTemplates.data) {
        for (const { definition } of taskTemplateListSpecs) {
          resources.push(
            buildListedResource(definition, {
              name: template.name,
              title: template.title,
              priority: template.priority,
              source: template.source,
            })
          );
        }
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
  return getResourceTemplates();
}
