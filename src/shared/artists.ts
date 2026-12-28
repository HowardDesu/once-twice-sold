import { ARTIST_MAP, ARTISTS } from './constants';
import { ArtistDefinition, ArtistId, ArtistOverride, ArtistOverrides } from './types';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function sanitizeArtistOverride(raw: unknown): ArtistOverride | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 24) : '';
  if (!name) return null;

  const rawShort = typeof rec.shortName === 'string' ? rec.shortName.trim() : '';
  const autoShort = name.replace(/\s+/g, '').slice(0, 6).toUpperCase();
  const shortName = (rawShort || autoShort).slice(0, 6).toUpperCase();

  const override: ArtistOverride = { name, shortName };
  if (isValidHexColor(rec.accentColor)) {
    override.accentColor = rec.accentColor.trim();
  }
  if (isValidHexColor(rec.secondaryColor)) {
    override.secondaryColor = rec.secondaryColor.trim();
  }
  return override;
}

export function resolveArtist(
  artistId: ArtistId,
  overrides?: ArtistOverrides
): ArtistDefinition {
  const base = ARTIST_MAP[artistId];
  const o = overrides?.[artistId];
  if (!o) return base;

  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 24) : base.name;
  const shortName =
    typeof o.shortName === 'string' && o.shortName.trim()
      ? o.shortName.trim().slice(0, 6).toUpperCase()
      : base.shortName;

  return {
    ...base,
    name,
    shortName,
    accentColor: isValidHexColor(o.accentColor) ? o.accentColor.trim() : base.accentColor,
    secondaryColor: isValidHexColor(o.secondaryColor) ? o.secondaryColor.trim() : base.secondaryColor,
  };
}

export function resolveArtists(overrides?: ArtistOverrides): ArtistDefinition[] {
  if (!overrides) return ARTISTS;
  return ARTISTS.map((a) => resolveArtist(a.id, overrides));
}

export function resolveArtistMap(
  overrides?: ArtistOverrides
): Record<ArtistId, ArtistDefinition> {
  if (!overrides) return ARTIST_MAP;
  const map = {} as Record<ArtistId, ArtistDefinition>;
  for (const a of ARTISTS) {
    map[a.id] = resolveArtist(a.id, overrides);
  }
  return map;
}
