import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface EdgeDescriptionModalProps {
  projectId: string | null;
  viewId: string;
  edgeId: string;
  fromTitle: string;
  toTitle: string;
  initialDescription: string;
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (payload: unknown) => void;
}

const EdgeDescriptionModal: React.FC<EdgeDescriptionModalProps> = ({
  projectId,
  viewId,
  edgeId,
  fromTitle,
  toTitle,
  initialDescription,
  readOnly = false,
  onClose,
  onSaved,
}) => {
  const [description, setDescription] = useState(initialDescription);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setDescription(initialDescription);
  }, [edgeId, initialDescription]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSave = async () => {
    if (readOnly || !projectId) {
      return;
    }

    setIsSaving(true);
    setError('');

    try {
      const res = await fetch(`/api/projects/${projectId}/dependency-views/${viewId}/edges/${edgeId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description }),
      });
      const payload = await res.json() as { success?: boolean; data?: unknown; error?: string };

      if (!res.ok || !payload.success) {
        setError(payload.error ?? 'Failed to save edge description');
        return;
      }

      onSaved(payload.data);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Failed to save edge description');
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Edge description</p>
            <p className="truncate text-sm font-bold text-slate-900">
              {fromTitle}
              <span className="mx-2 text-slate-300">→</span>
              {toTitle}
            </p>
          </div>
          {readOnly && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-amber-700 ring-1 ring-amber-200"
              title="The graph canvas is locked. Unlock it with the closed padlock in the bottom-left corner to edit."
            >
              <span aria-hidden="true">🔒</span>
              Read-only
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 transition-all hover:bg-rose-50 hover:text-rose-500"
            aria-label="Close edge description"
          >
            <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <label className="mb-2 block text-xs font-bold uppercase tracking-widest text-slate-400" htmlFor="edge-description">
            Why this dependency exists
          </label>
          <textarea
            id="edge-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            readOnly={readOnly}
            rows={7}
            placeholder="Explain why the target task is blocked by the source task…"
            className={`w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-100 ${readOnly ? 'cursor-default bg-slate-50' : ''}`}
          />
          {error && <p className="mt-2 text-sm font-medium text-rose-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
          >
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-white shadow-sm shadow-emerald-500/20 transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              {isSaving ? 'Saving...' : 'Save'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default EdgeDescriptionModal;
