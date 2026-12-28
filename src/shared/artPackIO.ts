import { resolveArtists } from './artists';
import { ARTIST_IDS, ARTISTS } from './constants';
import { ArtistId, ArtistOverrides, CustomArtItem } from './types';

export const MAX_ART_PACK_ITEMS = 70;
export const MAX_ART_DATA_URL_LENGTH = 350_000;
export const MAX_ART_HTTPS_URL_LENGTH = 2048;

export interface ParseArtPackOptions {
  allowHttpsUrls?: boolean;
  artistOverrides?: ArtistOverrides;
}

export function resolveArtistIdFromKey(
  rawKey: unknown,
  artistOverrides?: ArtistOverrides
): ArtistId | null {
  if (typeof rawKey !== 'string') return null;
  const norm = rawKey.trim().toLowerCase();
  if (!norm) return null;

  const exactId = ARTIST_IDS.find((id) => id === norm);
  if (exactId) return exactId;

  const resolved = resolveArtists(artistOverrides);
  const resolvedNameMatches = resolved.filter((a) => a.name.trim().toLowerCase() === norm);
  if (resolvedNameMatches.length === 1) return resolvedNameMatches[0].id;
  if (resolvedNameMatches.length > 1) return null;

  const resolvedShortMatches = resolved.filter((a) => a.shortName.trim().toLowerCase() === norm);
  if (resolvedShortMatches.length === 1) return resolvedShortMatches[0].id;
  if (resolvedShortMatches.length > 1) return null;

  const defaultNameMatches = ARTISTS.filter((a) => a.name.trim().toLowerCase() === norm);
  if (defaultNameMatches.length === 1) return defaultNameMatches[0].id;
  if (defaultNameMatches.length > 1) return null;

  const defaultShortMatches = ARTISTS.filter((a) => a.shortName.trim().toLowerCase() === norm);
  if (defaultShortMatches.length === 1) return defaultShortMatches[0].id;

  return null;
}

function isValidArtImageUrl(value: unknown, allowHttpsUrls: boolean): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (value.startsWith('data:image/')) {
    return value.length <= MAX_ART_DATA_URL_LENGTH;
  }
  if (!allowHttpsUrls || value.length > MAX_ART_HTTPS_URL_LENGTH) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ArtPackFileV1 {
  version: 1;
  packName: string;
  exportedAt: string;
  items: CustomArtItem[];
}

export type ParseArtPackResult =
  | {
      ok: true;
      packName: string;
      items: CustomArtItem[];
      skipped: number;
    }
  | {
      ok: false;
      error: string;
    };

const DEFAULT_PACK_NAME = 'Custom Gallery Pack';
const DEFAULT_TITLE = 'Custom Piece';
const MAX_TITLE_LENGTH = 48;

function cleanTitle(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      return trimmed.slice(0, MAX_TITLE_LENGTH);
    }
  }
  return DEFAULT_TITLE;
}

function fallbackId(index: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `art-${Date.now()}-${index}-${rand}`;
}

