import * as fs from 'fs';
import * as path from 'path';

const PROJECT_FILE_SUFFIX = '.json';
const TEMP_FILE_PREFIX = '.';
const DEBOUNCE_MS = 200;
const POLL_INTERVAL_MS = 2000;

export type ProjectChangeListener = (projectId: string) => void;

/**
 * Watches project JSON files in the storage directory and notifies subscribers about changes.
 * Storage writes are atomic (temp file + rename), so events are debounced per project.
 */
export class ProjectStorageWatcher {
  private readonly resolveDirectory: () => string;
  private listeners: Set<ProjectChangeListener> = new Set();
  private fingerprints: Map<string, string> = new Map();
  private pendingTimers: Map<string, NodeJS.Timeout> = new Map();
  private watcher: fs.FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private started = false;

  constructor(resolveDirectory: () => string) {
    this.resolveDirectory = resolveDirectory;
  }

  /**
   * Subscribe to project changes; the watcher runs while at least one listener is subscribed
   */
  subscribe(listener: ProjectChangeListener): () => void {
    this.listeners.add(listener);

    if (!this.started) {
      this.start();
    }

    return () => {
      this.listeners.delete(listener);

      if (this.listeners.size === 0) {
        this.stop();
      }
    };
  }

  private start(): void {
    this.started = true;
    this.fingerprints.clear();
    const directory = this.resolveDirectory();

    try {
      fs.mkdirSync(directory, { recursive: true });
    } catch (error) {
      console.error('[roadmap-mcp] Failed to prepare storage directory for watching:', error);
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

  private stop(): void {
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
      if (!this.isProjectFile(entry)) {
        continue;
      }

      const projectId = entry.slice(0, -PROJECT_FILE_SUFFIX.length);
      const fingerprint = this.readFingerprint(path.join(directory, entry));
      if (fingerprint) {
        this.fingerprints.set(projectId, fingerprint);
      }
    }
  }

  private isProjectFile(entry: string): boolean {
    return entry.endsWith(PROJECT_FILE_SUFFIX) && !entry.startsWith(TEMP_FILE_PREFIX);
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

    if (!this.isProjectFile(fileName)) {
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

    this.notify(projectId);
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
      if (!this.isProjectFile(entry)) {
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

  private notify(projectId: string): void {
    for (const listener of this.listeners) {
      listener(projectId);
    }
  }
}
