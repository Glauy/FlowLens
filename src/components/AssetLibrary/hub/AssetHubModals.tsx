/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Trash2, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { AssetRecord, AssetType, AssetUsage } from '../../../types/workflow';
import { formatAssetSize } from './assetMediaUtils';

interface AssetHubBannersProps {
  isConfirmingCleanup: boolean;
  unusedCount: number;
  unusedTotalBytes: number;
  isCleaningUnused: boolean;
  onViewUnused: () => void;
  onCancelCleanup: () => void;
  onConfirmCleanup: () => void;
  hubBanner: { type: 'success' | 'info' | 'warning'; text: string } | null;
  onDismissBanner: () => void;
}

export const AssetHubBanners: React.FC<AssetHubBannersProps> = ({
  isConfirmingCleanup,
  unusedCount,
  unusedTotalBytes,
  isCleaningUnused,
  onViewUnused,
  onCancelCleanup,
  onConfirmCleanup,
  hubBanner,
  onDismissBanner
}) => {
  return (
    <>
      {isConfirmingCleanup && unusedCount > 0 && (
        <div className="p-3 rounded-lg bg-status-warning-soft border border-status-warning-border flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-status-warning-text min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="leading-snug">
              当前检测到 <strong>{unusedCount}</strong> 个未绑定任何工作流或封面的闲置素材
              {unusedTotalBytes > 0 ? `（约 ${formatAssetSize(unusedTotalBytes)}）` : ''}。确认安全清理吗？此操作无法撤销。
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onViewUnused}
              className="h-7 px-2.5 rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-text-base cursor-pointer"
            >
              先查看清单
            </button>
            <button
              type="button"
              onClick={onCancelCleanup}
              className="h-7 px-2.5 rounded-md bg-surface-card hover:bg-state-hover border border-border-base text-text-muted cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={isCleaningUnused}
              onClick={onConfirmCleanup}
              className="h-7 px-3 rounded-md bg-status-danger-text hover:opacity-90 disabled:opacity-50 text-text-on-primary font-medium cursor-pointer"
            >
              {isCleaningUnused ? '清理中...' : `确认清理 (${unusedCount})`}
            </button>
          </div>
        </div>
      )}

      {hubBanner && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            hubBanner.type === 'success'
              ? 'bg-status-success-soft border-status-success-border text-status-success-text'
              : hubBanner.type === 'warning'
              ? 'bg-status-warning-soft border-status-warning-border text-status-warning-text'
              : 'bg-primary-soft border-primary-border text-primary-text'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="leading-snug">{hubBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={onDismissBanner}
            className="p-1 rounded-sm hover:bg-state-hover cursor-pointer shrink-0"
            aria-label="关闭提示"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};

interface AssetEditModalProps {
  editingAsset: AssetRecord | null;
  newName: string;
  setNewName: (name: string) => void;
  newType: AssetType;
  setNewType: (type: AssetType) => void;
  onClose: () => void;
  onSave: () => void;
}

export const AssetEditModal: React.FC<AssetEditModalProps> = ({
  editingAsset,
  newName,
  setNewName,
  newType,
  setNewType,
  onClose,
  onSave
}) => {
  if (!editingAsset) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg p-5 shadow-dialog text-text-base"
        onClick={e => e.stopPropagation()}
      >
        <h3 className="text-sm font-semibold text-text-strong mb-4">修改素材信息</h3>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-text-muted mb-1">素材名称</label>
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') onSave();
              }}
              autoFocus
              className="w-full h-9 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 text-xs text-text-strong outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-text-muted mb-1">素材用途分类</label>
            <select
              value={newType}
              onChange={e => setNewType(e.target.value as AssetType)}
              className="w-full h-9 bg-surface-sunken border border-border-base focus:border-primary-border rounded-md px-3 text-xs text-text-strong outline-none cursor-pointer"
            >
              <option value="reference">参考垫图 (Reference)</option>
              <option value="cover">封面图 (Cover)</option>
              <option value="showcase">效果示例 (Showcase)</option>
              <option value="input">输入底图 / 线稿 (Input)</option>
              <option value="output">生成成果 (Output)</option>
              <option value="comparison">对比样张 (Comparison)</option>
              <option value="audio">音频伴奏 (Audio)</option>
              <option value="video">视频 (Video)</option>
              <option value="text">提示词 / 配置 (Text)</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-5 pt-3 border-t border-border-subtle">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-md text-xs text-text-muted hover:text-text-strong bg-surface-card hover:bg-state-hover border border-border-base cursor-pointer transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onSave}
            className="h-8 px-4 rounded-md text-xs font-medium bg-primary-base hover:bg-primary-hover text-text-on-primary cursor-pointer transition-colors"
          >
            保存修改
          </button>
        </div>
      </div>
    </div>
  );
};

interface AssetDeleteConfirmModalProps {
  deletingAsset: AssetRecord | null;
  usages: AssetUsage[];
  onClose: () => void;
  onConfirmDelete: () => void;
}

export const AssetDeleteConfirmModal: React.FC<AssetDeleteConfirmModalProps> = ({
  deletingAsset,
  usages,
  onClose,
  onConfirmDelete
}) => {
  if (!deletingAsset) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg p-5 shadow-dialog space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-md bg-status-danger-soft border border-status-danger-border flex items-center justify-center text-status-danger-text shrink-0">
            <Trash2 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-text-strong">彻底删除素材资产</h3>
            <p className="text-xs text-text-base font-medium truncate mt-1">
              &ldquo;{deletingAsset.name}&rdquo;
            </p>
            {usages.length > 0 ? (
              <div className="mt-2 p-2.5 bg-status-warning-soft border border-status-warning-border rounded-md text-[11px] text-status-warning-text leading-relaxed flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  该素材已被 {usages.length} 个工作流引用，删除后相关引用与展示封面将被同步解除。
                </span>
              </div>
            ) : (
              <p className="text-xs text-text-muted mt-1 leading-relaxed">
                确定要从全局素材库彻底删除该文件吗？此操作无法撤销。
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-md text-xs font-medium bg-surface-card hover:bg-state-hover border border-border-base text-text-base transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirmDelete}
            className="h-8 px-4 rounded-md text-xs font-medium bg-status-danger-base hover:bg-status-danger-hover text-status-danger-on transition-colors cursor-pointer"
          >
            彻底删除
          </button>
        </div>
      </div>
    </div>
  );
};
