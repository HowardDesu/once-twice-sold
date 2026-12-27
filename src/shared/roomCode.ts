import { getViewModeQueryParam, ViewMode } from './viewMode';

export const ROOM_CODE_LENGTH = 4;
// Unambiguous uppercase alphabet (excludes 0, O, 1, I, L)
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const RECENT_ROOM_STORAGE_KEY = 'once-twice-sold-recent-room';

export function normalizeRoomCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{4}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function generateRoomCode(rng?: () => number): string {
  const chars: string[] = [];
  if (!rng && typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    const bytes = new Uint8Array(ROOM_CODE_LENGTH);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      chars.push(ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length]);
    }
    return chars.join('');
  }
  const random = rng ?? Math.random;
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(random() * ROOM_CODE_ALPHABET.length) % ROOM_CODE_ALPHABET.length;
    chars.push(ROOM_CODE_ALPHABET[Math.max(0, idx)]);
  }
  return chars.join('');
}

export function parseRoomCodeFromSearch(search: string): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  return normalizeRoomCode(params.get('room'));
}

export function buildRoomJoinUrl(
  baseUrl: string,
  roomCode: string | null | undefined,
  viewMode?: ViewMode
): string {
  const code = normalizeRoomCode(roomCode);
  try {
    const url = new URL(baseUrl);
    if (code) {
      url.searchParams.set('room', code);
    } else {
      url.searchParams.delete('room');
    }
    if (viewMode !== undefined) {
      const viewParam = getViewModeQueryParam(viewMode);
      if (viewParam) {
        url.searchParams.set('view', viewParam);
      } else {
        url.searchParams.delete('view');
      }
    }
    return url.toString();
  } catch {
    let cleaned = baseUrl;
    const hashIdx = cleaned.indexOf('#');
    const hash = hashIdx >= 0 ? cleaned.slice(hashIdx) : '';
    if (hashIdx >= 0) cleaned = cleaned.slice(0, hashIdx);

    const qIdx = cleaned.indexOf('?');
    const path = qIdx >= 0 ? cleaned.slice(0, qIdx) : cleaned;
    const params = new URLSearchParams(qIdx >= 0 ? cleaned.slice(qIdx + 1) : '');
    if (code) {
      params.set('room', code);
    } else {
      params.delete('room');
    }
    if (viewMode !== undefined) {
      const viewParam = getViewModeQueryParam(viewMode);
      if (viewParam) {
        params.set('view', viewParam);
      } else {
        params.delete('view');
      }
    }
    const qs = params.toString();
    return `${path}${qs ? `?${qs}` : ''}${hash}`;
  }
}

export function getSessionStorageKey(roomCode: string | null): string {
  return roomCode ? `once-twice-sold-session-${roomCode}` : 'modern-art-session-token';
}
