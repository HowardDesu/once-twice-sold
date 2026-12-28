export type HeroAnimationSlotId =
  | 'GAVEL_SLAM'
  | 'COIN_FOUNTAIN'
  | 'WINNER_TROPHY'
  | 'BLIND_ENVELOPE'
  | 'GOING_ONCE'
  | 'GOING_TWICE';

export const CORE_HERO_ANIMATION_SLOTS: readonly HeroAnimationSlotId[] = [
  'GAVEL_SLAM',
  'COIN_FOUNTAIN',
  'WINNER_TROPHY',
  'BLIND_ENVELOPE',
] as const;

export const HERO_ANIMATION_SLOTS: readonly HeroAnimationSlotId[] = [
  ...CORE_HERO_ANIMATION_SLOTS,
  'GOING_ONCE',
  'GOING_TWICE',
] as const;

export const HERO_ANIMATION_MANIFEST_URL = '/animations/manifest.json';

export type LottieAnimationData = Record<string, unknown>;

const HERO_SLOT_SET = new Set<string>(HERO_ANIMATION_SLOTS);
const MAX_MANIFEST_URL_LENGTH = 2048;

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

function isSafeAnimationUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_MANIFEST_URL_LENGTH) return false;

  // Reject protocol-relative, data:, javascript:, and traversal paths
  if (trimmed.startsWith('//') || trimmed.includes('..')) return false;

  if (trimmed.startsWith('/animations/')) {
    return /\.json(?:[?#].*)?$/i.test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return /\.json$/i.test(parsed.pathname);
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
    if (isSafeAnimationUrl(value)) {
      out[key as HeroAnimationSlotId] = value.trim();
    }
  }
  return out;
}
