/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { X, Tag as TagIcon, Check } from 'lucide-react';
import { TagCategory, Tag } from '../../types/workflow';
import { StorageService } from '../../lib/storage';

interface BatchTagModalProps {
  selectedWorkflowIds: string[];
  categories: TagCategory[];
  allTags: Tag[];
  onSuccess: () => void;
  onClose: () => void;
}

export const BatchTagModal: React.FC<BatchTagModalProps> = ({
  selectedWorkflowIds,
  categories,
  allTags,
  onSuccess,
  onClose
}) => {
  const [tagsToAdd, setTagsToAdd] = useState<Set<string>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleTag = (tagId: string) => {
    const next = new Set(tagsToAdd);
    if (next.has(tagId)) next.delete(tagId);
    else next.add(tagId);
    setTagsToAdd(next);
  };

  const handleApply = async () => {
    if (tagsToAdd.size === 0) {
      onClose();
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      for (const wfId of selectedWorkflowIds) {
        const existing = await StorageService.getWorkflowTags(wfId);
        const existingIds = new Set(existing.map(e => e.tag.id));
        const combined = [
          ...existing.map(e => ({ tagId: e.tag.id, isAutoDetected: e.isAutoDetected })),
          ...Array.from(tagsToAdd)
            .filter(tId => !existingIds.has(tId))
            .map(tId => ({ tagId: tId, isAutoDetected: false }))
        ];
        await StorageService.setWorkflowTags(wfId, combined);
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '批量应用标签失败，请重试。');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-4 border-b border-border-subtle bg-surface-sidebar flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TagIcon className="w-4 h-4 text-primary-text" />
            <h3 className="text-sm font-bold text-text-strong tabular-nums">
              批量添加标签 ({selectedWorkflowIds.length} 个工作流)
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-state-hover rounded-sm text-text-muted hover:text-text-strong cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[60vh] overflow-y-auto space-y-4">
          <p className="text-xs text-text-muted">
            勾选希望批量赋予选定工作流的标签（已有标签将保留）：
          </p>

          {categories.map(cat => {
            const catTags = allTags.filter(t => t.categoryId === cat.id);
            if (catTags.length === 0) return null;

            return (
              <div key={cat.id} className="space-y-1.5">
                <div className="text-xs font-semibold text-text-strong">
                  <span>{cat.name}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {catTags.map(tag => {
                    const isChecked = tagsToAdd.has(tag.id);
                    return (
                      <button
                        key={tag.id}
                        onClick={() => toggleTag(tag.id)}
                        className={`text-xs px-2.5 py-1 rounded-sm border transition-colors cursor-pointer flex items-center gap-1.5 ${
                          isChecked
                            ? 'bg-primary-soft border-primary-border text-primary-text font-medium'
                            : 'bg-surface-card border-border-base text-text-muted hover:text-text-strong hover:border-border-strong'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 text-primary-text" />}
                        <span>{tag.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-4 border-t border-border-subtle bg-surface-sidebar">
          {error && (
            <p className="mb-2 text-[11px] text-status-danger-text break-words" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-md text-xs text-text-muted hover:text-text-strong bg-surface-card hover:bg-surface-popover border border-border-base cursor-pointer"
          >
            取消
          </button>
          <button
            onClick={handleApply}
            disabled={isSubmitting}
            className="px-4 py-1.5 bg-primary-base hover:bg-primary-hover text-text-on-primary rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? '正在应用...' : `确认赋予 (${tagsToAdd.size})`}
          </button>
          </div>
        </div>
      </div>
    </div>
  );
};
