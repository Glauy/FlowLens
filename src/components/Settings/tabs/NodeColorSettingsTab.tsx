/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Check, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { CanvasSettings } from '../../../types/canvasSettings';
import {
  DEFAULT_NODE_COLOR_CONFIG,
  NODE_COLOR_CATEGORY_META,
  NODE_COLOR_PRESETS,
  NODE_COLOR_SWATCHES,
  type NodeColorCategoryId,
  type NodeColorStyle
} from '../../../utils/nodeColorRules';

interface NodeColorSettingsTabProps {
  canvasSettings: CanvasSettings;
  updateCanvas: (patch: Partial<CanvasSettings>) => void;
}

export const NodeColorSettingsTab: React.FC<NodeColorSettingsTabProps> = ({
  canvasSettings,
  updateCanvas
}) => {
  const [editingCategoryId, setEditingCategoryId] = useState<NodeColorCategoryId | null>(null);
  const [newPattern, setNewPattern] = useState('');
  const [newRuleColor, setNewRuleColor] = useState<string>(NODE_COLOR_SWATCHES[0]);

  const config = canvasSettings.nodeColorConfig || DEFAULT_NODE_COLOR_CONFIG;
  const customCategoryCount = Object.keys(config.categoryColors).length;

  const setCategoryColor = (catId: NodeColorCategoryId, color: string | null) => {
    const nextCategoryColors = { ...config.categoryColors };
    if (color) {
      nextCategoryColors[catId] = color;
    } else {
      delete nextCategoryColors[catId];
    }
    updateCanvas({
      nodeColorConfig: {
        ...config,
        categoryColors: nextCategoryColors
      }
    });
  };

  const applyPreset = (categoryColors: Partial<Record<NodeColorCategoryId, string>>) => {
    setEditingCategoryId(null);
    updateCanvas({
      nodeColorConfig: {
        ...config,
        categoryColors: { ...categoryColors }
      }
    });
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const pattern = newPattern.trim();
    if (!pattern) return;
    const rule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      pattern,
      color: newRuleColor,
      enabled: true
    };
    updateCanvas({
      nodeColorConfig: {
        ...config,
        customRules: [rule, ...config.customRules]
      }
    });
    setNewPattern('');
  };

  const handleToggleRule = (id: string, enabled: boolean) => {
    updateCanvas({
      nodeColorConfig: {
        ...config,
        customRules: config.customRules.map(r => (r.id === id ? { ...r, enabled } : r))
      }
    });
  };

  const handleChangeRuleColor = (id: string, color: string) => {
    updateCanvas({
      nodeColorConfig: {
        ...config,
        customRules: config.customRules.map(r => (r.id === id ? { ...r, color } : r))
      }
    });
  };

  const handleRemoveRule = (id: string) => {
    updateCanvas({
      nodeColorConfig: {
        ...config,
        customRules: config.customRules.filter(r => r.id !== id)
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Node Coloring Display Mode */}
      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">节点着色形态</h3>
          <p className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
            选择节点色彩在画布上的视觉呈现方式；单节点若设置了单独颜色覆盖，仍将自动生效。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              {
                id: 'header',
                title: '顶部色条形态',
                desc: '保留节点卡片中性高对比底色，仅在顶部标题条呈现分类色彩'
              },
              {
                id: 'full',
                title: '整卡着色形态',
                desc: '经典 ComfyUI 整卡渲染，标题加浓并向节点主体与边框柔润铺底'
              }
            ] as { id: NodeColorStyle; title: string; desc: string }[]
          ).map(mode => {
            const active = canvasSettings.nodeColorStyle === mode.id;
            const demoAccent = '#10b981';
            const isFull = mode.id === 'full';
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => updateCanvas({ nodeColorStyle: mode.id })}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex flex-col gap-2.5 ${
                  active
                    ? 'bg-primary-soft/50 border-primary-border'
                    : 'bg-surface-card border-border-base hover:border-border-strong'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-text-strong">{mode.title}</div>
                    <p className="text-[11px] text-text-muted mt-0.5 leading-snug">{mode.desc}</p>
                  </div>
                  {active && <Check className="w-4 h-4 text-primary-text shrink-0 mt-0.5" />}
                </div>

                {/* Live Mini Node Visual Preview */}
                <div
                  aria-hidden="true"
                  className="w-full rounded-md border overflow-hidden"
                  style={{
                    backgroundColor: isFull
                      ? `color-mix(in srgb, ${demoAccent} 14%, var(--canvas-node-bg))`
                      : 'var(--canvas-node-bg)',
                    borderColor: isFull
                      ? `color-mix(in srgb, ${demoAccent} 38%, var(--canvas-node-border))`
                      : 'var(--canvas-node-border)'
                  }}
                >
                  <div
                    className="relative h-5 px-2 flex items-center justify-between border-b"
                    style={{
                      backgroundColor: isFull
                        ? `color-mix(in srgb, ${demoAccent} 26%, var(--canvas-node-bg))`
                        : `color-mix(in srgb, ${demoAccent} 8%, var(--canvas-node-bg))`,
                      borderBottomColor: isFull
                        ? `color-mix(in srgb, ${demoAccent} 24%, var(--canvas-node-slot-border))`
                        : 'var(--canvas-node-slot-border)'
                    }}
                  >
                    <span
                      className="absolute top-0 inset-x-0 h-[2px]"
                      style={{ backgroundColor: demoAccent }}
                    />
                    <span className="text-[10px] font-semibold text-text-strong">KSampler</span>
                    <span className="text-[9px] font-mono tabular-nums text-text-subtle">#3</span>
                  </div>
                  <div className="px-2 py-1.5 flex items-center justify-between text-[9px] font-mono text-text-muted">
                    <span>steps · 20</span>
                    <span>cfg · 4.5</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      {/* 2. Quick Presets */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-text-strong">配色方案预设</h3>
            <p className="text-[11px] text-text-muted mt-0.5">
              优先级：单节点指定覆盖 &gt; 自定义关键字规则 &gt; 节点分类默认颜色
            </p>
          </div>
          {customCategoryCount > 0 && (
            <button
              type="button"
              onClick={() => applyPreset({})}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-[11px] font-medium text-text-muted hover:text-text-strong transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>全部分类恢复主题默认</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {NODE_COLOR_PRESETS.map(preset => {
            const presetEntries = Object.entries(preset.categoryColors);
            const isPresetMatch =
              presetEntries.length === 0
                ? customCategoryCount === 0
                : presetEntries.every(([k, v]) => config.categoryColors[k as NodeColorCategoryId] === v);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.categoryColors)}
                className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                  isPresetMatch
                    ? 'bg-primary-soft/50 border-primary-border'
                    : 'bg-surface-card border-border-base hover:border-border-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-medium text-text-strong">{preset.label}</span>
                  {isPresetMatch && <Check className="w-3.5 h-3.5 text-primary-text shrink-0" />}
                </div>
                <p className="text-[10px] text-text-muted mt-1 leading-snug">{preset.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      {/* 3. Node Category Color Table */}
      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">节点分类默认颜色</h3>
          <p className="text-[11px] text-text-muted mt-0.5">
            点击色块可展开色板或自由拾色；未单独指定颜色的节点均按所属分类自动着色。
          </p>
        </div>

        <div className="divide-y divide-border-subtle border border-border-base rounded-lg bg-surface-card overflow-hidden">
          {NODE_COLOR_CATEGORY_META.map(cat => {
            const customHex = config.categoryColors[cat.id];
            const effectiveCss = customHex || cat.defaultToken;
            const isEditing = editingCategoryId === cat.id;

            return (
              <div key={cat.id} className="px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditingCategoryId(isEditing ? null : cat.id)}
                      className="w-5 h-5 rounded-md border border-border-strong shrink-0 cursor-pointer transition-transform hover:scale-105"
                      style={{ backgroundColor: effectiveCss }}
                      title="点击选择预设色板"
                      aria-label={`选择${cat.label}颜色`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-text-strong truncate">{cat.label}</div>
                      <div className="text-[10px] font-mono text-text-subtle truncate">
                        {cat.examples}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono tabular-nums text-text-muted">
                      {customHex || '主题校准'}
                    </span>

                    <label
                      className="relative w-6 h-6 rounded-sm border border-border-base bg-surface-sunken flex items-center justify-center cursor-pointer hover:border-border-strong overflow-hidden"
                      title="自定义精确颜色"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-[3px]"
                        style={{ backgroundColor: customHex || cat.suggestedHex }}
                      />
                      <input
                        type="color"
                        value={customHex || cat.suggestedHex}
                        onChange={e => setCategoryColor(cat.id, e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        aria-label={`自定义${cat.label}颜色`}
                      />
                    </label>

                    {customHex && (
                      <button
                        type="button"
                        onClick={() => setCategoryColor(cat.id, null)}
                        className="text-[11px] text-text-muted hover:text-text-strong px-1.5 py-0.5 rounded-sm hover:bg-state-hover transition-colors cursor-pointer"
                        title="恢复主题默认"
                      >
                        重置
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-2.5 pt-2 border-t border-border-subtle flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {NODE_COLOR_SWATCHES.map(hex => {
                        const selected = customHex?.toLowerCase() === hex.toLowerCase();
                        return (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => {
                              setCategoryColor(cat.id, hex);
                              setEditingCategoryId(null);
                            }}
                            className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 cursor-pointer flex items-center justify-center ${
                              selected ? 'ring-2 ring-primary-text ring-offset-1 border-white' : 'border-black/20'
                            }`}
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryColor(cat.id, null);
                        setEditingCategoryId(null);
                      }}
                      className="text-[11px] text-text-muted hover:text-text-strong cursor-pointer"
                    >
                      使用主题校准
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      {/* 4. Custom Pattern Rules */}
      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">自定义节点关键词规则</h3>
          <p className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
            按节点类型或标题关键词覆盖分类默认色（多个关键词可用逗号隔开，如 <code className="font-mono text-text-base">Flux, Guidance</code>）。
          </p>
        </div>

        <form onSubmit={handleAddRule} className="flex items-center gap-2">
          <input
            type="text"
            value={newPattern}
            onChange={e => setNewPattern(e.target.value)}
            placeholder="输入节点类型或标题关键词，如 Flux, Detailer, VHS..."
            className="flex-1 h-8 px-2.5 bg-surface-card border border-border-base rounded-md text-xs text-text-strong placeholder-text-subtle outline-none focus:border-primary-border min-w-0"
          />
          <label
            className="relative w-8 h-8 rounded-md border border-border-base bg-surface-card flex items-center justify-center cursor-pointer hover:border-border-strong shrink-0 overflow-hidden"
            title="选择规则颜色"
          >
            <span className="w-4 h-4 rounded-sm" style={{ backgroundColor: newRuleColor }} />
            <input
              type="color"
              value={newRuleColor}
              onChange={e => setNewRuleColor(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer"
              aria-label="选择自定义规则颜色"
            />
          </label>
          <button
            type="submit"
            disabled={!newPattern.trim()}
            className="h-8 px-3 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加规则</span>
          </button>
        </form>

        {config.customRules.length > 0 ? (
          <div className="divide-y divide-border-subtle border border-border-base rounded-lg bg-surface-card overflow-hidden">
            {config.customRules.map(rule => (
              <div key={rule.id} className="px-3.5 py-2 flex items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={e => handleToggleRule(rule.id, e.target.checked)}
                    className="w-3.5 h-3.5 rounded-sm accent-[var(--color-primary-base)] cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-mono text-text-strong truncate">{rule.pattern}</span>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums text-text-muted">{rule.color}</span>
                  <label
                    className="relative w-6 h-6 rounded-sm border border-border-base bg-surface-sunken flex items-center justify-center cursor-pointer overflow-hidden"
                    title="更换颜色"
                  >
                    <span className="w-3.5 h-3.5 rounded-[3px]" style={{ backgroundColor: rule.color }} />
                    <input
                      type="color"
                      value={rule.color}
                      onChange={e => handleChangeRuleColor(rule.id, e.target.value)}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleRemoveRule(rule.id)}
                    className="p-1 rounded-sm text-text-subtle hover:text-status-danger-text hover:bg-state-hover transition-colors cursor-pointer"
                    title="删除规则"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-3.5 py-3 rounded-lg border border-dashed border-border-base text-[11px] text-text-muted">
            暂无自定义关键词规则，可在上方输入类型名称或关键词按需追加。
          </div>
        )}
      </section>
    </div>
  );
};
