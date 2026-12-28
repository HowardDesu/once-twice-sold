import { parseArtPackJson } from '../src/shared/artPackIO';
import { sanitizeArtistOverride } from '../src/shared/artists';
import { ARTIST_IDS } from '../src/shared/constants';
import { ArtistId, ArtistOverrides, CustomArtItem } from '../src/shared/types';

export interface EasterEggServerConfig {
  pin: string;
  label: string;
  badge: string;
  artists: ArtistOverrides;
  artPackUrl?: string;
  artPackToken?: string;
}

export type FetchEasterEggArtPackResult =
  | { ok: true; items: CustomArtItem[]; packName: string; skipped?: number }
  | { ok: false; error: string };

const DEFAULT_LABEL = 'Party Edition';
const DEFAULT_BADGE = '🎉 VIP';
const MAX_LABEL_LENGTH = 40;
const MAX_BADGE_LENGTH = 16;
const MAX_URL_LENGTH = 2048;
const FETCH_TIMEOUT_MS = 15_000;

function truncateChars(value: string, maxChars: number): string {
  return Array.from(value).slice(0, maxChars).join('');
}

function isValidArtPackUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function parseEasterEggEnv(
  env: Record<string, string | undefined>
): EasterEggServerConfig | null {
  const pin = env.EASTER_EGG_PIN?.trim() ?? '';
  if (!pin) return null;

  let label = DEFAULT_LABEL;
  let badge = DEFAULT_BADGE;
  const artists: ArtistOverrides = {};

  const rawConfig = env.EASTER_EGG_CONFIG?.trim();
  if (rawConfig) {
    try {
      const parsed = JSON.parse(rawConfig) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        if (typeof rec.label === 'string' && rec.label.trim()) {
          label = truncateChars(rec.label.trim(), MAX_LABEL_LENGTH);
        }
        if (typeof rec.badge === 'string' && rec.badge.trim()) {
          badge = truncateChars(rec.badge.trim(), MAX_BADGE_LENGTH);
        }
        if (rec.artists && typeof rec.artists === 'object' && !Array.isArray(rec.artists)) {
          const rawArtists = rec.artists as Record<string, unknown>;
          for (const artistId of ARTIST_IDS) {
            if (artistId in rawArtists) {
              const sanitized = sanitizeArtistOverride(rawArtists[artistId]);
              if (sanitized) {
                artists[artistId as ArtistId] = sanitized;
              }
            }
          }
        }
      }
    } catch {
      // Ignore malformed EASTER_EGG_CONFIG JSON and fall back to defaults
    }
  }

  const rawUrl = env.EASTER_EGG_ART_PACK_URL?.trim();
  const artPackUrl = rawUrl && isValidArtPackUrl(rawUrl) ? rawUrl : undefined;
  const rawToken = env.EASTER_EGG_ART_PACK_TOKEN?.trim();
  const artPackToken = rawToken ? rawToken : undefined;

  return {
    pin,
    label,
    badge,
    artists,
    ...(artPackUrl ? { artPackUrl } : {}),
    ...(artPackToken ? { artPackToken } : {}),
  };
}

export async function fetchEasterEggArtPack(
  config: EasterEggServerConfig,
  fetchImpl: typeof fetch = fetch
): Promise<FetchEasterEggArtPackResult> {
  if (!config.artPackUrl) {
    return { ok: false, error: 'No Easter Egg art pack URL configured.' };
  }
  if (!isValidArtPackUrl(config.artPackUrl)) {
    return { ok: false, error: 'Invalid Easter Egg art pack URL.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, FETCH_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {};
    if (config.artPackToken) {
      headers.Authorization = `Bearer ${config.artPackToken}`;
    }

    const res = await fetchImpl(config.artPackUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, error: `Art pack fetch failed (HTTP ${res.status}).` };
    }

    const text = await res.text();
    const parsed = parseArtPackJson(text, {
      allowHttpsUrls: true,
      artistOverrides: config.artists,
    });
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }

    return {
      ok: true,
      items: parsed.items,
      packName: parsed.packName,
      skipped: parsed.skipped,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: 'Art pack fetch timed out.' };
    }
    return { ok: false, error: 'Failed to fetch art pack.' };
  } finally {
    clearTimeout(timeout);
  }
}
