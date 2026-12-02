/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';

export type ThemeId = 'porcelain-slate' | 'ivory-press' | 'greige-atelier';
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
    id: 'porcelain-slate',
    name: '冷瓷石板',
    englishName: 'Porcelain Slate',
    accentLabel: '氧化铜',
    contextLabel: '精密工程 · 节点建筑',
    swatchClass: 'theme-swatch-porcelain-slate'
  },
  {
    id: 'ivory-press',
    name: '暖纸编辑',
    englishName: 'Ivory Press',
    accentLabel: '墨蓝',
    contextLabel: '研究手账 · 文献笔记',
    swatchClass: 'theme-swatch-ivory-press'
  },
  {
    id: 'greige-atelier',
    name: '灰米工坊',
    englishName: 'Greige Atelier',
    accentLabel: '波尔多',
    contextLabel: '影像展厅 · 视觉策展',
    swatchClass: 'theme-swatch-greige-atelier'
  }
];

const THEME_STORAGE_KEY = 'flowlens_theme';
const MODE_STORAGE_KEY = 'flowlens_mode';
const APPEARANCE_EVENT = 'flowlens:appearance-change';

const VALID_THEMES = new Set<ThemeId>(['porcelain-slate', 'ivory-press', 'greige-atelier']);
const VALID_MODES = new Set<ColorMode>(['light', 'dark']);

export function getStoredTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
    if (raw && VALID_THEMES.has(raw)) return raw;
  } catch {}
  return 'porcelain-slate';
}

export function getStoredMode(): ColorMode {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY) as ColorMode | null;
    if (raw && VALID_MODES.has(raw)) return raw;
  } catch {}
  return 'dark';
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

  const setTheme = useCallback(
    (nextTheme: ThemeId) => {
      const currentMode = getStoredMode();
      setStoredAppearance(nextTheme, currentMode);
    },
    []
  );

  const setMode = useCallback(
    (nextMode: ColorMode) => {
      const currentTheme = getStoredTheme();
      setStoredAppearance(currentTheme, nextMode);
    },
    []
  );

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
