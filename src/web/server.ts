import express from 'express';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'node:module';
import { existsSync, realpathSync } from 'node:fs';
import type { Server } from 'http';
import { storage } from '../storage/index.js';
import { DependencyViewService, TaskService, TaskTemplateService, TagService } from '../services/index.js';
import { ProjectTemplateService } from '../services/project-template-service.js';
import { ProjectChangeFeed } from './change-feed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Resolve the path to the web app static files using multiple fallback strategies.
 * Handles npx execution, global installation, local development, and bundled execution.
 */
function resolveAppPath(): string {
  const candidates: Array<{ path: string; source: string }> = [];

  try {
    const require = createRequire(import.meta.url);
    const pkgRoot = path.dirname(require.resolve('../../package.json'));
    candidates.push({ path: path.join(pkgRoot, 'dist/web/app'), source: 'package.json resolve' });
  } catch {
    // Package.json not resolvable
  }

  // Primary path when bundled: __dirname = dist/, so dist/web/app is correct
  candidates.push({ path: path.join(__dirname, 'web/app'), source: '__dirname/web/app' });
  candidates.push({ path: path.join(__dirname, 'app'), source: '__dirname relative' });
  candidates.push({ path: path.join(process.cwd(), 'dist/web/app'), source: 'process.cwd()' });
  candidates.push({ path: path.join(__dirname, '../web/app'), source: '__dirname/../web/app' });

  for (const { path: candidatePath, source } of candidates) {
    const indexPath = path.join(candidatePath, 'index.html');
    if (existsSync(indexPath)) {
      console.error(`[roadmap-mcp] Static files found at: ${candidatePath} (via ${source})`);
      return candidatePath;
    }
  }

  const triedPaths = candidates.map(c => `  - ${c.path} (${c.source})`).join('\n');
  throw new Error(
    `Cannot find web app static files.\n\n` +
    `Tried:\n${triedPaths}\n\n` +
    `Ensure the package is installed correctly and web assets exist.`
  );
}

const tagService = new TagService(storage);
const dependencyViewService = new DependencyViewService(storage);

function unwrapDependencyViewMutation(data: unknown): unknown {
  if (typeof data !== 'object' || data === null || !('view' in data)) {
    return data;
  }

  return (data as { view: unknown }).view;
}

function normalizeRepositoryUrl(repository: string | undefined): string | null {
  if (!repository) {
    return null;
  }

  if (repository.startsWith('git@github.com:')) {
    return `https://github.com/${repository.slice('git@github.com:'.length).replace(/\.git$/, '')}`;
  }

  return repository.replace(/^git\+/, '').replace(/\.git$/, '');
}

function resolveAppMetadata(): { version: string; repositoryUrl: string } {
  const fallback = {
    version: '0.0.0',
    repositoryUrl: 'https://github.com/gershuk/Roadmap-mcp',
  };

  const candidates: string[] = [];

  try {
    const require = createRequire(import.meta.url);
    try {
      const pkgRoot = path.dirname(require.resolve('../../package.json'));
      candidates.push(path.join(pkgRoot, 'package.json'));
    } catch {
    }

    candidates.push(path.join(process.cwd(), 'package.json'));
    candidates.push(path.join(__dirname, '../../package.json'));
    candidates.push(path.join(__dirname, '../package.json'));

    for (const candidate of candidates) {
      if (!existsSync(candidate)) {
        continue;
      }

      const pkg = require(candidate) as {
        version?: string;
        repository?: string | { url?: string };
        homepage?: string;
      };
      const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;

      return {
        version: pkg.version ?? fallback.version,
        repositoryUrl: normalizeRepositoryUrl(repository) ?? pkg.homepage ?? fallback.repositoryUrl,
      };
    }
  } catch {
  }

  return fallback;
}

const appMetadata = resolveAppMetadata();

