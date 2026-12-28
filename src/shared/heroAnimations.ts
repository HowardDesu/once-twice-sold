import { ViewMode } from './viewMode';

export type HeroAnimationSlotId =
  | 'GAVEL_SLAM'
  | 'COIN_FOUNTAIN'
  | 'WINNER_TROPHY'
  | 'BLIND_ENVELOPE'
  | 'GOING_ONCE'
  | 'GOING_TWICE';

export type ThreeShowpieceSlotId = 'GAVEL_SLAM' | 'COIN_FOUNTAIN' | 'WINNER_TROPHY';

export const CORE_HERO_ANIMATION_SLOTS: readonly HeroAnimationSlotId[] = [
  'GAVEL_SLAM',
  'COIN_FOUNTAIN',
  'WINNER_TROPHY',
  'BLIND_ENVELOPE',
] as const;

export const TV_3D_SHOWPIECE_SLOTS: readonly ThreeShowpieceSlotId[] = [
  'GAVEL_SLAM',
  'COIN_FOUNTAIN',
  'WINNER_TROPHY',
] as const;

export const HERO_ANIMATION_SLOTS: readonly HeroAnimationSlotId[] = [
  ...CORE_HERO_ANIMATION_SLOTS,
  'GOING_ONCE',
  'GOING_TWICE',
] as const;

export const HERO_ANIMATION_MANIFEST_URL = '/animations/manifest.json';

export type LottieAnimationData = Record<string, unknown>;

export interface TvClipEntry {
  webm?: string;
  mov?: string;
  mp4?: string;
  fallbackImage?: string;
}

const HERO_SLOT_SET = new Set<string>(HERO_ANIMATION_SLOTS);
const THREE_SLOT_SET = new Set<string>(TV_3D_SHOWPIECE_SLOTS);
const MAX_MANIFEST_URL_LENGTH = 2048;

export function is3DShowpieceSlot(slotId: HeroAnimationSlotId): slotId is ThreeShowpieceSlotId {
  return THREE_SLOT_SET.has(slotId);
}

export function shouldEnable3DShowpiece(viewMode: ViewMode, viewportWidth = 1024): boolean {
  if (viewMode === 'TV') return true;
  if (viewMode === 'CONTROLLER') return false;
  return Number.isFinite(viewportWidth) && viewportWidth >= 900;
}

export function isValidLottieJson(value: unknown): value is LottieAnimationData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  const { fr, w, h, ip, op, layers } = rec;

  if (typeof fr !== 'number' || !Number.isFinite(fr) || fr <= 0) return false;
  if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) return false;
  if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0) return false;
  if (typeof ip !== 'number' || !Number.isFinite(ip)) return false;
  if (typeof op !== 'number' || !Number.isFinite(op) || op <= ip) return false;
  if (!Array.isArray(layers) || layers.length === 0) return false;

  return true;
}

function isSafeAnimationUrl(raw: unknown, extRegex: RegExp): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_MANIFEST_URL_LENGTH) return false;

  // Reject protocol-relative, data:, javascript:, and traversal paths
  if (trimmed.startsWith('//') || trimmed.includes('..')) return false;

  if (trimmed.startsWith('/animations/')) {
    return new RegExp(`${extRegex.source.replace(/\$$/, '')}(?:[?#].*)?$`, 'i').test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return extRegex.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function parseHeroAnimationManifest(
  raw: unknown
): Partial<Record<HeroAnimationSlotId, string>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const files = (raw as Record<string, unknown>).files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    return {};
  }

  const out: Partial<Record<HeroAnimationSlotId, string>> = {};
  for (const [key, value] of Object.entries(files as Record<string, unknown>)) {
    if (!HERO_SLOT_SET.has(key)) continue;
    if (typeof value === 'string' && isSafeAnimationUrl(value, /\.json$/i)) {
      out[key as HeroAnimationSlotId] = value.trim();
    }
  }
  return out;
}

const WEBM_RE = /\.webm$/i;
const MOV_RE = /\.mov$/i;
const MP4_RE = /\.mp4$/i;
const IMAGE_RE = /\.(?:webp|apng|png|gif)$/i;

export function parseHeroTvClipsManifest(
  raw: unknown
): Partial<Record<HeroAnimationSlotId, TvClipEntry>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const tvClips = (raw as Record<string, unknown>).tvClips;
  if (!tvClips || typeof tvClips !== 'object' || Array.isArray(tvClips)) {
    return {};
  }

  const out: Partial<Record<HeroAnimationSlotId, TvClipEntry>> = {};
  for (const [key, value] of Object.entries(tvClips as Record<string, unknown>)) {
    if (!HERO_SLOT_SET.has(key)) continue;

    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (isSafeAnimationUrl(trimmed, WEBM_RE)) {
        out[key as HeroAnimationSlotId] = { webm: trimmed };
      } else if (isSafeAnimationUrl(trimmed, MOV_RE)) {
        out[key as HeroAnimationSlotId] = { mov: trimmed };
      } else if (isSafeAnimationUrl(trimmed, MP4_RE)) {
        out[key as HeroAnimationSlotId] = { mp4: trimmed };
      } else if (isSafeAnimationUrl(trimmed, IMAGE_RE)) {
        out[key as HeroAnimationSlotId] = { fallbackImage: trimmed };
      }
      continue;
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const rec = value as Record<string, unknown>;
    const entry: TvClipEntry = {};
    if (typeof rec.webm === 'string' && isSafeAnimationUrl(rec.webm, WEBM_RE)) {
      entry.webm = rec.webm.trim();
    }
    if (typeof rec.mov === 'string' && isSafeAnimationUrl(rec.mov, MOV_RE)) {
      entry.mov = rec.mov.trim();
    }
    if (typeof rec.mp4 === 'string' && isSafeAnimationUrl(rec.mp4, MP4_RE)) {
      entry.mp4 = rec.mp4.trim();
    }
    if (
      typeof rec.fallbackImage === 'string' &&
      isSafeAnimationUrl(rec.fallbackImage, IMAGE_RE)
    ) {
      entry.fallbackImage = rec.fallbackImage.trim();
    }
    if (entry.webm || entry.mov || entry.mp4 || entry.fallbackImage) {
      out[key as HeroAnimationSlotId] = entry;
    }
  }
  return out;
}
