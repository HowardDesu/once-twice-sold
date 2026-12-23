import { useEffect, useState } from 'react';

export type UiThemeId =
  | 'cozy'
  | 'woodland'
  | 'sakura'
  | 'toybox'
  | 'original'
  | 'pixel'
  | 'animated'
  | 'deco';

export interface UiThemeMeta {
  id: UiThemeId;
  label: string;
  shortLabel: string;
  tagline: string;
  icon: string;
  swatchTable: string;
  swatchCard: string;
  swatchAccent: string;
  swatchInk: string;
  qrDark: string;
  qrLight: string;
  pageTitle: string;
}

export const UI_THEME_STORAGE_KEY = 'modern-art-ui-theme';

export const DEFAULT_UI_THEME: UiThemeId = 'cozy';

export const UI_THEMES: readonly UiThemeMeta[] = [
  {
    id: 'cozy',
    label: 'Cozy Gallery',
    shortLabel: 'Cozy',
    tagline: 'Cream linen & cocoa ink',
    icon: '🎨',
    swatchTable: '#fbf3e4',
    swatchCard: '#fffdf7',
    swatchAccent: '#ff6b6b',
    swatchInk: '#3d2b1f',
    qrDark: '#3d2b1f',
    qrLight: '#fffdf7',
    pageTitle: '🎨 Once, Twice, Sold! — Cozy Gallery',
  },
  {
    id: 'woodland',
    label: 'Woodland Table',
    shortLabel: 'Felt',
    tagline: 'Green felt & walnut wood',
    icon: '🌲',
    swatchTable: '#2d5a43',
    swatchCard: '#fbf5e4',
    swatchAccent: '#d97706',
    swatchInk: '#382214',
    qrDark: '#382214',
    qrLight: '#fbf5e4',
    pageTitle: '🌲 Once, Twice, Sold! — Woodland Table',
  },
  {
    id: 'sakura',
    label: 'Sakura Café',
    shortLabel: 'Sakura',
    tagline: 'Pink gingham & berry ink',
    icon: '🌸',
    swatchTable: '#ffe8f0',
    swatchCard: '#fffafd',
    swatchAccent: '#f472b6',
    swatchInk: '#592542',
    qrDark: '#592542',
    qrLight: '#fffafd',
    pageTitle: '🌸 Once, Twice, Sold! — Sakura Café',
  },
  {
    id: 'toybox',
    label: 'Retro Toybox',
    shortLabel: 'Toybox',
    tagline: 'Sunny grid & pop colors',
    icon: '🎲',
    swatchTable: '#fff7d6',
    swatchCard: '#ffffff',
    swatchAccent: '#3b82f6',
    swatchInk: '#173153',
    qrDark: '#173153',
    qrLight: '#ffffff',
    pageTitle: '🎲 Once, Twice, Sold! — Retro Toybox',
  },
  {
    id: 'original',
    label: 'Original Mono',
    shortLabel: 'Mono',
    tagline: 'Brutalist grid & monospace',
    icon: '⬛',
    swatchTable: '#f6f5f0',
    swatchCard: '#ffffff',
    swatchAccent: '#111111',
    swatchInk: '#111111',
    qrDark: '#111111',
    qrLight: '#ffffff',
    pageTitle: 'ONCE, TWICE, SOLD! // GALLERY',
  },
  {
    id: 'pixel',
    label: '8-Bit Arcade',
    shortLabel: 'Pixel',
    tagline: 'CRT scanlines & pixel font',
    icon: '👾',
    swatchTable: '#16162e',
    swatchCard: '#24244a',
    swatchAccent: '#4ade80',
    swatchInk: '#38bdf8',
    qrDark: '#16162e',
    qrLight: '#f8fafc',
    pageTitle: '👾 ONCE, TWICE, SOLD! — 8-BIT ARCADE',
  },
  {
    id: 'animated',
    label: 'Animated Pop',
    shortLabel: 'Comic',
    tagline: 'Motion, halftone & Bangers',
    icon: '✨',
    swatchTable: '#fef08a',
    swatchCard: '#ffffff',
    swatchAccent: '#f97316',
    swatchInk: '#18181b',
    qrDark: '#18181b',
    qrLight: '#ffffff',
    pageTitle: '✨ ONCE, TWICE, SOLD! — ANIMATED POP!',
  },
  {
    id: 'deco',
    label: 'Art Deco Gala',
    shortLabel: 'Deco',
    tagline: 'Velvet dark, gold & serif',
    icon: '🏛️',
    swatchTable: '#11131a',
    swatchCard: '#1c202c',
    swatchAccent: '#d4af37',
    swatchInk: '#d4af37',
    qrDark: '#11131a',
    qrLight: '#f4efe2',
    pageTitle: '🏛️ Once, Twice, Sold! — Art Deco Gala',
  },
] as const;

export function isUiThemeId(value: string | null): value is UiThemeId {
  return (
    value === 'cozy' ||
    value === 'woodland' ||
    value === 'sakura' ||
    value === 'toybox' ||
    value === 'original' ||
    value === 'pixel' ||
    value === 'animated' ||
    value === 'deco'
  );
}

export function getUiThemeMeta(id: UiThemeId): UiThemeMeta {
  return UI_THEMES.find((t) => t.id === id) ?? UI_THEMES[0];
}

function readStoredUiTheme(): UiThemeId {
  if (typeof window === 'undefined') return DEFAULT_UI_THEME;
  try {
    const raw = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
    if (isUiThemeId(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage access errors (private browsing)
  }
  return DEFAULT_UI_THEME;
}

export function useUiTheme() {
  const [theme, setThemeState] = useState<UiThemeId>(() => readStoredUiTheme());

  useEffect(() => {
    const meta = getUiThemeMeta(theme);
    document.documentElement.setAttribute('data-theme', theme);
    document.title = meta.pageTitle;
  }, [theme]);

  const setTheme = (next: UiThemeId) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(UI_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  };

  return {
    theme,
    setTheme,
    themeMeta: getUiThemeMeta(theme),
  };
}
