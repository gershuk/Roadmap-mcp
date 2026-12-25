import { McpServer } from '../mcp/mcp-server.js';
import { createMcpRouter } from '../mcp/mcp-http.js';
import { storage } from '../storage/index.js';
import { WebServer } from '../web/web-server.js';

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
    await storage.migrateTaskDescriptions();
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
