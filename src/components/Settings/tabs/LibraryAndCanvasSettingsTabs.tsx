/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Check, Eye } from 'lucide-react';
import type {
  DefaultCardDisplay,
  LibrarySortField,
  LibrarySortOrder,
  LibraryViewMode,
  ReaderOpenMode,
  WorkspacePreferences
} from '../../../lib/preferences';
import type {
  CanvasSettings,
  FlowAnimationMode,
  WireStyle
} from '../../../types/canvasSettings';
import type { LayoutAlgorithm, LayoutDirection } from '../../../types/workflow';

interface LibrarySettingsTabProps {
  preferences: WorkspacePreferences;
  updatePreferences: (patch: Partial<WorkspacePreferences>) => void;
}

export const LibrarySettingsTab: React.FC<LibrarySettingsTabProps> = ({
  preferences,
  updatePreferences
}) => {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">工作流卡片默认展示内容</h3>
          <p className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
            设置资产库卡片顶部预览区域的全局默认行为；如果某个工作流单独设置了「优先封面」或「始终节点拓扑」，将优先执行该工作流的独立设置。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {(
            [
              {
                id: 'cover-first',
                title: '优先展示封面图，无封面时自动绘制拓扑图',
                desc: '兼顾成片视觉展示与工程结构；未绑定封面的工作流通过矢量 SVG 自动绘制当前节点与连线架构。'
              },
              {
                id: 'topology-only',
                title: '全库统一默认展示工作流节点拓扑图',
                desc: '统一按内部节点结构与信号流向进行视觉索引；即使已绑定封面，也默认展示 SVG 拓扑图（单独指定「优先封面」的条目除外）。'
              }
            ] as { id: DefaultCardDisplay; title: string; desc: string }[]
          ).map(opt => {
            const active = preferences.defaultCardDisplay === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePreferences({ defaultCardDisplay: opt.id })}
                className={`w-full p-3.5 rounded-lg border text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                  active
                    ? 'bg-primary-soft/60 border-primary-border'
                    : 'bg-surface-card border-border-base hover:border-border-strong'
                }`}
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-primary-text" />
                    <span>{opt.title}</span>
                  </div>
                  <p className="text-[11px] text-text-muted leading-relaxed">{opt.desc}</p>
                </div>
                {active && <Check className="w-4 h-4 text-primary-text shrink-0 mt-0.5" />}
              </button>
            );
          })}
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-4">
        <h3 className="text-xs font-semibold text-text-strong">资产库默认视图与排序</h3>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-text-strong">默认列表视图</div>
            <div className="text-[11px] text-text-muted">进入工作流资产库时的初始排版形态</div>
          </div>
          <div className="flex items-center bg-surface-sunken border border-border-subtle rounded-md p-0.5 text-xs">
            {(
              [
                { id: 'grid', label: '卡片网格' },
                { id: 'list', label: '紧凑列表' }
              ] as { id: LibraryViewMode; label: string }[]
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePreferences({ defaultLibraryView: opt.id })}
                className={`h-7 px-3 rounded-sm font-medium transition-colors cursor-pointer ${
                  preferences.defaultLibraryView === opt.id
                    ? 'bg-surface-card text-text-strong shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-text-strong">默认排序方式</div>
            <div className="text-[11px] text-text-muted">新建会话打开资产库时的默认排序依据</div>
          </div>
          <select
            value={`${preferences.defaultSortField}-${preferences.defaultSortOrder}`}
            onChange={e => {
              const [f, o] = e.target.value.split('-') as [LibrarySortField, LibrarySortOrder];
              updatePreferences({ defaultSortField: f, defaultSortOrder: o });
            }}
            className="h-8 px-2.5 bg-surface-card border border-border-base rounded-md text-xs text-text-strong outline-none focus:border-primary-border cursor-pointer"
          >
            <option value="updatedAt-desc">最近更新</option>
            <option value="createdAt-desc">最近收录</option>
            <option value="name-asc">名称排序 (A-Z)</option>
            <option value="nodeCount-desc">节点规模 (由多到少)</option>
          </select>
        </div>
      </section>
    </div>
  );
};

interface CanvasSettingsTabProps {
  preferences: WorkspacePreferences;
  updatePreferences: (patch: Partial<WorkspacePreferences>) => void;
  canvasSettings: CanvasSettings;
  updateCanvas: (patch: Partial<CanvasSettings>) => void;
}

const CANVAS_TOGGLE_ITEMS: {
  key: keyof Pick<
    CanvasSettings,
    | 'hideUnconnectedPorts'
    | 'focusMode'
    | 'focusOnlyActiveEdges'
    | 'showGrid'
    | 'showMinimap'
    | 'showSimulationEntry'
  >;
  title: string;
  desc: string;
}[] = [
  {
    key: 'hideUnconnectedPorts',
    title: '隐藏未连接的节点端口',
    desc: '聚焦实际信号流通端口，大幅降低复杂工作流视觉噪音'
  },
  {
    key: 'focusMode',
    title: '节点聚焦联动高亮',
    desc: '选中节点时高亮完整上下游依赖链，淡化无关节点'
  },
  {
    key: 'focusOnlyActiveEdges',
    title: '聚焦时仅展示关联连线',
    desc: '选中节点后临时隐藏不参与当前数据流的其余连接线'
  },
  {
    key: 'showGrid',
    title: '显示画布点阵网格',
    desc: '在节点工作区底板显示等距点阵参考线'
  },
  {
    key: 'showMinimap',
    title: '显示右下角缩略小地图',
    desc: '在画布右下角保留全局缩略导航框，支持点击/拖拽视口'
  },
  {
    key: 'showSimulationEntry',
    title: '显示画布运行控制台',
    desc: '在画布底部居中展示真实与模拟 ComfyUI 统一运行栏'
  }
];

export const CanvasSettingsTab: React.FC<CanvasSettingsTabProps> = ({
  preferences,
  updatePreferences,
  canvasSettings,
  updateCanvas
}) => {
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <h3 className="text-xs font-semibold text-text-strong">打开工作流默认偏好</h3>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-text-strong">默认进入模式</div>
            <div className="text-[11px] text-text-muted">
              点击工作流卡片时优先进入全局节点画布，或直接进入分步阅读导览
            </div>
          </div>
          <div className="flex items-center bg-surface-sunken border border-border-subtle rounded-md p-0.5 text-xs shrink-0">
            {(
              [
                { id: 'canvas', label: '节点画布' },
                { id: 'guided', label: '分步导览' }
              ] as { id: ReaderOpenMode; label: string }[]
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePreferences({ defaultReaderMode: opt.id })}
                className={`h-7 px-3 rounded-sm font-medium transition-colors cursor-pointer ${
                  preferences.defaultReaderMode === opt.id
                    ? 'bg-surface-card text-text-strong shadow-card'
                    : 'text-text-muted hover:text-text-strong'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-text-strong">新导入流默认排版</div>
            <div className="text-[11px] text-text-muted">
              首次打开尚无布局缓存的工作流时自动执行的排版策略
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              value={preferences.defaultLayoutAlgorithm}
              onChange={e =>
                updatePreferences({
                  defaultLayoutAlgorithm: e.target.value as Extract<
                    LayoutAlgorithm,
                    'smart' | 'semantic' | 'functional' | 'original'
                  >
                })
              }
              className="h-8 px-2.5 bg-surface-card border border-border-base rounded-md text-xs text-text-strong outline-none focus:border-primary-border cursor-pointer"
            >
              <option value="smart">拓扑分层整理</option>
              <option value="semantic">规范阶段重组</option>
              <option value="functional">功能模块重组</option>
              <option value="original">保留原始坐标</option>
            </select>

            <select
              value={preferences.defaultLayoutDirection}
              onChange={e =>
                updatePreferences({
                  defaultLayoutDirection: e.target.value as LayoutDirection
                })
              }
              className="h-8 px-2 bg-surface-card border border-border-base rounded-md text-xs text-text-strong outline-none focus:border-primary-border cursor-pointer"
            >
              <option value="LR">左右 (LR)</option>
              <option value="TB">上下 (TB)</option>
            </select>
          </div>
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-4">
        <h3 className="text-xs font-semibold text-text-strong">画布连线与视觉元素</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-md border border-border-subtle bg-surface-card">
            <span className="text-xs font-medium text-text-base">连线风格</span>
            <select
              value={canvasSettings.wireStyle}
              onChange={e => updateCanvas({ wireStyle: e.target.value as WireStyle })}
              className="h-7 px-2 bg-surface-sunken border border-border-base rounded-sm text-xs text-text-strong outline-none cursor-pointer"
            >
              <option value="bezier">贝塞尔曲线</option>
              <option value="step">直角折线</option>
              <option value="straight">极简直线</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 p-2.5 rounded-md border border-border-subtle bg-surface-card">
            <span className="text-xs font-medium text-text-base">流光动效</span>
            <select
              value={canvasSettings.flowAnimation}
              onChange={e =>
                updateCanvas({ flowAnimation: e.target.value as FlowAnimationMode })
              }
              className="h-7 px-2 bg-surface-sunken border border-border-base rounded-sm text-xs text-text-strong outline-none cursor-pointer"
            >
              <option value="active_only">仅上下游链路</option>
              <option value="always">全图常开</option>
              <option value="off">关闭</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-border-subtle border border-border-base rounded-lg bg-surface-card overflow-hidden">
          {CANVAS_TOGGLE_ITEMS.map(item => {
            const enabled = Boolean(canvasSettings[item.key]);
            return (
              <label
                key={item.key}
                className="flex items-center justify-between gap-4 px-3.5 py-2.5 cursor-pointer hover:bg-state-hover/60 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-text-strong">{item.title}</div>
                  <div className="text-[11px] text-text-muted mt-0.5">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={e => updateCanvas({ [item.key]: e.target.checked })}
                  className="w-4 h-4 rounded-sm accent-[var(--color-primary-base)] cursor-pointer shrink-0"
                />
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
};
