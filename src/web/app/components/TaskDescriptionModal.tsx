import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { MarkdownView } from '../utils/markdown.js';
import TagSelector from './TagSelector.js';

export interface TaskTagOption {
  id: string;
  name: string;
  color: string;
}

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
  onClose: () => void;
  onSaveTask: (taskId: string, patch: TaskUpdatePatch) => Promise<boolean>;
  onCreateTag: (name: string) => Promise<TaskTagOption | null>;
}

interface TaskEditForm {
  title: string;
  status: string;
  priority: string;
  dueDate: string;
  assignee: string;
  tags: string[];
  description: string;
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
  onClose,
  onSaveTask,
  onCreateTag,
}) => {
  const [content, setContent] = useState('');
  const [filePath, setFilePath] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEditing, setIsEditing] = useState(startInEdit);
  const [editForm, setEditForm] = useState<TaskEditForm | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [isCreatingTag, setIsCreatingTag] = useState(false);
  const [createTagError, setCreateTagError] = useState('');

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
    if (!projectId) {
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
  }, [content, projectId, taskId, title]);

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

  const handleCreateTag = useCallback(async () => {
    const name = newTagName.trim();
    if (!name) {
      return;
    }

    setIsCreatingTag(true);
    setCreateTagError('');
    try {
      const created = await onCreateTag(name);
      if (!created) {
        setCreateTagError('Failed to create tag.');
        return;
      }

      setEditForm((prev) => (prev ? { ...prev, tags: [...prev.tags, created.id] } : prev));
      setNewTagName('');
    } catch (requestError) {
      setCreateTagError(requestError instanceof Error ? requestError.message : 'Failed to create tag.');
    } finally {
      setIsCreatingTag(false);
    }
  }, [newTagName, onCreateTag]);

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
            {!isEditing && (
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
              <div>
                <label htmlFor="task-edit-title" className="mb-1 block text-sm font-semibold text-slate-700">
                  Title *
                </label>
                <input
                  id="task-edit-title"
                  type="text"
                  value={editForm.title}
                  onChange={(event) => setEditForm({ ...editForm, title: event.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="task-edit-priority" className="mb-1 block text-sm font-semibold text-slate-700">
                    Priority
                  </label>
                  <select
                    id="task-edit-priority"
                    value={editForm.priority}
                    onChange={(event) => setEditForm({ ...editForm, priority: event.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="task-edit-status" className="mb-1 block text-sm font-semibold text-slate-700">
                    Status
                  </label>
                  <select
                    id="task-edit-status"
                    value={editForm.status}
                    onChange={(event) => setEditForm({ ...editForm, status: event.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="todo">Todo</option>
                    <option value="in-progress">In Progress</option>
                    <option value="review">Review</option>
                    <option value="done">Done</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="task-edit-due-date" className="mb-1 block text-sm font-semibold text-slate-700">
                    Due date
                  </label>
                  <input
                    id="task-edit-due-date"
                    type="date"
                    value={editForm.dueDate}
                    onChange={(event) => setEditForm({ ...editForm, dueDate: event.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label htmlFor="task-edit-assignee" className="mb-1 block text-sm font-semibold text-slate-700">
                    Assignee
                  </label>
                  <input
                    id="task-edit-assignee"
                    type="text"
                    value={editForm.assignee}
                    onChange={(event) => setEditForm({ ...editForm, assignee: event.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>


              <div>
                <p className="mb-2 text-sm font-semibold text-slate-700">Tags</p>
                {tags.length > 0 ? (
                  <TagSelector
                    tags={tags}
                    selectedTagIds={editForm.tags}
                    onChange={(nextTagIds) => setEditForm({ ...editForm, tags: nextTagIds })}
                  />
                ) : (
                  <p className="text-xs text-slate-400">No tags in this project yet.</p>
                )}
                <div className="mt-3 flex items-center gap-2">
                  <input
                    id="task-edit-new-tag"
                    type="text"
                    value={newTagName}
                    onChange={(event) => setNewTagName(event.target.value)}
                    placeholder="New tag name"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateTag()}
                    disabled={isCreatingTag || !newTagName.trim()}
                    className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:text-slate-400"
                  >
                    {isCreatingTag ? 'Creating...' : 'Create tag'}
                  </button>
                </div>
                {createTagError && <p className="mt-2 text-sm font-medium text-rose-600">{createTagError}</p>}
              </div>

              <div>
                <label htmlFor="task-edit-description" className="mb-1 block text-sm font-semibold text-slate-700">
                  Description (markdown)
                </label>
                <textarea
                  id="task-edit-description"
                  value={editForm.description}
                  onChange={(event) => setEditForm({ ...editForm, description: event.target.value })}
                  rows={12}
                  className="w-full rounded-xl border border-slate-200 px-4 py-2.5 font-mono text-xs leading-relaxed focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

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

