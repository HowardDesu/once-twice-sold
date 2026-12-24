export type ViewMode = 'STANDARD' | 'CONTROLLER' | 'TV';

export const VIEW_MODE_STORAGE_KEY = 'once-twice-sold-view-mode';

export function parseViewModeParam(search: string): ViewMode | null {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const raw = params.get('view')?.trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'tv' || raw === 'board') return 'TV';
  if (raw === 'controller' || raw === 'pad') return 'CONTROLLER';
  if (raw === 'standard' || raw === 'full') return 'STANDARD';
  return null;
}

export function getViewModeQueryParam(mode: ViewMode): string | null {
  switch (mode) {
    case 'TV':
      return 'tv';
    case 'CONTROLLER':
      return 'controller';
    case 'STANDARD':
      return null;
  }
}

export function buildControllerJoinUrl(baseUrl: string): string {
  try {
    const url = new URL(baseUrl);
    url.searchParams.set('view', 'controller');
    return url.toString();
  } catch {
    const cleaned = baseUrl.replace(/([?&])view=[^&]*&?/g, '$1').replace(/[?&]$/, '');
    const sep = cleaned.includes('?') ? '&' : '?';
    return `${cleaned}${sep}view=controller`;
  }
}
