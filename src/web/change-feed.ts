import * as fs from 'fs';
import * as path from 'path';
import type { Request, Response } from 'express';

const PROJECT_FILE_SUFFIX = '.json';
const TEMP_FILE_PREFIX = '.';
const DEBOUNCE_MS = 200;
const POLL_INTERVAL_MS = 2000;
const HEARTBEAT_INTERVAL_MS = 20000;
const RETRY_MS = 3000;

function formatEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Watches the project storage directory and broadcasts changes to connected SSE clients.
 * Storage writes are atomic (temp file + rename), so events are debounced per project.
 */
export class ProjectChangeFeed {
  private readonly resolveDirectory: () => string;
  private clients: Set<Response> = new Set();
  private heartbeats: Map<Response, NodeJS.Timeout> = new Map();
  private fingerprints: Map<string, string> = new Map();
  private pendingTimers: Map<string, NodeJS.Timeout> = new Map();
  private watcher: fs.FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private started = false;

  constructor(resolveDirectory: () => string) {
    this.resolveDirectory = resolveDirectory;
  }

  /**
   * Start watching the storage directory
   */
  start(): void {
    if (this.started) {
      return;
    }

    this.started = true;
    const directory = this.resolveDirectory();

    try {
      fs.mkdirSync(directory, { recursive: true });
    } catch (error) {
      console.error('[roadmap-skill] Failed to prepare storage directory for watching:', error);
    }

    this.primeFingerprints(directory);

    try {
      this.watcher = fs.watch(directory, { persistent: false }, (_eventType, filename) => {
        this.handleFileName(filename ? filename.toString() : null);
      });
      this.watcher.on('error', () => {
        this.closeWatcher();
        this.startPolling();
      });
    } catch {
      this.startPolling();
    }
  }

  /**
   * Stop watching and close every connected client
   */
  stop(): void {
    this.started = false;
    this.closeWatcher();

    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }

    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();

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

  private closeWatcher(): void {
    if (!this.watcher) {
      return;
    }

    this.watcher.close();
    this.watcher = null;
  }

  private primeFingerprints(directory: string): void {
    let entries: string[];

    try {
      entries = fs.readdirSync(directory);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.endsWith(PROJECT_FILE_SUFFIX) || entry.startsWith(TEMP_FILE_PREFIX)) {
        continue;
      }

      const projectId = entry.slice(0, -PROJECT_FILE_SUFFIX.length);
      const fingerprint = this.readFingerprint(path.join(directory, entry));
      if (fingerprint) {
        this.fingerprints.set(projectId, fingerprint);
      }
    }
  }

  private readFingerprint(filePath: string): string | null {
    try {
      const stats = fs.statSync(filePath);
      return `${stats.mtimeMs}:${stats.size}`;
    } catch {
      return null;
    }
  }

  private handleFileName(fileName: string | null): void {
    if (!fileName) {
      for (const projectId of Array.from(this.fingerprints.keys())) {
        this.scheduleCheck(projectId);
      }
      return;
    }

    if (fileName.startsWith(TEMP_FILE_PREFIX) || !fileName.endsWith(PROJECT_FILE_SUFFIX)) {
      return;
    }

    this.scheduleCheck(fileName.slice(0, -PROJECT_FILE_SUFFIX.length));
  }

  private scheduleCheck(projectId: string): void {
    if (this.pendingTimers.has(projectId)) {
      return;
    }

    const timer = setTimeout(() => {
      this.pendingTimers.delete(projectId);
      this.checkProject(projectId);
    }, DEBOUNCE_MS);
    timer.unref?.();
    this.pendingTimers.set(projectId, timer);
  }

  private checkProject(projectId: string): void {
    const filePath = path.join(this.resolveDirectory(), `${projectId}${PROJECT_FILE_SUFFIX}`);
    const fingerprint = this.readFingerprint(filePath) ?? 'missing';

    if (this.fingerprints.get(projectId) === fingerprint) {
      return;
    }

    if (fingerprint === 'missing') {
      this.fingerprints.delete(projectId);
    } else {
      this.fingerprints.set(projectId, fingerprint);
    }

    this.broadcast(projectId);
  }

  private startPolling(): void {
    if (this.pollTimer) {
      return;
    }

    this.pollTimer = setInterval(() => this.pollDirectory(), POLL_INTERVAL_MS);
    this.pollTimer.unref?.();
  }

  private pollDirectory(): void {
    let entries: string[];

    try {
      entries = fs.readdirSync(this.resolveDirectory());
    } catch {
      return;
    }

    const seen = new Set<string>();

    for (const entry of entries) {
      if (!entry.endsWith(PROJECT_FILE_SUFFIX) || entry.startsWith(TEMP_FILE_PREFIX)) {
        continue;
      }

      const projectId = entry.slice(0, -PROJECT_FILE_SUFFIX.length);
      seen.add(projectId);
      this.checkProject(projectId);
    }

    for (const projectId of Array.from(this.fingerprints.keys())) {
      if (!seen.has(projectId)) {
        this.checkProject(projectId);
      }
    }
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
