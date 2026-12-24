import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool } from '../../src/tools/project-tools.js';
import { createTagTool } from '../../src/tools/tag-tools.js';
import { createTaskTool, updateTaskTool } from '../../src/tools/task-tools.js';
import {
  addDependencyViewEdgeTool,
  addTaskToDependencyViewTool,
  createDependencyViewTool,
} from '../../src/tools/dependency-view-tools.js';
import {
  getAllPrompts,
  getPromptByName,
} from '../../src/prompts/index.js';
import {
  getAllResourceTemplates,
  getAllResources,
  handleResourceRequest,
} from '../../src/resources/index.js';

describe('MCP resources and prompts surface', () => {
  let tempDir: string;
  let projectId: string;
  let viewId: string;
  let firstTaskId: string;
  let secondTaskId: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-skill-mcp-surface-test-'));
    Object.defineProperty(storage, 'storageDir', {
      value: join(tempDir, 'projects'),
      writable: true,
      configurable: true,
    });
    await storage.ensureDirectory();

    const projectResult = await createProjectTool.execute({
      name: 'Surface project',
      description: 'Project for resource and prompt tests',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(projectResult.success).toBe(true);
    projectId = projectResult.data.id;

    const firstTask = await createTaskTool.execute({ projectId, title: 'First', description: 'First task', priority: 'medium', tags: [] });
    const secondTask = await createTaskTool.execute({ projectId, title: 'Second', description: 'Second task', priority: 'medium', tags: [] });
    expect(firstTask.success && secondTask.success).toBe(true);
    if (!firstTask.success || !secondTask.success) return;
    firstTaskId = firstTask.data.id;
    secondTaskId = secondTask.data.id;

    const tagResult = await createTagTool.execute({ projectId, name: 'frontend', description: 'Frontend work' });
    expect(tagResult.success).toBe(true);
    if (!tagResult.success) return;
    const tagId = tagResult.data.id;

    const updatedTask = await updateTaskTool.execute({ projectId, taskId: firstTaskId, tags: [tagId] });
    expect(updatedTask.success).toBe(true);

    const viewResult = await createDependencyViewTool.execute({
      projectId,
      name: 'Main graph',
      description: 'Release slice',
      verbose: true,
    });
    expect(viewResult.success).toBe(true);
    viewId = viewResult.data.id;

    await addTaskToDependencyViewTool.execute({ projectId, viewId, taskId: firstTaskId });
    await addTaskToDependencyViewTool.execute({ projectId, viewId, taskId: secondTaskId });
    await addDependencyViewEdgeTool.execute({
      projectId,
      viewId,
      fromTaskId: firstTaskId,
      toTaskId: secondTaskId,
      description: 'Second depends on first',
    });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('lists static, per-project and per-view resources', async () => {
    const resources = await getAllResources();
    const uris = resources.map((resource) => resource.uri);

    expect(uris).toContain('roadmap://projects');
    expect(uris).toContain('roadmap://project-templates');
    expect(uris).toContain('roadmap://task-templates');
    expect(uris).toContain(`roadmap://project/${projectId}`);
    expect(uris).toContain(`roadmap://project/${projectId}/tasks`);
    expect(uris).toContain(`roadmap://project/${projectId}/progress`);
    expect(uris).toContain(`roadmap://project/${projectId}/tasks-full`);
    expect(uris).toContain(`roadmap://project/${projectId}/dependency-views`);
    expect(uris).toContain(`roadmap://project/${projectId}/dependency-views/${viewId}`);

    expect(uris).not.toContain(`roadmap://project/${projectId}/tasks/${firstTaskId}`);

    expect(resources.every((resource) => typeof resource.name === 'string' && resource.name.length > 0)).toBe(true);
  });

  it('exposes resource templates for parametrized URIs', () => {
    const templates = getAllResourceTemplates();
    const uriTemplates = templates.map((template) => template.uriTemplate);

    expect(uriTemplates).toContain('roadmap://project/{projectId}');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/tasks');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/progress');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/dependency-views');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/dependency-views/{viewId}');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/tasks-full');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/tasks/{taskId}');
    expect(uriTemplates).toContain('roadmap://project/{projectId}/tasks/{taskId}/meta');
    expect(uriTemplates).toContain('roadmap://project-templates/{templateName}');
    expect(uriTemplates).toContain('roadmap://task-templates/{name}');
  });

  it('lists and reads single project and task template resources', async () => {
    const resources = await getAllResources();
    const uris = resources.map((resource) => resource.uri);

    expect(uris).toContain('roadmap://project-templates/web-app');
    expect(uris).toContain('roadmap://task-templates/feature');

    const projectTemplate = await handleResourceRequest('roadmap://project-templates/web-app');
    expect(projectTemplate).not.toBeNull();
    const projectTemplateData = JSON.parse(projectTemplate!.text) as {
      template: { name: string; source: string; projectType: string; tasks: Array<{ title: string }>; tags: unknown[] };
    };
    expect(projectTemplateData.template.source).toBe('builtin');
    expect(projectTemplateData.template.projectType).toBeTruthy();
    expect(projectTemplateData.template.tasks.length).toBeGreaterThan(0);
    expect(projectTemplateData.template.tags.length).toBeGreaterThan(0);

    const taskTemplate = await handleResourceRequest('roadmap://task-templates/feature');
    expect(taskTemplate).not.toBeNull();
    const taskTemplateData = JSON.parse(taskTemplate!.text) as {
      template: { name: string; title: string; priority: string; source: string; description: string };
    };
    expect(taskTemplateData.template.name).toBe('feature');
    expect(taskTemplateData.template.title).toBe('Add feature');
    expect(taskTemplateData.template.source).toBe('builtin');
    expect(taskTemplateData.template.description).toContain('# Add feature');

    expect(await handleResourceRequest('roadmap://project-templates/missing-template')).toBeNull();
    expect(await handleResourceRequest('roadmap://task-templates/missing-template')).toBeNull();
  });

  it('reads project, dependency view and template resources', async () => {
    const details = await handleResourceRequest(`roadmap://project/${projectId}`);
    expect(details).not.toBeNull();
    const detailsData = JSON.parse(details!.text) as {
      dependencyViews: Array<{ id: string; nodeCount: number; edgeCount: number }>;
      stats: { dependencyViewCount: number };
    };
    expect(detailsData.dependencyViews).toHaveLength(1);
    expect(detailsData.dependencyViews[0].id).toBe(viewId);
    expect(detailsData.dependencyViews[0].nodeCount).toBe(2);
    expect(detailsData.dependencyViews[0].edgeCount).toBe(1);
    expect(detailsData.stats.dependencyViewCount).toBe(1);

    const views = await handleResourceRequest(`roadmap://project/${projectId}/dependency-views`);
    expect(views).not.toBeNull();
    const viewsData = JSON.parse(views!.text) as {
      views: Array<{ id: string; edgesWithDescription: number }>;
    };
    expect(viewsData.views[0].id).toBe(viewId);
    expect(viewsData.views[0].edgesWithDescription).toBe(1);

    const view = await handleResourceRequest(`roadmap://project/${projectId}/dependency-views/${viewId}`);
    expect(view).not.toBeNull();
    const viewData = JSON.parse(view!.text) as {
      nodes: Array<{ taskId: string; title: string }>;
      edges: Array<{ fromTitle: string; toTitle: string; description: string | null }>;
    };
    expect(viewData.nodes).toHaveLength(2);
    expect(viewData.nodes.map((node) => node.title).sort()).toEqual(['First', 'Second']);
    expect(viewData.edges).toHaveLength(1);
    expect(viewData.edges[0].fromTitle).toBe('First');
    expect(viewData.edges[0].toTitle).toBe('Second');
    expect(viewData.edges[0].description).toBe('Second depends on first');

    const projectTemplates = await handleResourceRequest('roadmap://project-templates');
    expect(projectTemplates).not.toBeNull();
    const projectTemplatesData = JSON.parse(projectTemplates!.text) as { templates: unknown[]; totalCount: number };
    expect(projectTemplatesData.totalCount).toBe(projectTemplatesData.templates.length);
    expect(projectTemplatesData.totalCount).toBeGreaterThan(0);

    const taskTemplates = await handleResourceRequest('roadmap://task-templates');
    expect(taskTemplates).not.toBeNull();
    const taskTemplatesData = JSON.parse(taskTemplates!.text) as { templates: Array<{ name: string }>; totalCount: number };
    expect(taskTemplatesData.totalCount).toBeGreaterThan(0);

    expect(await handleResourceRequest('roadmap://project/missing-project')).toBeNull();
    expect(await handleResourceRequest('roadmap://project/missing-project/dependency-views')).toBeNull();
    expect(await handleResourceRequest(`roadmap://project/${projectId}/dependency-views/missing-view`)).toBeNull();
    expect(await handleResourceRequest('roadmap://unknown')).toBeNull();
  });

  it('reads task file, task metadata and tasks-with-content resources', async () => {
    const file = await handleResourceRequest(`roadmap://project/${projectId}/tasks/${firstTaskId}`);
    expect(file).not.toBeNull();
    expect(file!.mimeType).toBe('text/markdown');
    expect(file!.text).toContain('First');
    expect(() => JSON.parse(file!.text)).toThrow();

    const meta = await handleResourceRequest(`roadmap://project/${projectId}/tasks/${firstTaskId}/meta`);
    expect(meta).not.toBeNull();
    expect(meta!.mimeType).toBe('application/json');
    const metaData = JSON.parse(meta!.text) as {
      projectId: string;
      task: {
        id: string;
        title: string;
        status: string;
        priority: string;
        tags: string[];
        tagIds: string[];
        descriptionPath: string | null;
      };
      taskFileUri: string;
    };
    expect(metaData.projectId).toBe(projectId);
    expect(metaData.task.id).toBe(firstTaskId);
    expect(metaData.task.title).toBe('First');
    expect(metaData.task.status).toBe('todo');
    expect(metaData.task.priority).toBe('medium');
    expect(metaData.task.tags).toEqual(['frontend']);
    expect(metaData.task.tagIds).toHaveLength(1);
    expect(metaData.task.descriptionPath).toContain(firstTaskId);
    expect(metaData.taskFileUri).toBe(`roadmap://project/${projectId}/tasks/${firstTaskId}`);
    expect(metaData.task).not.toHaveProperty('descriptionContent');

    const metaWithDeps = JSON.parse(meta!.text) as {
      dependencies: {
        blockedBy: Array<{ viewId: string; viewName: string; taskId: string; title: string; description: string | null }>;
        blocks: Array<{ viewId: string; viewName: string; taskId: string; title: string; description: string | null }>;
      };
    };
    expect(metaWithDeps.dependencies.blockedBy).toEqual([]);
    expect(metaWithDeps.dependencies.blocks).toEqual([
      {
        viewId,
        viewName: 'Main graph',
        taskId: secondTaskId,
        title: 'Second',
        description: 'Second depends on first',
      },
    ]);

    const secondMeta = await handleResourceRequest(`roadmap://project/${projectId}/tasks/${secondTaskId}/meta`);
    expect(secondMeta).not.toBeNull();
    const secondMetaData = JSON.parse(secondMeta!.text) as {
      dependencies: { blockedBy: Array<{ taskId: string; title: string }>; blocks: Array<{ taskId: string }> };
    };
    expect(secondMetaData.dependencies.blockedBy).toHaveLength(1);
    expect(secondMetaData.dependencies.blockedBy[0].taskId).toBe(firstTaskId);
    expect(secondMetaData.dependencies.blockedBy[0].title).toBe('First');
    expect(secondMetaData.dependencies.blocks).toEqual([]);

    const full = await handleResourceRequest(`roadmap://project/${projectId}/tasks-full`);
    expect(full).not.toBeNull();
    const fullData = JSON.parse(full!.text) as {
      tasks: Array<{ id: string; title: string; tags: string[]; descriptionContent: string | null; blockedBy: string[]; blocks: string[] }>;
      summary: { total: number; todo: number; done: number };
      totalCount: number;
    };
    expect(fullData.totalCount).toBe(2);
    expect(fullData.summary.total).toBe(2);
    expect(fullData.summary.todo).toBe(2);
    const first = fullData.tasks.find((task) => task.id === firstTaskId);
    expect(first?.tags).toEqual(['frontend']);
    expect(first?.descriptionContent).toContain('First');
    expect(first?.blocks).toEqual([secondTaskId]);
    expect(first?.blockedBy).toEqual([]);
    const second = fullData.tasks.find((task) => task.id === secondTaskId);
    expect(second?.blockedBy).toEqual([firstTaskId]);
    expect(second?.blocks).toEqual([]);
    expect(fullData.tasks.every((task) => typeof task.descriptionContent === 'string')).toBe(true);

    expect(await handleResourceRequest(`roadmap://project/${projectId}/tasks/missing-task`)).toBeNull();
    expect(await handleResourceRequest(`roadmap://project/${projectId}/tasks/missing-task/meta`)).toBeNull();
    expect(await handleResourceRequest('roadmap://project/missing-project/tasks-full')).toBeNull();
  });

  it('lists the planning and template prompts', () => {
    const names = getAllPrompts().map((prompt) => prompt.name);

    expect(names).toContain('suggest-tasks');
    expect(names).toContain('auto-prioritize');
    expect(names).toContain('add-task-details');
    expect(names).toContain('quick-capture');
    expect(names).toContain('open-web-ui');
    expect(names).toContain('build-planning-view');
    expect(names).toContain('refine-planning-view');
    expect(names).toContain('start-from-template');
    expect(names).toContain('split-task');
  });

  it('builds prompt messages with the provided arguments', () => {
    const build = getPromptByName('build-planning-view', { projectId, focus: 'release 1.0' });
    expect(build).not.toBeNull();
    const buildText = build!.messages[0].content.type === 'text' ? build!.messages[0].content.text : '';
    expect(buildText).toContain(projectId);
    expect(buildText).toContain('release 1.0');
    expect(buildText).toContain('analyze_dependency_view');

    const refine = getPromptByName('refine-planning-view', { projectId, viewId });
    expect(refine).not.toBeNull();
    const refineText = refine!.messages[0].content.type === 'text' ? refine!.messages[0].content.text : '';
    expect(refineText).toContain(viewId);
    expect(refineText).toContain('update_dependency_view_edge');

    const start = getPromptByName('start-from-template', { templateName: 'web-app', projectName: 'New site' });
    expect(start).not.toBeNull();
    const startText = start!.messages[0].content.type === 'text' ? start!.messages[0].content.text : '';
    expect(startText).toContain('web-app');
    expect(startText).toContain('New site');
    expect(startText).toContain('apply_template');

    const split = getPromptByName('split-task', { projectId, taskId: firstTaskId });
    expect(split).not.toBeNull();
    const splitText = split!.messages[0].content.type === 'text' ? split!.messages[0].content.text : '';
    expect(splitText).toContain(firstTaskId);
    expect(splitText).toContain('create_task');
    expect(splitText).toContain('add_dependency_view_edge');

    expect(getPromptByName('missing-prompt')).toBeNull();
  });
});
