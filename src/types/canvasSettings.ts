/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type FlowAnimationMode = 'active_only' | 'always' | 'off';
export type FlowSpeed = 'slow' | 'normal' | 'fast';
export type WireStyle = 'bezier' | 'step' | 'straight';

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
  /** 是否显示背景点阵网格 */
  showGrid: boolean;
  /** 是否开启右下角鹰眼缩略小地图 */
  showMinimap: boolean;
  /** 是否显示左侧模拟运行入口（默认关闭） */
  showSimulationEntry: boolean;
}

export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = {
  hideUnconnectedPorts: true,
  hideAllEdges: false,
  focusMode: true,
  focusOnlyActiveEdges: true,
  flowAnimation: 'active_only',
  flowSpeed: 'normal',
  wireStyle: 'bezier',
  showGrid: true,
  showMinimap: true,
  showSimulationEntry: false
};

const CANVAS_SETTINGS_STORAGE_KEY = 'flowlens_canvas_settings';

export function loadCanvasSettings(): CanvasSettings {
  try {
    const saved = localStorage.getItem(CANVAS_SETTINGS_STORAGE_KEY);
    if (saved) {
      return { ...DEFAULT_CANVAS_SETTINGS, ...JSON.parse(saved) };
    }
  } catch {}
  return { ...DEFAULT_CANVAS_SETTINGS };
}

export function saveCanvasSettings(settings: CanvasSettings): void {
  try {
    localStorage.setItem(CANVAS_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {}
}

