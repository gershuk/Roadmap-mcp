import { Router, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { McpServer } from './mcp-server.js';

export interface McpRouterOptions {
  createServer?: () => McpServer;
}

/**
 * Express router that serves the MCP streamable HTTP endpoint in stateless mode:
 * every request gets its own server and transport pair
 */
export function createMcpRouter(options: McpRouterOptions = {}): Router {
  const createServer = options.createServer ?? (() => new McpServer());
  const router = Router();

  const handleRequest = async (req: Request, res: Response): Promise<void> => {
    const mcpServer = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

    res.on('close', () => {
      void mcpServer.stop();
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('[roadmap-mcp] MCP request failed:', error);

      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  };

  router.post('/', handleRequest);
  router.get('/', handleRequest);
  router.delete('/', handleRequest);

  return router;
}
