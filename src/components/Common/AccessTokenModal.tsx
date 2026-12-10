/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, X } from 'lucide-react';
import {
  AUTH_REQUIRED_EVENT,
  resolveAccessTokenPrompt,
  setAccessToken
} from '../../lib/accessToken';

export const AccessTokenModal: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [tokenInput, setTokenInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleAuthRequired = (e: Event) => {
      const detail = (e as CustomEvent<{ reason?: string }>).detail;
      setReason(detail?.reason || '当前工作台服务已开启访问口令保护，请输入访问口令后继续。');
      setErrorMsg(null);
      setIsOpen(true);
      setTimeout(() => inputRef.current?.focus(), 40);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, handleAuthRequired);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, handleAuthRequired);
  }, []);

  if (!isOpen) return null;

  const handleCancel = () => {
    setIsOpen(false);
    setTokenInput('');
    setErrorMsg(null);
    resolveAccessTokenPrompt(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = tokenInput.trim();
    if (!candidate) {
      setErrorMsg('请输入访问口令');
      return;
    }

    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/system/verify-token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-FlowLens-Token': candidate
        }
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(body.error || '访问口令校验未通过，请重试');
        return;
      }

      setAccessToken(candidate);
      setIsOpen(false);
      setTokenInput('');
      setErrorMsg(null);
      resolveAccessTokenPrompt(candidate);
    } catch {
      setErrorMsg('无法连接服务端进行口令校验，请稍后重试');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-scrim backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flowlens-auth-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden text-text-base"
      >
        <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-sidebar">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 id="flowlens-auth-title" className="text-sm font-semibold text-text-strong">
                访问口令验证
              </h2>
              <p className="text-[11px] text-text-muted mt-0.5">
                口令仅暂存于当前标签页内存，刷新后需重新验证
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="w-7 h-7 rounded-md flex items-center justify-center text-text-subtle hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            aria-label="取消验证"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">{reason}</p>

          <div className="space-y-1.5">
            <label
              htmlFor="flowlens-access-token-input"
              className="text-xs font-medium text-text-strong flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-primary-text" />
              <span>服务端访问口令</span>
            </label>
            <input
              ref={inputRef}
              id="flowlens-access-token-input"
              type="password"
              value={tokenInput}
              onChange={e => setTokenInput(e.target.value)}
              placeholder="输入 FLOWLENS_ACCESS_TOKEN"
              autoComplete="current-password"
              className="w-full h-9 px-3 rounded-md bg-surface-card border border-border-base focus:border-primary-border focus:outline-none text-xs font-mono text-text-strong"
            />
          </div>

          {errorMsg && (
            <div className="px-3 py-2 rounded-md bg-status-danger-soft border border-status-danger-border text-xs text-status-danger-text">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={handleCancel}
              className="h-8 px-3 rounded-md text-xs font-medium bg-surface-card hover:bg-state-hover border border-border-base text-text-base transition-colors cursor-pointer"
            >
              稍后再说
            </button>
            <button
              type="submit"
              disabled={isVerifying}
              className="h-8 px-4 rounded-md text-xs font-medium bg-primary-base hover:bg-primary-hover disabled:opacity-60 text-text-on-primary transition-colors cursor-pointer"
            >
              {isVerifying ? '校验中...' : '解锁并继续'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
