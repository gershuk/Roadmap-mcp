import React, { useState } from 'react';

import type { Tag } from '../../../models/index.js';
import TagBadge from './TagBadge.js';

interface TagSelectorProps {
  tags: Array<Pick<Tag, 'id' | 'name' | 'color'>>;
  selectedTagIds: string[];
  onChange: (selectedTagIds: string[]) => void;
  onCreateTag?: (name: string) => Promise<Pick<Tag, 'id' | 'name' | 'color'> | null>;
  className?: string;
}

/**
 * TagSelector component for selecting multiple tags.
 * Displays all available tags and highlights selected ones.
 */
const TagSelector: React.FC<TagSelectorProps> = ({ tags, selectedTagIds, onChange, onCreateTag, className = '' }) => {
  const [newTagName, setNewTagName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState('');

  const handleToggleTag = (tagId: string) => {
    const isSelected = selectedTagIds.includes(tagId);
    if (isSelected) {
      onChange(selectedTagIds.filter((id) => id !== tagId));
    } else {
      onChange([...selectedTagIds, tagId]);
    }
  };

  const handleCreateTag = async () => {
    if (!onCreateTag) {
      return;
    }

    const name = newTagName.trim();
    if (!name) {
      return;
    }

    setIsCreating(true);
    setError('');
    try {
      const created = await onCreateTag(name);
      if (!created) {
        setError('Failed to create tag.');
        return;
      }

      onChange([...selectedTagIds, created.id]);
      setNewTagName('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Failed to create tag.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => {
          const isSelected = selectedTagIds.includes(tag.id);
          return (
            <TagBadge
              key={tag.id}
              name={tag.name}
              color={tag.color}
              variant={isSelected ? 'solid' : 'outline'}
              onClick={() => handleToggleTag(tag.id)}
              className="select-none"
            />
          );
        })}
      </div>
      {onCreateTag && (
        <>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(event) => setNewTagName(event.target.value)}
              placeholder="New tag name"
              className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            <button
              type="button"
              onClick={() => void handleCreateTag()}
              disabled={isCreating || !newTagName.trim()}
              className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
            >
              {isCreating ? 'Creating...' : 'Create tag'}
            </button>
          </div>
          {error && <p className="mt-1 text-xs font-medium text-rose-600">{error}</p>}
        </>
      )}
    </div>
  );
};

export default TagSelector;
