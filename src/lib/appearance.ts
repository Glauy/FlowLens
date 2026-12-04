/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';

export type ThemeId = 'cobalt' | 'emerald' | 'violet' | 'obsidian';
export type ColorMode = 'light' | 'dark';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  englishName: string;
  accentLabel: string;
  contextLabel: string;
  swatchClass: string;
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'cobalt',
    name: '极客蓝',
    englishName: 'Cobalt',
    accentLabel: 'Cobalt',
    contextLabel: '主按钮与激活聚焦色 · 纯净中性底',
    swatchClass: 'theme-swatch-cobalt'
  },
  {
    id: 'emerald',
    name: '青碧绿',
    englishName: 'Emerald',
    accentLabel: 'Teal',
    contextLabel: '低疲劳工程点缀色 · 纯净中性底',
    swatchClass: 'theme-swatch-emerald'
  },
  {
    id: 'violet',
    name: '星云紫',
    englishName: 'Violet',
    accentLabel: 'Violet',
    contextLabel: '智能创意高亮色 · 纯净中性底',
    swatchClass: 'theme-swatch-violet'
  },
  {
    id: 'obsidian',
    name: '极简墨黑',
    englishName: 'Obsidian',
    accentLabel: 'Mono',
    contextLabel: '高对比黑白极简态 · 纯净中性底',
    swatchClass: 'theme-swatch-obsidian'
  }
];

const THEME_STORAGE_KEY = 'flowlens_theme';
const MODE_STORAGE_KEY = 'flowlens_mode';
const APPEARANCE_EVENT = 'flowlens:appearance-change';

const VALID_THEMES = new Set<ThemeId>(['cobalt', 'emerald', 'violet', 'obsidian']);
const LEGACY_THEME_MAP: Record<string, ThemeId> = {
  'porcelain-slate': 'emerald',
  'ivory-press': 'cobalt',
  'greige-atelier': 'obsidian'
};
const VALID_MODES = new Set<ColorMode>(['light', 'dark']);

export function getStoredTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) {
      if (VALID_THEMES.has(raw as ThemeId)) return raw as ThemeId;
      if (raw in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[raw];
    }
  } catch {}
  return 'cobalt';
}

export function getStoredMode(): ColorMode {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY) as ColorMode | null;
    if (raw && VALID_MODES.has(raw)) return raw;
  } catch {}
  return 'light';
}

export function applyAppearance(theme: ThemeId, mode: ColorMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = mode;
}

export function initializeAppearance() {
  const theme = getStoredTheme();
  const mode = getStoredMode();
  applyAppearance(theme, mode);
}

export function setStoredAppearance(theme: ThemeId, mode: ColorMode) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {}
  applyAppearance(theme, mode);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(APPEARANCE_EVENT, { detail: { theme, mode } })
    );
  }
}

export function useAppearance() {
  const [theme, setThemeState] = useState<ThemeId>(getStoredTheme);
  const [mode, setModeState] = useState<ColorMode>(getStoredMode);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<{ theme: ThemeId; mode: ColorMode }>).detail;
      if (detail) {
        setThemeState(detail.theme);
        setModeState(detail.mode);
      }
    };
    window.addEventListener(APPEARANCE_EVENT, handleSync);
    return () => window.removeEventListener(APPEARANCE_EVENT, handleSync);
  }, []);

  const setTheme = useCallback((nextTheme: ThemeId) => {
    const currentMode = getStoredMode();
    setStoredAppearance(nextTheme, currentMode);
  }, []);

  const setMode = useCallback((nextMode: ColorMode) => {
    const currentTheme = getStoredTheme();
    setStoredAppearance(currentTheme, nextMode);
  }, []);

  const toggleMode = useCallback(() => {
    const currentTheme = getStoredTheme();
    const currentMode = getStoredMode();
    setStoredAppearance(currentTheme, currentMode === 'dark' ? 'light' : 'dark');
  }, []);

  const currentThemeMeta =
    THEME_OPTIONS.find(t => t.id === theme) || THEME_OPTIONS[0];

  return {
    theme,
    mode,
    currentThemeMeta,
    setTheme,
    setMode,
    toggleMode
  };
}
