/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DEFAULT_NODE_COLOR_CONFIG,
  sanitizeNodeColorConfig,
  type NodeColorConfig,
  type NodeColorStyle
} from '../utils/nodeColorRules';

export type { NodeColorConfig, NodeColorStyle };

export type FlowAnimationMode = 'active_only' | 'always' | 'off';
export type FlowSpeed = 'slow' | 'normal' | 'fast';
export type WireStyle = 'bezier' | 'step' | 'straight';
export type ExecutionBarPosition = 'bottom' | 'top' | 'left';

export interface CanvasSettings {
  /** 隐藏未连接的节点端口，聚焦实际连线信号流 */
  hideUnconnectedPorts: boolean;
  /** 全局隐藏所有边 */
  hideAllEdges: boolean;
  /** 节点聚焦模式：点击节点时高亮上下游节点，淡化无关节点 */
  focusMode: boolean;
  /** 聚焦时仅展示上下游关联边，隐藏其他非关联边 */
  focusOnlyActiveEdges: boolean;
  /** 连线流光动效：仅上下游链路 / 全图常开 / 关闭 */
  flowAnimation: FlowAnimationMode;
  /** 流光速度 */
  flowSpeed: FlowSpeed;
  /** 连线风格 */
  wireStyle: WireStyle;
  /** 节点着色形态：顶部色条 / 整卡着色 */
  nodeColorStyle: NodeColorStyle;
  /** 全局节点分类与关键字着色规则（单节点指定颜色将覆盖此规则） */
  nodeColorConfig: NodeColorConfig;
  /** 是否显示背景点阵网格 */
  showGrid: boolean;
  /** 是否开启右下角鹰眼缩略小地图 */
  showMinimap: boolean;
  /** 是否在画布上显示统一运行控制台（真实 / 模拟） */
  showSimulationEntry: boolean;
  /** 运行控制台停靠位置（底部 / 顶部 / 左侧，右侧预留给结果展示） */
  executionBarPosition: ExecutionBarPosition;
}

export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = {
  hideUnconnectedPorts: true,
  hideAllEdges: false,
  focusMode: true,
  focusOnlyActiveEdges: true,
  flowAnimation: 'active_only',
  flowSpeed: 'normal',
  wireStyle: 'bezier',
  nodeColorStyle: 'header',
  nodeColorConfig: DEFAULT_NODE_COLOR_CONFIG,
  showGrid: true,
  showMinimap: true,
  showSimulationEntry: true,
  executionBarPosition: 'bottom'
};

const CANVAS_SETTINGS_STORAGE_KEY = 'flowlens_canvas_settings';
export const CANVAS_SETTINGS_EVENT = 'flowlens:canvas-settings-change';

export function normalizeCanvasSettings(raw: unknown): CanvasSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_CANVAS_SETTINGS,
      nodeColorConfig: { categoryColors: {}, customRules: [] }
    };
  }
  const parsed = raw as Partial<CanvasSettings>;
  const validPos: ExecutionBarPosition =
    parsed.executionBarPosition === 'top' ||
    parsed.executionBarPosition === 'left' ||
    parsed.executionBarPosition === 'bottom'
      ? parsed.executionBarPosition
      : DEFAULT_CANVAS_SETTINGS.executionBarPosition;

  const validColorStyle: NodeColorStyle =
    parsed.nodeColorStyle === 'full' || parsed.nodeColorStyle === 'header'
      ? parsed.nodeColorStyle
      : DEFAULT_CANVAS_SETTINGS.nodeColorStyle;

  return {
    ...DEFAULT_CANVAS_SETTINGS,
    ...parsed,
    executionBarPosition: validPos,
    nodeColorStyle: validColorStyle,
    nodeColorConfig: sanitizeNodeColorConfig(parsed.nodeColorConfig)
  };
}

export function loadCanvasSettings(): CanvasSettings {
  try {
    const saved = localStorage.getItem(CANVAS_SETTINGS_STORAGE_KEY);
    if (saved) {
      return normalizeCanvasSettings(JSON.parse(saved));
    }
  } catch {}
  return normalizeCanvasSettings(null);
}

export function saveCanvasSettings(settings: CanvasSettings): void {
  const normalized = normalizeCanvasSettings(settings);
  try {
    localStorage.setItem(CANVAS_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CANVAS_SETTINGS_EVENT, { detail: normalized }));
  }
}
