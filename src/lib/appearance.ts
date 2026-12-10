/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';

export type ThemeId = 'studio' | 'editorial' | 'blueprint';
export type ColorMode = 'light' | 'dark';

export interface ThemePreviewPalette {
  canvas: string;
  sidebar: string;
  card: string;
  accent: string;
  border: string;
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  englishName: string;
  accentLabel: string;
  contextLabel: string;
  geometryLabel: string;
  swatchClass: string;
  previewRadius: string;
  preview: {
    light: ThemePreviewPalette;
    dark: ThemePreviewPalette;
  };
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'studio',
    name: '精密工作室',
    englishName: 'Precision Studio',
    accentLabel: '极净雪花石 · 钴蓝',
    contextLabel: '柔光冷调底衬与纯白浮卡对比，适合高频浏览与编排',
    geometryLabel: '标准圆角 · Plus Jakarta',
    swatchClass: 'theme-swatch-studio',
    previewRadius: 'rounded-[6px]',
    preview: {
      light: {
        canvas: '#f3f5f8',
        sidebar: '#fafbfc',
        card: '#ffffff',
        accent: '#1f54d1',
        border: '#dfe3ea'
      },
      dark: {
        canvas: '#0e1015',
        sidebar: '#13161d',
        card: '#181c25',
        accent: '#4e7ef5',
        border: '#262b38'
      }
    }
  },
  {
    id: 'editorial',
    name: '纸墨画廊',
    englishName: 'Editorial Paper',
    accentLabel: '温润石灰纸 · 墨松',
    contextLabel: '低眩光微暖典藏底衬 / 暖墨炭底，长时间阅览更护眼',
    geometryLabel: '柔和圆角 · Manrope',
    swatchClass: 'theme-swatch-editorial',
    previewRadius: 'rounded-[8px]',
    preview: {
      light: {
        canvas: '#f4f0e8',
        sidebar: '#faf8f3',
        card: '#fffefb',
        accent: '#1f5c4d',
        border: '#e2dcd1'
      },
      dark: {
        canvas: '#121110',
        sidebar: '#171513',
        card: '#1e1b18',
        accent: '#389e85',
        border: '#2f2b26'
      }
    }
  },
  {
    id: 'blueprint',
    name: '极客仪控',
    englishName: 'Technical Blueprint',
    accentLabel: '瑞士冰瓷 · 青碧',
    contextLabel: '精工冰白底衬 / 深夜空蓝底，锐利高密度工程态',
    geometryLabel: '锐利圆角 · DM Sans',
    swatchClass: 'theme-swatch-blueprint',
    previewRadius: 'rounded-[3px]',
    preview: {
      light: {
        canvas: '#eff3f8',
        sidebar: '#f7fafe',
        card: '#ffffff',
        accent: '#0b7485',
        border: '#d5dee8'
      },
      dark: {
        canvas: '#0a0f16',
        sidebar: '#0f1621',
        card: '#141d2b',
        accent: '#14adc4',
        border: '#222e40'
      }
    }
  }
];

const THEME_STORAGE_KEY = 'flowlens_theme';
const MODE_STORAGE_KEY = 'flowlens_mode';
const APPEARANCE_EVENT = 'flowlens:appearance-change';

const VALID_THEMES = new Set<ThemeId>(['studio', 'editorial', 'blueprint']);
const LEGACY_THEME_MAP: Record<string, ThemeId> = {
  cobalt: 'studio',
  violet: 'studio',
  emerald: 'blueprint',
  obsidian: 'editorial',
  'porcelain-slate': 'blueprint',
  'ivory-press': 'editorial',
  'greige-atelier': 'editorial'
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
  return 'studio';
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
  root.classList.toggle('dark', mode === 'dark');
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
