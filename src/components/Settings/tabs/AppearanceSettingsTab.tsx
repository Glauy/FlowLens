/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Sun, Moon, Check } from 'lucide-react';
import { THEME_OPTIONS, type ThemeId, type ColorMode } from '../../../lib/appearance';

interface AppearanceSettingsTabProps {
  theme: ThemeId;
  mode: ColorMode;
  onSelectTheme: (theme: ThemeId) => void;
  onSelectMode: (mode: ColorMode) => void;
}

export const AppearanceSettingsTab: React.FC<AppearanceSettingsTabProps> = ({
  theme,
  mode,
  onSelectTheme,
  onSelectMode
}) => {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-text-strong">明暗色彩模式</h3>
            <p className="text-[11px] text-text-muted mt-0.5">
              两套极性独立适配全部三套视觉方向，减少长时间阅览疲劳
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-surface-sunken border border-border-subtle w-40">
            <button
              type="button"
              onClick={() => onSelectMode('light')}
              className={`flex items-center justify-center gap-1.5 h-7 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
                mode === 'light'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>浅色</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('dark')}
              className={`flex items-center justify-center gap-1.5 h-7 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
                mode === 'dark'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>深色</span>
            </button>
          </div>
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">视觉设计系统</h3>
          <p className="text-[11px] text-text-muted mt-0.5">
            每套系统包含独立的底色温润度、品牌强调色、字体栈与圆角几何语言
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {THEME_OPTIONS.map(opt => {
            const isSelected = theme === opt.id;
            const palette = opt.preview[mode];
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectTheme(opt.id)}
                className={`w-full flex items-center gap-3.5 p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-primary-soft/60 border-primary-border'
                    : 'bg-surface-card border-border-base hover:border-border-strong'
                }`}
              >
                <div
                  className={`w-14 h-10 shrink-0 overflow-hidden border flex ${opt.previewRadius}`}
                  style={{
                    backgroundColor: palette.canvas,
                    borderColor: palette.border
                  }}
                  aria-hidden="true"
                >
                  <div
                    className="w-3.5 h-full border-r p-1 flex flex-col gap-1"
                    style={{
                      backgroundColor: palette.sidebar,
                      borderColor: palette.border
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                  </div>
                  <div className="flex-1 p-1.5 flex flex-col justify-between">
                    <div
                      className="w-5 h-1 rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                    <div className="flex gap-1">
                      <div
                        className="flex-1 h-3.5 rounded-[2px] border"
                        style={{
                          backgroundColor: palette.card,
                          borderColor: palette.border
                        }}
                      />
                      <div
                        className="flex-1 h-3.5 rounded-[2px] border"
                        style={{
                          backgroundColor: palette.card,
                          borderColor: palette.border
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-strong">
                      {opt.name}
                      <span className="text-[11px] font-normal text-text-subtle ml-1.5">
                        {opt.englishName}
                      </span>
                    </span>
                    {isSelected && <Check className="w-4 h-4 text-primary-text shrink-0" />}
                  </div>
                  <div className="text-[11px] text-text-muted mt-0.5 truncate">
                    {opt.contextLabel}
                  </div>
                  <div className="text-[10px] text-text-subtle mt-0.5">
                    {opt.accentLabel} · {opt.geometryLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
