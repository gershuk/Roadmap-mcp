import { describe, expect, it } from 'vitest';

import { getAllResourceTemplates } from '../../src/mcp/resources/index.js';
import {
  buildListedResource,
  getListSpecs,
  getResourceDefinitions,
  getResourceTemplates,
  getStaticResources,
  resolveResourceRequest,
} from '../../src/mcp/resources/resource-registry.js';

describe('Resource definitions', () => {
  it('loads the static resources and resource templates from the resource files', () => {
    expect(getResourceDefinitions()).toHaveLength(13);
    expect(getStaticResources()).toEqual([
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
    ]);

    const uriTemplates = getResourceTemplates().map((template) => template.uriTemplate);
    expect(uriTemplates).toEqual([
      'roadmap://project/{projectId}',
      'roadmap://project/{projectId}/tasks',
      'roadmap://project/{projectId}/progress',
      'roadmap://project/{projectId}/graphs',
      'roadmap://project/{projectId}/tasks-full',
      'roadmap://project/{projectId}/tasks/{taskId}',
      'roadmap://project/{projectId}/tasks/{taskId}/meta',
      'roadmap://project/{projectId}/graphs/{graphId}',
      'roadmap://project-templates/{templateName}',
      'roadmap://task-templates/{name}',
    ]);
    expect(getAllResourceTemplates()).toEqual(getResourceTemplates());
    expect(getResourceTemplates().find((template) => template.name === 'Task File')?.mimeType).toBe('text/markdown');
  });

  it('resolves URIs to definitions and extracts template parameters', () => {
    expect(resolveResourceRequest('roadmap://projects')).toMatchObject({ definition: { id: 'projects' }, params: {} });
    expect(resolveResourceRequest('roadmap://project/p1')).toMatchObject({
      definition: { id: 'project-details' },
      params: { projectId: 'p1' },
    });
    expect(resolveResourceRequest('roadmap://project/p1/tasks/t2/meta')).toMatchObject({
      definition: { id: 'task-meta' },
      params: { projectId: 'p1', taskId: 't2' },
    });
    expect(resolveResourceRequest('roadmap://project/p1/graphs/g1')).toMatchObject({
      definition: { id: 'graph' },
      params: { projectId: 'p1', graphId: 'g1' },
    });
    expect(resolveResourceRequest('roadmap://project-templates/web-app')).toMatchObject({
      definition: { id: 'project-template-detail' },
      params: { templateName: 'web-app' },
    });
    expect(resolveResourceRequest('roadmap://task-templates/feature')).toMatchObject({
      definition: { id: 'task-template-detail' },
      params: { name: 'feature' },
    });
    expect(resolveResourceRequest('roadmap://unknown')).toBeNull();
  });

  it('renders enumerable resource entries from the list specs', () => {
    expect(getListSpecs('project')).toHaveLength(5);
    expect(getListSpecs('graph')).toHaveLength(1);
    expect(getListSpecs('project-template')).toHaveLength(1);
    expect(getListSpecs('task-template')).toHaveLength(1);

    const taskFile = getResourceDefinitions().find((definition) => definition.id === 'task-file');
    expect(taskFile?.list).toBeNull();

    const graphSpec = getListSpecs('graph')[0];
    expect(buildListedResource(graphSpec.definition, { projectId: 'p1', projectName: 'Proj', graphId: 'g1', graphName: 'Main' })).toEqual({
      uri: 'roadmap://project/p1/graphs/g1',
      name: 'Graph: Proj / Main',
      mimeType: 'application/json',
      description: 'Nodes, edges and edge descriptions of the graph "Main"',
    });

    const projectTemplateSpec = getListSpecs('project-template')[0];
    expect(
      buildListedResource(projectTemplateSpec.definition, {
        templateName: 'web-app',
        displayName: 'Web Application',
        description: '',
        taskCount: '12',
        tagCount: '4',
      }).description
    ).toBe('Reusable project template (12 tasks, 4 tags)');
    expect(
      buildListedResource(projectTemplateSpec.definition, {
        templateName: 'custom',
        displayName: 'Custom',
        description: 'My template',
        taskCount: '3',
        tagCount: '1',
      }).description
    ).toBe('My template (3 tasks, 1 tags)');

    const taskTemplateSpec = getListSpecs('task-template')[0];
    expect(
      buildListedResource(taskTemplateSpec.definition, { name: 'feature', title: 'Add feature', priority: 'medium', source: 'builtin' })
    ).toEqual({
      uri: 'roadmap://task-templates/feature',
      name: 'Task Template: Add feature',
      mimeType: 'application/json',
      description: 'Reusable markdown task template (medium, builtin)',
    });
  });
});
