import { useCallback, useState } from 'react';
import {
  getViewModeQueryParam,
  parseViewModeParam,
  VIEW_MODE_STORAGE_KEY,
  ViewMode,
} from '../shared/viewMode';

function readInitialViewMode(): ViewMode {
  if (typeof window === 'undefined') return 'STANDARD';
  const fromUrl = parseViewModeParam(window.location.search);
  if (fromUrl) {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, fromUrl);
    } catch {
      // Ignore storage errors
    }
    return fromUrl;
  }
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === 'STANDARD' || saved === 'CONTROLLER' || saved === 'TV') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'STANDARD';
}

export function useViewMode() {
  const [viewMode, setViewModeState] = useState<ViewMode>(() => readInitialViewMode());

  const setViewMode = useCallback((next: ViewMode) => {
    setViewModeState(next);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    try {
      const url = new URL(window.location.href);
      const param = getViewModeQueryParam(next);
      if (param) {
        url.searchParams.set('view', param);
      } else {
        url.searchParams.delete('view');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history errors
    }
  }, []);

  return { viewMode, setViewMode };
}