export function createServer(port: number = 7860): Promise<Server> {
  return new Promise((resolve, reject) => {
    const app = express();
    const changeFeed = new ProjectChangeFeed(() => storage.getStorageDir());

    app.use(express.json());

    app.get('/api/meta', (_req, res) => {
      res.json(appMetadata);
    });

    app.get('/api/events', (req, res) => {
      changeFeed.registerClient(req, res);
    });

    app.get('/api/projects', async (_req, res) => {
      try {
        const projects = await storage.listProjects();
        res.json(projects);
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/projects/:id', async (req, res) => {
      try {
        const project = await storage.readProject(req.params.id);
        if (!project) {
          res.status(404).json({ error: 'Project not found' });
          return;
        }
        res.json(project);
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/projects/:projectId/dependency-views', async (req, res) => {
      try {
        const result = await dependencyViewService.list(req.params.projectId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.post('/api/projects/:projectId/dependency-views', async (req, res) => {
      try {
        const result = await dependencyViewService.create(req.params.projectId, req.body);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/projects/:projectId/dependency-views/:viewId', async (req, res) => {
      try {
        const result = await dependencyViewService.get(req.params.projectId, req.params.viewId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/projects/:projectId/dependency-views/:viewId', async (req, res) => {
      try {
        const result = await dependencyViewService.update(req.params.projectId, req.params.viewId, req.body);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.delete('/api/projects/:projectId/dependency-views/:viewId', async (req, res) => {
      try {
        const result = await dependencyViewService.delete(req.params.projectId, req.params.viewId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.post('/api/projects/:projectId/dependency-views/:viewId/nodes', async (req, res) => {
      try {
        const result = await dependencyViewService.addNode(req.params.projectId, req.params.viewId, req.body);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/projects/:projectId/dependency-views/:viewId/nodes/:taskId', async (req, res) => {
      try {
        const result = await dependencyViewService.updateNode(
          req.params.projectId,
          req.params.viewId,
          req.params.taskId,
          req.body
        );
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/projects/:projectId/dependency-views/:viewId/nodes', async (req, res) => {
      try {
        const result = await dependencyViewService.batchUpdateNodes(
          req.params.projectId,
          req.params.viewId,
          req.body
        );
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.delete('/api/projects/:projectId/dependency-views/:viewId/nodes/:taskId', async (req, res) => {
      try {
        const result = await dependencyViewService.removeNode(req.params.projectId, req.params.viewId, req.params.taskId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.post('/api/projects/:projectId/dependency-views/:viewId/edges', async (req, res) => {
      try {
        const result = await dependencyViewService.addEdge(req.params.projectId, req.params.viewId, req.body);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/projects/:projectId/dependency-views/:viewId/edges/:edgeId', async (req, res) => {
      try {
        const result = await dependencyViewService.updateEdge(
          req.params.projectId,
          req.params.viewId,
          req.params.edgeId,
          req.body
        );
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.delete('/api/projects/:projectId/dependency-views/:viewId/edges/:edgeId', async (req, res) => {
      try {
        const result = await dependencyViewService.removeEdge(req.params.projectId, req.params.viewId, req.params.edgeId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: unwrapDependencyViewMutation(result.data) });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/projects/:projectId/dependency-views/:viewId/analyze', async (req, res) => {
      try {
        const result = await dependencyViewService.analyze(req.params.projectId, req.params.viewId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/tasks', async (req, res) => {
      try {
        const filters: Record<string, unknown> = { ...req.query };

        // Convert includeCompleted from string to boolean
        if (filters.includeCompleted !== undefined) {
          filters.includeCompleted = filters.includeCompleted === 'true';
        }

        const tasks = await storage.searchTasks(filters as any);
        res.json(tasks);
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/task-templates', async (_req, res) => {
      try {
        const result = await TaskTemplateService.list();
        if (!result.success) {
          res.status(500).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.post('/api/task-templates', async (req, res) => {
      try {
        const result = await TaskTemplateService.save(req.body);
        if (!result.success) {
          const statusCode = result.code === 'VALIDATION_ERROR' ? 400 : 500;
          res.status(statusCode).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.delete('/api/task-templates/:name', async (req, res) => {
      try {
        const result = await TaskTemplateService.remove(req.params.name);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.get('/api/task-templates/:name', async (req, res) => {
      try {
        const result = await TaskTemplateService.get(req.params.name);
        if (!result.success) {
          res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.get('/api/project-templates', async (_req, res) => {
      try {
        const result = await ProjectTemplateService.list();
        if (!result.success) {
          res.status(500).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.get('/api/project-templates/:name', async (req, res) => {
      try {
        const result = await ProjectTemplateService.get(req.params.name);
        if (!result.success) {
          res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.post('/api/project-templates/:name/apply', async (req, res) => {
      try {
        const result = await ProjectTemplateService.apply({
          templateName: req.params.name,
          projectName: req.body?.projectName,
          projectId: req.body?.projectId,
          description: req.body?.description,
          startDate: req.body?.startDate,
          targetDate: req.body?.targetDate,
        });
        if (!result.success) {
          res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.post('/api/project-templates/save-from-project', async (req, res) => {
      try {
        const result = await ProjectTemplateService.saveProject({
          projectId: req.body?.projectId,
          templateName: req.body?.templateName,
          description: req.body?.description,
        });
        if (!result.success) {
          res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.delete('/api/project-templates/:name', async (req, res) => {
      try {
        const result = await ProjectTemplateService.remove(req.params.name);
        if (!result.success) {
          res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.post('/api/projects/:projectId/tasks/from-template', async (req, res) => {
      try {
        const result = await TaskTemplateService.createTask(req.params.projectId, req.body?.templateName ?? '', {
          title: req.body?.title,
          priority: req.body?.priority,
          tags: req.body?.tags,
        });
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ success: false, error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.get('/api/projects/:projectId/tasks/:taskId/description', async (req, res) => {
      try {
        const description = await storage.readTaskDescription(req.params.projectId, req.params.taskId);
        if (!description) {
          res.status(404).json({ success: false, error: 'Task not found' });
          return;
        }
        res.json({ success: true, data: description });
      } catch (error) {
        res.status(500).json({ success: false, error: (error as Error).message });
      }
    });

    app.post('/api/projects', async (req, res) => {
      try {
        const project = await storage.createProject(req.body);
        res.json({ success: true, data: project });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/projects', async (req, res) => {
      try {
        const { projectId, ...updateData } = req.body;
        const project = await storage.updateProject(projectId, updateData);
        res.json({ success: true, data: project });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.delete('/api/projects', async (req, res) => {
      try {
        const { projectId } = req.query;
        await storage.deleteProject(projectId as string);
        res.json({ success: true });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.post('/api/tasks', async (req, res) => {
      try {
        const { projectId, ...taskData } = req.body;
        const result = await TaskService.create(projectId, taskData);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/tasks', async (req, res) => {
      try {
        const { projectId, taskId, ...updateData } = req.body;
        const result = await TaskService.update(projectId, taskId, updateData);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.delete('/api/tasks', async (req, res) => {
      try {
        const { projectId, taskId } = req.query;
        const result = await TaskService.delete(projectId as string, taskId as string);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.post('/api/projects/:projectId/tags', async (req, res) => {
      try {
        const { projectId } = req.params;
        const result = await tagService.create(projectId, req.body);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/projects/:projectId/tags', async (req, res) => {
      try {
        const { projectId } = req.params;
        const result = await tagService.list(projectId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.put('/api/projects/:projectId/tags/:tagId', async (req, res) => {
      try {
        const { projectId, tagId } = req.params;
        const result = await tagService.update(projectId, tagId, req.body);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.delete('/api/projects/:projectId/tags/:tagId', async (req, res) => {
      try {
        const { projectId, tagId } = req.params;
        const result = await tagService.delete(projectId, tagId);
        if (!result.success) {
          const statusCode = result.code === 'NOT_FOUND' ? 404 : 400;
          res.status(statusCode).json({ error: result.error });
          return;
        }
        res.json({ success: true, data: result.data });
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.get('/api/backup', async (_req, res) => {
      try {
        const backup = await storage.exportAllData();
        const filename = `roadmap-mcp-backup-${new Date().toISOString().split('T')[0]}.json`;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.json(backup);
      } catch (error) {
        res.status(500).json({ error: (error as Error).message });
      }
    });

    app.post('/api/backup', async (req, res) => {
      try {
        const result = await storage.importAllData(req.body);
        res.json(result);
      } catch (error) {
        res.status(400).json({
          success: false,
          error: (error as Error).message,
        });
      }
    });

    const distPath = resolveAppPath();
    app.use(express.static(distPath));

    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({ error: 'API not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });

    const server = app.listen(port, '127.0.0.1');
    const closeServer = server.close.bind(server);

    server.close = (callback?: (err?: Error) => void): Server => {
      changeFeed.stop();
      return closeServer(callback);
    };

    server.once('close', () => {
      changeFeed.stop();
    });

    server.once('listening', () => {
      changeFeed.start();
      void storage.migrateTaskDescriptions().catch((error) => {
        console.error('[roadmap-mcp] Failed to migrate task descriptions:', error);
      });
      const address = server.address();
      const boundPort = address && typeof address === 'object' ? address.port : port;
      console.error(`Web interface server running at http://localhost:${boundPort}`);
      resolve(server);
    });

    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        reject(new Error(`Port ${port} is already in use`));
        return;
      }

      reject(error);
    });
  });
}

function isDirectRun(): boolean {
  const entry = process.argv[1];

  if (!entry) {
    return false;
  }

  if (entry.endsWith('server.js')) {
    return true;
  }

  try {
    return realpathSync(entry).endsWith('server.js');
  } catch {
    return false;
  }
}

// Start server if run directly
if (isDirectRun()) {
  const port = parseInt(process.argv[2] || '7860', 10);
  createServer(port).catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
