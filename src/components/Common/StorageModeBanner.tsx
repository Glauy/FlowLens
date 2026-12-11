/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  getActiveStorageModeInfo,
  type ActiveStorageModeInfo
} from '../../lib/storage';
import { openWorkspaceSettings } from '../../lib/preferences';

/**
 * Server SQLite is the only storage backend. Surface a blocking-visible banner
 * whenever the server workspace is unreachable or incorrectly configured.
 */
export const StorageModeBanner: React.FC = () => {
  const [info, setInfo] = useState<ActiveStorageModeInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getActiveStorageModeInfo()
      .then(value => {
        if (!cancelled) setInfo(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (dismissed || !info?.warning) return null;
  const shouldShow =
    info.source === 'server-unreachable' || info.source === 'server-unconfigured';
  if (!shouldShow) return null;

  return (
    <div
      role="status"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-2xl pointer-events-auto"
    >
      <div className="flex items-start gap-3 px-3.5 py-2.5 rounded-lg border border-status-warning-border bg-surface-popover/95 shadow-popover backdrop-blur-md text-[11.5px] text-text-base">
        <AlertTriangle className="w-4 h-4 text-status-warning-text shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-text-strong">服务端存储不可用</div>
          <div className="text-text-muted mt-0.5 leading-relaxed">{info.warning}</div>
        </div>
        <button
          type="button"
          onClick={() => openWorkspaceSettings('data')}
          className="shrink-0 h-7 px-2.5 rounded-md bg-primary-soft text-primary-text border border-primary-border text-[11px] font-medium hover:opacity-90 cursor-pointer"
        >
          查看数据设置
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover cursor-pointer"
          aria-label="关闭存储模式提示"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
