import type { Server } from 'http';

import type { Express } from 'express';

import { createServer } from './server.js';

export interface WebServerOptions {
  port?: number;
  host?: string;
  configure?: (app: Express) => void;
}

function getServerPort(server: Server): number | null {
  const address = server.address();

  if (address && typeof address === 'object' && 'port' in address) {
    return typeof address.port === 'number' ? address.port : null;
  }

  return null;
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });

    const forceCloseServer = server as {
      closeAllConnections?: () => void;
      closeIdleConnections?: () => void;
    };
    forceCloseServer.closeIdleConnections?.();
    forceCloseServer.closeAllConnections?.();
  });
}

/**
 * Local HTTP server entity: serves the web UI, the REST API and the configured extra routes (for example /mcp)
 */
export class WebServer {
  private readonly port: number;
  private readonly host: string;
  private readonly configure?: (app: Express) => void;
  private server: Server | null = null;
  private boundPort: number | null = null;

  constructor(options: WebServerOptions = {}) {
    this.port = options.port ?? 7860;
    this.host = options.host ?? '127.0.0.1';
    this.configure = options.configure;
  }

  /**
   * Port the server is listening on, or null when it is not running
   */
  get runningPort(): number | null {
    return this.boundPort;
  }

  /**
   * Start listening; resolves with the bound port (port 0 picks a free port)
   */
  async start(): Promise<number> {
    if (this.server) {
      return this.boundPort ?? this.port;
    }

    const server = await createServer(this.port, { host: this.host, configure: this.configure });
    this.server = server;
    this.boundPort = getServerPort(server) ?? this.port;
    return this.boundPort;
  }

  /**
   * Stop listening and close open connections
   */
  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    const server = this.server;
    this.server = null;
    this.boundPort = null;
    await closeServer(server);
  }
}
