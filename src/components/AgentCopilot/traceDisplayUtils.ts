/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentTraceSpan, TraceSpanKind } from '../../lib/backend/traceProtocol';

export function formatDuration(ms?: number): string {
  if (ms === undefined || ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatClockTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString('zh-CN', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return '';
  }
}

export function getSpanKindMeta(kind: TraceSpanKind): {
  label: string;
  barClass: string;
  dotColor: string;
  accentTextClass: string;
} {
  switch (kind) {
    case 'request':
      return {
        label: '请求入口',
        barClass: 'bg-text-muted',
        dotColor: 'var(--color-text-muted)',
        accentTextClass: 'text-text-muted'
      };
    case 'router':
      return {
        label: '意图路由',
        barClass: 'bg-status-info-base',
        dotColor: 'var(--color-status-info-base)',
        accentTextClass: 'text-status-info-text'
      };
    case 'workflow':
      return {
        label: 'Agent 工作流',
        barClass: 'bg-primary-base',
        dotColor: 'var(--color-primary-base)',
        accentTextClass: 'text-primary-text'
      };
    case 'stage':
      return {
        label: '工作流阶段',
        barClass: 'bg-status-info-base',
        dotColor: 'var(--color-status-info-base)',
        accentTextClass: 'text-status-info-text'
      };
    case 'skill':
      return {
        label: '领域 Skill',
        barClass: 'bg-status-warning-base',
        dotColor: 'var(--color-status-warning-base)',
        accentTextClass: 'text-status-warning-text'
      };
    case 'tool':
      return {
        label: '领域工具',
        barClass: 'bg-primary-base',
        dotColor: 'var(--color-primary-base)',
        accentTextClass: 'text-primary-text'
      };
    case 'prompt':
      return {
        label: 'Prompt 装配',
        barClass: 'bg-status-warning-base',
        dotColor: 'var(--color-status-warning-base)',
        accentTextClass: 'text-status-warning-text'
      };
    case 'llm':
      return {
        label: '模型推理',
        barClass: 'bg-status-success-base',
        dotColor: 'var(--color-status-success-base)',
        accentTextClass: 'text-status-success-text'
      };
    case 'proposal':
      return {
        label: '提案封装',
        barClass: 'bg-primary-hover',
        dotColor: 'var(--color-primary-hover)',
        accentTextClass: 'text-primary-text'
      };
    case 'artifact':
      return {
        label: '产物卡片',
        barClass: 'bg-status-success-base',
        dotColor: 'var(--color-status-success-base)',
        accentTextClass: 'text-status-success-text'
      };
    case 'approval':
      return {
        label: '人工审批',
        barClass: 'bg-status-warning-base',
        dotColor: 'var(--color-status-warning-base)',
        accentTextClass: 'text-status-warning-text'
      };
    case 'error':
      return {
        label: '错误',
        barClass: 'bg-status-danger-base',
        dotColor: 'var(--color-status-danger-base)',
        accentTextClass: 'text-status-danger-text'
      };
    case 'other':
      return {
        label: '其他',
        barClass: 'bg-text-muted',
        dotColor: 'var(--color-text-muted)',
        accentTextClass: 'text-text-muted'
      };
    case 'sse':
      return {
        label: 'SSE 响应',
        barClass: 'bg-status-info-base',
        dotColor: 'var(--color-status-info-base)',
        accentTextClass: 'text-status-info-text'
      };
  }
}

export function getSpanReadableLabel(span: AgentTraceSpan): string {
  if (span.label) return span.label;
  if (span.name === 'agent.request') return '请求入口';
  if (span.name === 'agent.router') return '意图与任务路由';
  if (span.name === 'skill.select') return '领域 Skill 渐进检索';
  if (span.name === 'skill.load_dynamic') return '按需动态加载 Skill';
  if (span.name === 'prompt.assemble') return 'Prompt 与上下文装配';
  if (span.name === 'proposal.validate') return '校验与封装提案';
  if (span.name === 'sse.stream_output') return 'SSE 流式响应';
  if (span.name.startsWith('skill.')) return `领域 Skill (${span.name.slice(6)})`;
  if (span.name.startsWith('llm.')) return `大模型推理 (${span.name.slice(4)})`;
  if (span.name.startsWith('tool.')) return `工具 (${span.name.slice(5)})`;
  return span.name;
}

export function safePrettyJson(val: unknown): string {
  if (val === undefined) return '';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}
