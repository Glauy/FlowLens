/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, Copy, Check, RefreshCw, ArrowLeft } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scopeLabel?: string;
  compact?: boolean;
  onReset?: () => void;
  onBackToLibrary?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
      copied: false
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    const message = error instanceof Error ? error.message : String(error || '未知渲染异常');
    const stack = error instanceof Error && error.stack ? error.stack : '';
    return {
      hasError: true,
      errorMessage: message,
      errorStack: stack
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary:${this.props.scopeLabel || 'App'}]`, error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({
      hasError: false,
      errorMessage: '',
      errorStack: '',
      copied: false
    });
    this.props.onReset?.();
  };

  private handleCopyDiagnostics = async () => {
    const summary = [
      `FlowLens 视图恢复诊断 (${this.props.scopeLabel || '全局视图'})`,
      `时间: ${new Date().toISOString()}`,
      `错误: ${this.state.errorMessage}`,
      this.state.errorStack ? `\n堆栈:\n${this.state.errorStack.slice(0, 1200)}` : ''
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { scopeLabel = '当前视图', compact = false, onBackToLibrary } = this.props;

    if (compact) {
      return (
        <div className="flex flex-col items-center justify-center h-full w-full p-6 text-center bg-bg-surface/90 border border-border-default rounded-xl">
          <div className="w-10 h-10 rounded-full bg-status-error-bg text-status-error-text flex items-center justify-center mb-3">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-text-strong mb-1">{scopeLabel}加载异常</h3>
          <p className="text-xs text-text-muted max-w-sm mb-4 break-words">
            {this.state.errorMessage || '检测到异常数据结构，已阻止页面崩溃。'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-white hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重新加载
            </button>
            <button
              type="button"
              onClick={this.handleCopyDiagnostics}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-bg-muted text-text-default hover:bg-bg-hover transition-colors"
            >
              {this.state.copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {this.state.copied ? '已复制诊断' : '复制诊断信息'}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen w-full flex items-center justify-center p-6 bg-bg-canvas text-text-default">
        <div className="max-w-lg w-full bg-bg-surface border border-border-default rounded-2xl shadow-lg p-6">
          <div className="flex items-start gap-3.5 mb-4">
            <div className="w-10 h-10 rounded-xl bg-status-error-bg text-status-error-text flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-text-strong">
                {scopeLabel}遇到异常，已启动安全恢复保护
              </h2>
              <p className="text-xs text-text-muted mt-1 leading-relaxed">
                可能是导入的工作流 JSON 结构不完整或局部布局数据异常。你的工作流库与素材数据均未受损。
              </p>
            </div>
          </div>

          <div className="rounded-lg bg-bg-muted/80 border border-border-subtle px-3 py-2.5 mb-5 text-xs font-mono text-text-muted break-words max-h-28 overflow-auto">
            {this.state.errorMessage || 'Unexpected rendering error'}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-primary text-white hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重试渲染
            </button>
            {onBackToLibrary && (
              <button
                type="button"
                onClick={() => {
                  this.handleRetry();
                  onBackToLibrary();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-bg-muted text-text-strong hover:bg-bg-hover transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                返回工作流库
              </button>
            )}
            <button
              type="button"
              onClick={this.handleCopyDiagnostics}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-border-default text-text-default hover:bg-bg-hover transition-colors ml-auto"
            >
              {this.state.copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {this.state.copied ? '已复制' : '复制诊断'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
