import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { MarkdownView } from '../utils/markdown.js';
import TaskFormFields, { type TaskFormValues, type TaskTagOption } from './TaskFormFields.js';

export type { TaskTagOption } from './TaskFormFields.js';

export interface TaskUpdatePatch {
  title?: string;
  description?: string;
  status?: string;
  priority?: string;
  tags?: string[];
  dueDate?: string | null;
  assignee?: string | null;
}

interface TaskDescriptionModalProps {
  projectId: string | null;
  taskId: string;
  title: string;
  tags: TaskTagOption[];
  startInEdit?: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onSaveTask: (taskId: string, patch: TaskUpdatePatch) => Promise<boolean>;
  onCreateTag: (name: string) => Promise<TaskTagOption | null>;
}

function applyHeadingTitle(description: string, title: string): string {
  const lines = description.split('\n');
  const headingIndex = lines.findIndex((line) => line.trim().startsWith('# '));

  if (headingIndex === -1) {
    return `# ${title}\n\n${description}`;
  }

  lines[headingIndex] = `# ${title}`;
  return lines.join('\n');
}

const TaskDescriptionModal: React.FC<TaskDescriptionModalProps> = ({
  projectId,
  taskId,
  title,
  tags,
  startInEdit = false,
  readOnly = false,
  onClose,
  onSaveTask,
  onCreateTag,
}) => {
  const [content, setContent] = useState('');
  const [filePath, setFilePath] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEditing, setIsEditing] = useState(startInEdit && !readOnly);
  const [editForm, setEditForm] = useState<TaskFormValues | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!projectId) {
      return;
    }

    let isCancelled = false;
    setIsLoading(true);
    setError('');

    void (async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}/tasks/${taskId}/description`);
        const payload = await res.json() as {
          success?: boolean;
          data?: { path: string; content: string };
          error?: string;
        };

        if (isCancelled) {
          return;
        }

        if (!payload.success || !payload.data) {
          setError(payload.error ?? 'Failed to load task description');
        } else {
          setContent(payload.data.content);
          setFilePath(payload.data.path);
        }
      } catch (requestError) {
        if (!isCancelled) {
          setError(requestError instanceof Error ? requestError.message : 'Failed to load task description');
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [projectId, taskId]);

  const enterEditMode = useCallback(async () => {
    if (readOnly || !projectId) {
      return;
    }

    setSaveError('');
    try {
      const res = await fetch(`/api/projects/${projectId}`);
      const payload = await res.json() as {
        tasks?: Array<{
          id: string;
          title: string;
          status: string;
          priority: string;
          dueDate: string | null;
          assignee: string | null;
          tags: string[];
        }>;
      };
      const task = payload.tasks?.find((item) => item.id === taskId);

      setEditForm({
        title: task?.title ?? title,
        status: task?.status ?? 'todo',
        priority: task?.priority ?? 'medium',
        dueDate: task?.dueDate ?? '',
        assignee: task?.assignee ?? '',
        tags: task?.tags ?? [],
        description: content,
      });
      setIsEditing(true);
    } catch (requestError) {
      setSaveError(requestError instanceof Error ? requestError.message : 'Failed to load task');
    }
  }, [content, projectId, readOnly, taskId, title]);

  useEffect(() => {
    if (isEditing && !editForm && !isLoading && projectId) {
      void enterEditMode();
    }
  }, [enterEditMode, editForm, isLoading, isEditing, projectId]);

  const handleSave = useCallback(async () => {
    if (!editForm) {
      return;
    }

    const nextTitle = editForm.title.trim();
    if (!nextTitle) {
      setSaveError('Title is required.');
      return;
    }

    const nextDescription = nextTitle === title ? editForm.description : applyHeadingTitle(editForm.description, nextTitle);

    setIsSaving(true);
    setSaveError('');
    try {
      const saved = await onSaveTask(taskId, {
        title: nextTitle,
        description: nextDescription,
        status: editForm.status,
        priority: editForm.priority,
        tags: editForm.tags,
        dueDate: editForm.dueDate.trim() || null,
        assignee: editForm.assignee.trim() || null,
      });

      if (!saved) {
        setSaveError('Failed to save task.');
        return;
      }

      setContent(nextDescription);
      setIsEditing(false);
      setEditForm(null);
      onClose();
    } catch (requestError) {
      setSaveError(requestError instanceof Error ? requestError.message : 'Failed to save task.');
    } finally {
      setIsSaving(false);
    }
  }, [editForm, onClose, onSaveTask, taskId, title]);

  const headerTitle = isEditing && editForm ? editForm.title || 'Edit task' : title;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {isEditing ? 'Edit task' : 'Task description'}
            </p>
            <h2 className="truncate text-lg font-bold text-slate-900">{headerTitle}</h2>
            {filePath && (
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">{filePath}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {readOnly && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-amber-700 ring-1 ring-amber-200"
                title="The graph canvas is locked. Unlock it with the closed padlock in the bottom-left corner to edit."
              >
                <span aria-hidden="true">🔒</span>
                Read-only
              </span>
            )}
            {!isEditing && !readOnly && (
              <button
                type="button"
                onClick={() => void enterEditMode()}
                className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-emerald-500/20 transition-colors hover:bg-emerald-600"
              >
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-300 transition-all hover:bg-rose-50 hover:text-rose-500"
              aria-label="Close task description"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {isLoading && (
            <p className="text-sm text-slate-400">Loading description…</p>
          )}
          {!isLoading && error && (
            <p className="text-sm text-rose-500">{error}</p>
          )}
          {!isLoading && !error && !isEditing && <MarkdownView content={content} />}


          {isEditing && editForm && (
            <div className="space-y-4">
              <TaskFormFields
                form={editForm}
                onChange={setEditForm}
                tags={tags}
                onCreateTag={onCreateTag}
                idPrefix="task-edit"
              />
              {saveError && <p className="text-sm font-medium text-rose-600">{saveError}</p>}
            </div>
          )}
        </div>

        {isEditing && editForm && (
          <div className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4">
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setEditForm(null);
                setSaveError('');
              }}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-white shadow-sm shadow-emerald-500/20 transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              {isSaving ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default TaskDescriptionModal;

