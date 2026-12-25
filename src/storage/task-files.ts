import * as fs from 'fs/promises';
import * as path from 'path';

const TASK_FILE_EXTENSION = '.md';

const INVALID_SEGMENTS = ['..', '/', '\\', ':', '\0'];

function assertSafeSegment(value: string, label: string): void {
  if (!value) {
    throw new Error(`Invalid ${label}: value is required`);
  }

  for (const invalidSegment of INVALID_SEGMENTS) {
    if (value.includes(invalidSegment)) {
      throw new Error(`Invalid ${label} '${value}'`);
    }
  }
}

/**
 * Check whether a task description value is a relative path to a task description file
 */
export function isTaskDescriptionPath(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }

  return /^[^/\\]+\/[^/\\]+\.md$/.test(value.trim());
}

/**
 * Build the storage-relative path of a task description file
 */
export function getTaskFileRelativePath(projectId: string, taskId: string): string {
  assertSafeSegment(projectId, 'Project ID');
  assertSafeSegment(taskId, 'Task ID');

  return `${projectId}/${taskId}${TASK_FILE_EXTENSION}`;
}

function resolveWithinStorage(storageDir: string, relativePath: string): string {
  const storageRoot = path.resolve(storageDir);
  const resolvedPath = path.resolve(storageRoot, relativePath);
  const relativeToRoot = path.relative(storageRoot, resolvedPath);

  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    throw new Error(`Invalid task file path '${relativePath}'`);
  }

  return resolvedPath;
}

/**
 * Resolve the absolute path of a task description file
 */
function resolveTaskFilePath(storageDir: string, projectId: string, taskId: string): string {
  return resolveWithinStorage(storageDir, getTaskFileRelativePath(projectId, taskId));
}

async function writeTextFile(filePath: string, content: string): Promise<void> {
  await fs.writeFile(filePath, content.endsWith('\n') ? content : `${content}\n`, 'utf-8');
}

/**
 * Write a task description file and return its storage-relative path
 */
export async function writeTaskFile(storageDir: string, projectId: string, taskId: string, content: string): Promise<string> {
  const filePath = resolveTaskFilePath(storageDir, projectId, taskId);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await writeTextFile(filePath, content);

  return getTaskFileRelativePath(projectId, taskId);
}

/**
 * Read a task description file by its storage-relative path
 */
export async function readTaskFile(storageDir: string, relativePath: string): Promise<string | null> {
  try {
    const filePath = resolveWithinStorage(storageDir, relativePath);
    return await fs.readFile(filePath, 'utf-8');
  } catch (error) {
    if (error instanceof Error && error.message.includes('ENOENT')) {
      return null;
    }
    throw error;
  }
}

/**
 * Delete a task description file, ignoring missing files
 */
export async function deleteTaskFile(storageDir: string, projectId: string, taskId: string): Promise<void> {
  const filePath = resolveTaskFilePath(storageDir, projectId, taskId);

  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (!(error instanceof Error && error.message.includes('ENOENT'))) {
      throw error;
    }
  }
}

/**
 * Delete every task description file of a project
 */
export async function deleteProjectTaskFiles(storageDir: string, projectId: string): Promise<void> {
  assertSafeSegment(projectId, 'Project ID');
  const directory = resolveWithinStorage(storageDir, projectId);

  await fs.rm(directory, { recursive: true, force: true });
}

/**
 * Collect every task description file of the storage as storage-relative path -> content
 */
export async function readAllTaskFiles(storageDir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  let projectDirectories: string[];

  try {
    const entries = await fs.readdir(storageDir, { withFileTypes: true });
    projectDirectories = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return files;
  }

  for (const projectDirectory of projectDirectories) {
    let taskFiles: string[];

    try {
      taskFiles = await fs.readdir(path.join(storageDir, projectDirectory));
    } catch {
      continue;
    }

    for (const taskFile of taskFiles) {
      if (!taskFile.endsWith(TASK_FILE_EXTENSION)) {
        continue;
      }

      const relativePath = `${projectDirectory}/${taskFile}`;
      const content = await readTaskFile(storageDir, relativePath);
      if (content !== null) {
        files[relativePath] = content;
      }
    }
  }

  return files;
}

/**
 * Restore task description files from storage-relative path -> content entries
 */
export async function writeTaskFiles(storageDir: string, files: Record<string, string>): Promise<number> {
  let written = 0;

  for (const [relativePath, content] of Object.entries(files)) {
    if (!isTaskDescriptionPath(relativePath)) {
      continue;
    }

    const filePath = resolveWithinStorage(storageDir, relativePath);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await writeTextFile(filePath, content);
    written += 1;
  }

  return written;
}
