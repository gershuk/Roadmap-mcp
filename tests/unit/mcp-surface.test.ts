import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool } from '../../src/tools/project-tools.js';
import { createTaskTool } from '../../src/tools/task-tools.js';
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
    expect(uris).toContain(`roadmap://project/${projectId}/dependency-views`);
    expect(uris).toContain(`roadmap://project/${projectId}/dependency-views/${viewId}`);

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

    expect(getPromptByName('missing-prompt')).toBeNull();
  });
});