function cleanItem(
  raw: unknown,
  index: number,
  options: ParseArtPackOptions = {},
  forcedArtistId?: ArtistId
): CustomArtItem | null {
  const allowHttpsUrls = Boolean(options.allowHttpsUrls);
  const artistOverrides = options.artistOverrides;

  if (typeof raw === 'string') {
    if (!forcedArtistId || !isValidArtImageUrl(raw, allowHttpsUrls)) {
      return null;
    }
    return {
      id: fallbackId(index),
      title: DEFAULT_TITLE,
      dataUrl: raw,
      artistId: forcedArtistId,
    };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const dataUrl = record.dataUrl !== undefined ? record.dataUrl : record.url;
  if (!isValidArtImageUrl(dataUrl, allowHttpsUrls)) {
    return null;
  }

  let resolvedArtistId: ArtistId | undefined;
  if (forcedArtistId !== undefined) {
    resolvedArtistId = forcedArtistId;
  } else {
    const hasArtistField = 'artistId' in record || 'artist' in record;
    const rawArtist = record.artistId !== undefined ? record.artistId : record.artist;
    if (hasArtistField && rawArtist !== undefined) {
      const matched = resolveArtistIdFromKey(rawArtist, artistOverrides);
      if (!matched) {
        return null;
      }
      resolvedArtistId = matched;
    }
  }

  const id =
    typeof record.id === 'string' && record.id.trim().length > 0
      ? record.id.trim()
      : fallbackId(index);

  const title = cleanTitle(record.title);

  const item: CustomArtItem = {
    id,
    title,
    dataUrl,
  };
  if (resolvedArtistId !== undefined) {
    item.artistId = resolvedArtistId;
  }
  return item;
}

export function serializeArtPack(
  items: CustomArtItem[],
  packName = DEFAULT_PACK_NAME
): string {
  const cleanedPackName = packName.trim() || DEFAULT_PACK_NAME;
  const cleanedItems: CustomArtItem[] = [];

  for (let i = 0; i < items.length && cleanedItems.length < MAX_ART_PACK_ITEMS; i += 1) {
    const cleaned = cleanItem(items[i], i);
    if (cleaned) {
      cleanedItems.push(cleaned);
    }
  }

  const payload: ArtPackFileV1 = {
    version: 1,
    packName: cleanedPackName,
    exportedAt: new Date().toISOString(),
    items: cleanedItems,
  };

  return JSON.stringify(payload, null, 2);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function parseArtPackJson(
  raw: string,
  options?: ParseArtPackOptions
): ParseArtPackResult {
  const parseOpts: ParseArtPackOptions = options ?? {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON file.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Invalid art pack format.' };
  }

  const record = parsed;
  if (record.version !== 1) {
    return { ok: false, error: 'Unsupported art pack version (expected version 1).' };
  }

  const grouped = isPlainObject(record.artists)
    ? record.artists
    : isPlainObject(record.byArtist)
      ? record.byArtist
      : null;
  const hasItemsArray = Array.isArray(record.items);

  if (!grouped && !hasItemsArray) {
    return { ok: false, error: 'Art pack file is missing an items list.' };
  }

  const packName =
    typeof record.packName === 'string' && record.packName.trim().length > 0
      ? record.packName.trim()
      : DEFAULT_PACK_NAME;

  const items: CustomArtItem[] = [];
  let skipped = 0;
  let globalIndex = 0;

  if (grouped) {
    for (const [key, entries] of Object.entries(grouped)) {
      if (!Array.isArray(entries)) {
        skipped += 1;
        continue;
      }
      const resolvedId = resolveArtistIdFromKey(key, parseOpts.artistOverrides);
      if (!resolvedId) {
        skipped += entries.length;
        globalIndex += entries.length;
        continue;
      }
      for (let i = 0; i < entries.length; i += 1) {
        const idx = globalIndex++;
        if (items.length >= MAX_ART_PACK_ITEMS) {
          skipped += 1;
          continue;
        }
        const cleaned = cleanItem(entries[i], idx, parseOpts, resolvedId);
        if (!cleaned) {
          skipped += 1;
          continue;
        }
        items.push(cleaned);
      }
    }
  }

  if (hasItemsArray) {
    const rawItems = record.items as unknown[];
    for (let i = 0; i < rawItems.length; i += 1) {
      const idx = globalIndex++;
      if (items.length >= MAX_ART_PACK_ITEMS) {
        skipped += 1;
        continue;
      }

      const cleaned = cleanItem(rawItems[i], idx, parseOpts);
      if (!cleaned) {
        skipped += 1;
        continue;
      }

      items.push(cleaned);
    }
  }

  if (items.length === 0) {
    return { ok: false, error: 'No valid artwork images found in pack file.' };
  }

  return {
    ok: true,
    packName,
    items,
    skipped,
  };
}

export function groupArtByArtist(
  items: CustomArtItem[]
): Array<{
  artistId: ArtistId | undefined;
  images: Array<{ id: string; title: string; dataUrl: string }>;
}> {
  const groups = new Map<
    ArtistId | undefined,
    Array<{ id: string; title: string; dataUrl: string }>
  >();

  for (const item of items) {
    const key = item.artistId;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push({
      id: item.id,
      title: item.title,
      dataUrl: item.dataUrl,
    });
  }

  return Array.from(groups.entries()).map(([artistId, images]) => ({
    artistId,
    images,
  }));
}
