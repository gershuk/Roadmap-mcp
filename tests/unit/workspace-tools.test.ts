import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { storage } from '../../src/storage/index.js';
import { createProjectTool } from '../../src/mcp/tools/project-tools.js';
import {
  PROJECT_MARKER_FILE,
  findNearestProjectMarker,
  linkWorkspaceTool,
  resolveProjectTool,
} from '../../src/mcp/tools/workspace-tools.js';

describe('workspace project markers', () => {
  let tempDir: string;
  let workspaceDir: string;
  let nestedDir: string;
  let deepDir: string;
  let projectA: string;
  let projectB: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'roadmap-mcp-workspace-test-'));
    Object.defineProperty(storage, 'storageDir', {
      value: join(tempDir, 'projects'),
      writable: true,
      configurable: true,
    });
    await storage.ensureDirectory();

    workspaceDir = join(tempDir, 'workspace');
    nestedDir = join(workspaceDir, 'packages', 'app');
    deepDir = join(nestedDir, 'src');
    await mkdir(deepDir, { recursive: true });

    const a = await createProjectTool.execute({
      name: 'Workspace project A',
      description: 'Root project',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    const b = await createProjectTool.execute({
      name: 'Workspace project B',
      description: 'Nested project',
      projectType: 'kanban',
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
    });
    expect(a.success && b.success).toBe(true);
    if (!a.success || !b.success) return;
    projectA = a.data.id;
    projectB = b.data.id;
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('resolves the nearest marker while walking up the folder tree', async () => {
    const rootLink = await linkWorkspaceTool.execute({ projectId: projectA, path: workspaceDir });
    expect(rootLink.success).toBe(true);
    if (!rootLink.success) return;
    expect(rootLink.data.markerPath).toBe(join(workspaceDir, PROJECT_MARKER_FILE));
    expect(rootLink.data.replaced).toBe(false);

    const fromRoot = await resolveProjectTool.execute({ path: workspaceDir });
    expect(fromRoot.success).toBe(true);
    if (!fromRoot.success) return;
    expect(fromRoot.data.projectId).toBe(projectA);
    expect(fromRoot.data.project.name).toBe('Workspace project A');

    const fromDeep = await resolveProjectTool.execute({ path: deepDir });
    expect(fromDeep.success).toBe(true);
    if (!fromDeep.success) return;
    expect(fromDeep.data.projectId).toBe(projectA);

    const nestedLink = await linkWorkspaceTool.execute({ projectId: projectB, path: nestedDir });
    expect(nestedLink.success).toBe(true);

    const fromDeepNested = await resolveProjectTool.execute({ path: deepDir });
    expect(fromDeepNested.success).toBe(true);
    if (!fromDeepNested.success) return;
    expect(fromDeepNested.data.projectId).toBe(projectB);
    expect(fromDeepNested.data.markerPath).toBe(join(nestedDir, PROJECT_MARKER_FILE));

    const fromRootAgain = await resolveProjectTool.execute({ path: workspaceDir });
    expect(fromRootAgain.success).toBe(true);
    if (!fromRootAgain.success) return;
    expect(fromRootAgain.data.projectId).toBe(projectA);
  });

  it('resolves from a file path inside the workspace', async () => {
    await linkWorkspaceTool.execute({ projectId: projectA, path: workspaceDir });
    const filePath = join(deepDir, 'index.ts');
    await writeFile(filePath, 'export {};\n', 'utf8');

    const result = await resolveProjectTool.execute({ path: filePath });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.projectId).toBe(projectA);
  });

  it('reports missing and invalid markers', async () => {
    const missing = await resolveProjectTool.execute({ path: workspaceDir });
    expect(missing.success).toBe(false);
    expect(missing.code).toBe('NOT_FOUND');

    const invalidDir = join(tempDir, 'broken');
    await mkdir(invalidDir, { recursive: true });
    await writeFile(join(invalidDir, PROJECT_MARKER_FILE), '{ not json', 'utf8');

    const invalid = await resolveProjectTool.execute({ path: invalidDir });
    expect(invalid.success).toBe(false);
    expect(invalid.code).toBe('VALIDATION_ERROR');

    const noProjectIdDir = join(tempDir, 'no-project-id');
    await mkdir(noProjectIdDir, { recursive: true });
    await writeFile(join(noProjectIdDir, PROJECT_MARKER_FILE), JSON.stringify({ projectName: 'x' }), 'utf8');

    const noProjectId = await resolveProjectTool.execute({ path: noProjectIdDir });
    expect(noProjectId.success).toBe(false);
    expect(noProjectId.code).toBe('VALIDATION_ERROR');

    const unknownProjectDir = join(tempDir, 'unknown-project');
    await mkdir(unknownProjectDir, { recursive: true });
    await writeFile(join(unknownProjectDir, PROJECT_MARKER_FILE), JSON.stringify({ projectId: 'proj_missing' }), 'utf8');

    const unknownProject = await resolveProjectTool.execute({ path: unknownProjectDir });
    expect(unknownProject.success).toBe(false);
    expect(unknownProject.code).toBe('NOT_FOUND');
  });

  it('rejects linking an unknown project and reports marker replacement', async () => {
    const unknown = await linkWorkspaceTool.execute({ projectId: 'proj_missing', path: workspaceDir });
    expect(unknown.success).toBe(false);
    expect(unknown.code).toBe('NOT_FOUND');

    const first = await linkWorkspaceTool.execute({ projectId: projectA, path: workspaceDir });
    expect(first.success).toBe(true);
    const second = await linkWorkspaceTool.execute({ projectId: projectB, path: workspaceDir });
    expect(second.success).toBe(true);
    if (!second.success) return;
    expect(second.data.replaced).toBe(true);

    const marker = JSON.parse(await readFile(join(workspaceDir, PROJECT_MARKER_FILE), 'utf8')) as {
      projectId: string;
      projectName: string;
    };
    expect(marker.projectId).toBe(projectB);
    expect(marker.projectName).toBe('Workspace project B');

    const found = await findNearestProjectMarker(workspaceDir);
    expect(found?.projectId).toBe(projectB);
  });
});
