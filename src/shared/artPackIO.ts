import { ARTIST_IDS } from './constants';
import { ArtistId, CustomArtItem } from './types';

export const MAX_ART_PACK_ITEMS = 70;
export const MAX_ART_DATA_URL_LENGTH = 350_000;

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

function isValidArtistId(value: unknown): value is ArtistId {
  return typeof value === 'string' && ARTIST_IDS.includes(value as ArtistId);
}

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

function cleanItem(raw: unknown, index: number): CustomArtItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const dataUrl = record.dataUrl;
  if (
    typeof dataUrl !== 'string' ||
    !dataUrl.startsWith('data:image/') ||
    dataUrl.length > MAX_ART_DATA_URL_LENGTH
  ) {
    return null;
  }

  const rawArtistId = record.artistId;
  if (rawArtistId !== undefined && !isValidArtistId(rawArtistId)) {
    return null;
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
  if (rawArtistId !== undefined) {
    item.artistId = rawArtistId;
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

export function parseArtPackJson(raw: string): ParseArtPackResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid art pack format.' };
  }

  const record = parsed as Record<string, unknown>;
  if (record.version !== 1) {
    return { ok: false, error: 'Unsupported art pack version (expected version 1).' };
  }

  if (!Array.isArray(record.items)) {
    return { ok: false, error: 'Art pack file is missing an items list.' };
  }

  const packName =
    typeof record.packName === 'string' && record.packName.trim().length > 0
      ? record.packName.trim()
      : DEFAULT_PACK_NAME;

  const items: CustomArtItem[] = [];
  let skipped = 0;

  for (let i = 0; i < record.items.length; i += 1) {
    if (items.length >= MAX_ART_PACK_ITEMS) {
      skipped += 1;
      continue;
    }

    const cleaned = cleanItem(record.items[i], i);
    if (!cleaned) {
      skipped += 1;
      continue;
    }

    items.push(cleaned);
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
