import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { McpServer } from './mcp/mcp-server.js';
import { createMcpRouter } from './mcp/mcp-http.js';
import { TaskService } from './services/index.js';
import { WebServer } from './web/web-server.js';

export interface RoadmapAppOptions {
  port?: number;
  host?: string;
  createMcpServer?: () => McpServer;
  webServer?: WebServer;
}

/**
 * Top-level application: owns the HTTP server that serves the web UI, the REST API and the MCP endpoint
 */
export class RoadmapApp {
  private readonly webServer: WebServer;

  constructor(options: RoadmapAppOptions = {}) {
    const port = options.port ?? Number(process.env.PORT ?? '7860');
    const host = options.host ?? process.env.HOST ?? '127.0.0.1';

    if (options.webServer) {
      this.webServer = options.webServer;
      return;
    }

    const mcpRouter = createMcpRouter({ createServer: options.createMcpServer });

    this.webServer = new WebServer({
      port,
      host,
      configure: (app) => {
        app.use('/mcp', mcpRouter);
      },
    });
  }

  /**
   * Port the application is listening on, or null when it is not running
   */
  get runningPort(): number | null {
    return this.webServer.runningPort;
  }

  /**
   * Migrate task descriptions and start the HTTP server (UI, REST API and MCP)
   */
  async start(): Promise<number> {
    await TaskService.migrateDescriptions();
    const port = await this.webServer.start();

    console.error(`Roadmap-mcp is running at http://localhost:${port}`);
    console.error(`  web UI:   http://localhost:${port}/`);
    console.error(`  REST API: http://localhost:${port}/api`);
    console.error(`  MCP:      http://localhost:${port}/mcp`);

    return port;
  }

  /**
   * Stop the HTTP server
   */
  async stop(): Promise<void> {
    await this.webServer.stop();
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1];

  if (!entry) {
    return false;
  }

  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const app = new RoadmapApp();

  const shutdown = (signal: string): void => {
    console.error(`Received ${signal}, shutting down gracefully...`);
    void app.stop().finally(() => process.exit(0));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('uncaughtException', (error) => {
    console.error('Uncaught exception:', error);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
  });

  try {
    await app.start();
  } catch (error) {
    console.error('Failed to start Roadmap-mcp:', error);
    process.exit(1);
  }
}

if (isDirectRun()) {
  void main();
}
