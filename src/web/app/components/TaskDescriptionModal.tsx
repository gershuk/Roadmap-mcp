import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { MarkdownView } from '../utils/markdown.js';

interface TaskDescriptionModalProps {
  projectId: string | null;
  taskId: string;
  title: string;
  onClose: () => void;
}

const TaskDescriptionModal: React.FC<TaskDescriptionModalProps> = ({
  projectId,
  taskId,
  title,
  onClose,
}) => {
  const [content, setContent] = useState('');
  const [filePath, setFilePath] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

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

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Task description</p>
            <h2 className="truncate text-lg font-bold text-slate-900">{title}</h2>
            {filePath && (
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">{filePath}</p>
            )}
          </div>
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

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {isLoading && (
            <p className="text-sm text-slate-400">Loading description…</p>
          )}
          {!isLoading && error && (
            <p className="text-sm text-rose-500">{error}</p>
          )}
          {!isLoading && !error && <MarkdownView content={content} />}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default TaskDescriptionModal;
