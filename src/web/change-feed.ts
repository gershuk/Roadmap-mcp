import type { Request, Response } from 'express';

import { ProjectEventsService } from '../services/index.js';

const HEARTBEAT_INTERVAL_MS = 20000;
const RETRY_MS = 3000;

export type ProjectChangeSubscription = (listener: (projectId: string) => void) => () => void;

function formatEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Broadcasts project changes from the storage change watcher to connected SSE clients
 */
export class ProjectChangeFeed {
  private readonly subscribeToChanges: ProjectChangeSubscription;
  private clients: Set<Response> = new Set();
  private heartbeats: Map<Response, NodeJS.Timeout> = new Map();
  private unsubscribe: (() => void) | null = null;
  private started = false;

  constructor(subscribeToChanges: ProjectChangeSubscription = (listener) => ProjectEventsService.subscribe(listener)) {
    this.subscribeToChanges = subscribeToChanges;
  }

  /**
   * Start listening to storage changes
   */
  start(): void {
    if (this.started) {
      return;
    }

    this.started = true;
    this.unsubscribe = this.subscribeToChanges((projectId) => this.broadcast(projectId));
  }

  /**
   * Stop listening to storage changes and close every connected client
   */
  stop(): void {
    this.started = false;

    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }

    for (const heartbeat of this.heartbeats.values()) {
      clearInterval(heartbeat);
    }
    this.heartbeats.clear();

    for (const client of this.clients) {
      if (!client.writableEnded) {
        client.end();
      }
    }
    this.clients.clear();
  }

  /**
   * Register an SSE client and keep the connection open until it closes
   */
  registerClient(req: Request, res: Response): void {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    res.write(`retry: ${RETRY_MS}\n\n`);
    res.write(formatEvent('hello', { serverTime: new Date().toISOString() }));

    this.clients.add(res);

    const heartbeat = setInterval(() => this.write(res, ': ping\n\n'), HEARTBEAT_INTERVAL_MS);
    heartbeat.unref?.();
    this.heartbeats.set(res, heartbeat);

    req.on('close', () => {
      clearInterval(heartbeat);
      this.heartbeats.delete(res);
      this.clients.delete(res);
    });
  }

  private write(client: Response, chunk: string): void {
    if (client.writableEnded || client.destroyed) {
      return;
    }

    client.write(chunk);
  }

  private broadcast(projectId: string): void {
    if (this.clients.size === 0) {
      return;
    }

    const payload = formatEvent('project-changed', {
      projectId,
      updatedAt: new Date().toISOString(),
    });

    for (const client of this.clients) {
      this.write(client, payload);
    }
  }
}
