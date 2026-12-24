import React, { useCallback, useState } from 'react';

import SelectMenu, { type SelectMenuItem } from './SelectMenu.js';
import TagSelector from './TagSelector.js';

export interface TaskTagOption {
  id: string;
  name: string;
  color: string;
}

const PRIORITY_ITEMS: SelectMenuItem[] = [
  { value: 'critical', label: 'Critical', color: '#dc2626' },
  { value: 'high', label: 'High', color: '#d97706' },
  { value: 'medium', label: 'Medium', color: '#3b82f6' },
  { value: 'low', label: 'Low', color: '#10b981' },
];

const STATUS_ITEMS: SelectMenuItem[] = [
  { value: 'todo', label: 'TODO', color: '#94a3b8' },
  { value: 'in-progress', label: 'In Progress', color: '#3b82f6' },
  { value: 'review', label: 'Review', color: '#f59e0b' },
  { value: 'done', label: 'Done', color: '#10b981' },
];

export interface TaskFormValues {
  title: string;
  status: string;
  priority: string;
  dueDate: string;
  assignee: string;
  tags: string[];
  description: string;
}

interface TaskFormFieldsProps {
  form: TaskFormValues;
  onChange: (next: TaskFormValues) => void;
  tags: TaskTagOption[];
  onCreateTag: (name: string) => Promise<TaskTagOption | null>;
  idPrefix: string;
}

const TaskFormFields: React.FC<TaskFormFieldsProps> = ({
  form,
  onChange,
  tags,
  onCreateTag,
  idPrefix,
}) => {
  const [newTagName, setNewTagName] = useState('');
  const [isCreatingTag, setIsCreatingTag] = useState(false);
  const [createTagError, setCreateTagError] = useState('');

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

      onChange({ ...form, tags: [...form.tags, created.id] });
      setNewTagName('');
    } catch (requestError) {
      setCreateTagError(requestError instanceof Error ? requestError.message : 'Failed to create tag.');
    } finally {
      setIsCreatingTag(false);
    }
  }, [form, newTagName, onChange, onCreateTag]);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${idPrefix}-title`} className="mb-1 block text-sm font-semibold text-slate-700">
          Title *
        </label>
        <input
          id={`${idPrefix}-title`}
          type="text"
          value={form.title}
          onChange={(event) => onChange({ ...form, title: event.target.value })}
          className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-700">
            Priority
          </label>
          <SelectMenu
            label="Set Priority"
            value={form.priority}
            items={PRIORITY_ITEMS}
            onSelect={(value) => onChange({ ...form, priority: value })}
            menuWidth={200}
            triggerClassName="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            trigger={
              <span className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: PRIORITY_ITEMS.find((item) => item.value === form.priority)?.color ?? '#cbd5e1' }}
                />
                {PRIORITY_ITEMS.find((item) => item.value === form.priority)?.label ?? form.priority}
                <svg aria-hidden="true" className="h-3 w-3 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" d="M19 9l-7 7-7-7" />
                </svg>
              </span>
            }
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-700">
            Status
          </label>
          <SelectMenu
            label="Set Status"
            value={form.status}
            items={STATUS_ITEMS}
            onSelect={(value) => onChange({ ...form, status: value })}
            menuWidth={200}
            triggerClassName="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            trigger={
              <span className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: STATUS_ITEMS.find((item) => item.value === form.status)?.color ?? '#cbd5e1' }}
                />
                {STATUS_ITEMS.find((item) => item.value === form.status)?.label ?? form.status}
                <svg aria-hidden="true" className="h-3 w-3 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" d="M19 9l-7 7-7-7" />
                </svg>
              </span>
            }
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-due-date`} className="mb-1 block text-sm font-semibold text-slate-700">
            Due date
          </label>
          <input
            id={`${idPrefix}-due-date`}
            type="date"
            value={form.dueDate}
            onChange={(event) => onChange({ ...form, dueDate: event.target.value })}
            className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-assignee`} className="mb-1 block text-sm font-semibold text-slate-700">
            Assignee
          </label>
          <input
            id={`${idPrefix}-assignee`}
            type="text"
            value={form.assignee}
            onChange={(event) => onChange({ ...form, assignee: event.target.value })}
            className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold text-slate-700">Tags</p>
        {tags.length > 0 ? (
          <TagSelector
            tags={tags}
            selectedTagIds={form.tags}
            onChange={(nextTagIds) => onChange({ ...form, tags: nextTagIds })}
          />
        ) : (
          <p className="text-xs text-slate-400">No tags in this project yet.</p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <input
            id={`${idPrefix}-new-tag`}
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
        <label htmlFor={`${idPrefix}-description`} className="mb-1 block text-sm font-semibold text-slate-700">
          Description (markdown)
        </label>
        <textarea
          id={`${idPrefix}-description`}
          value={form.description}
          onChange={(event) => onChange({ ...form, description: event.target.value })}
          rows={12}
          className="w-full rounded-xl border border-slate-200 px-4 py-2.5 font-mono text-xs leading-relaxed focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>
    </div>
  );
};

export default TaskFormFields;

