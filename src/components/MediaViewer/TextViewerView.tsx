/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Copy, Check, WrapText, FileDown } from 'lucide-react';
import { decodeTextAssetContent, getAssetDownloadFilename } from '../../utils/assetUtils';

interface TextViewerViewProps {
  content: string;
  title?: string;
}

export const TextViewerView: React.FC<TextViewerViewProps> = ({
  content,
  title
}) => {
  const [copied, setCopied] = useState(false);
  const [isWrap, setIsWrap] = useState(true);
  const [remoteText, setRemoteText] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const isRemote = /^(\/|https?:\/\/)/i.test(content.trim()) && !content.startsWith('data:');
    if (!isRemote) {
      setRemoteText(null);
      return;
    }
    void fetch(content)
      .then(res => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(text => {
        if (!cancelled) setRemoteText(text);
      })
      .catch(() => {
        if (!cancelled) setRemoteText(null);
      });
    return () => {
      cancelled = true;
    };
  }, [content]);

  const decodedText = useMemo(
    () => remoteText ?? decodeTextAssetContent(content),
    [remoteText, content]
  );
  const lines = useMemo(() => decodedText.split(/\r?\n/), [decodedText]);
  const charCount = decodedText.length;
  const wordCount = useMemo(
    () => (decodedText.trim() ? decodedText.trim().split(/\s+/).filter(Boolean).length : 0),
    [decodedText]
  );

  const handleCopy = () => {
    navigator.clipboard.writeText(decodedText).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const isJson = title?.toLowerCase().endsWith('.json') || content.startsWith('data:application/json');
    const mime = isJson ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([decodedText], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getAssetDownloadFilename(title || 'prompt_config', isJson ? 'application/json' : 'text/plain');
    a.click();
    URL.revokeObjectURL(url);
  };

  const gutterWidthCh = Math.max(3, String(lines.length).length + 1);

  return (
    <div className="w-full max-w-3xl max-h-[75vh] flex flex-col bg-surface-card border border-border-base rounded-lg overflow-hidden shadow-dialog select-text">
      {/* Top Header Tools */}
      <div className="h-11 px-4 bg-surface-sidebar border-b border-border-subtle flex items-center justify-between text-xs text-text-base shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-mono tabular-nums text-[11px] text-text-muted">
            {lines.length} 行 · {wordCount} 词 · {charCount} 字符
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsWrap(prev => !prev)}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-[11px] border ${
              isWrap
                ? 'text-primary-text bg-primary-soft border-primary-border'
                : 'text-text-muted hover:text-text-strong border-transparent'
            }`}
            title="切换自动折行"
          >
            <WrapText className="w-3.5 h-3.5" />
            <span>自动换行</span>
          </button>

          <button
            onClick={handleCopy}
            className="px-2.5 py-1 rounded-md bg-surface-card hover:bg-surface-popover border border-border-base text-text-base hover:text-text-strong transition-colors cursor-pointer flex items-center gap-1.5 text-[11px] font-medium"
            title="复制到剪贴板"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-status-success-text" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? '已复制' : '复制文本'}</span>
          </button>

          <button
            onClick={handleDownload}
            className="px-2.5 py-1 rounded-md bg-primary-soft hover:bg-primary-base hover:text-text-on-primary text-primary-text border border-primary-border transition-colors cursor-pointer flex items-center gap-1.5 text-[11px] font-medium"
            title="另存为文本文件"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>导出文本</span>
          </button>
        </div>
      </div>

      {/* Text Body with Per-Row Synchronized Line Numbers */}
      <div className="flex-1 min-h-0 overflow-auto overscroll-contain p-4 font-mono text-xs leading-relaxed bg-surface-sunken">
        <div className={isWrap ? 'w-full' : 'min-w-max'}>
          {lines.map((line, i) => (
            <div key={i} className="flex items-start hover:bg-state-hover rounded-sm">
              <span
                className="pr-4 select-none text-text-subtle text-right tabular-nums border-r border-border-subtle shrink-0"
                style={{ width: `${gutterWidthCh}ch` }}
              >
                {i + 1}
              </span>
              <span
                className={`pl-4 flex-1 text-text-base min-w-0 ${
                  isWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                }`}
              >
                {line || '\u00A0'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
