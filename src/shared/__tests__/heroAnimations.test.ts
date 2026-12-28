import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CORE_HERO_ANIMATION_SLOTS,
  HERO_ANIMATION_SLOTS,
  isValidLottieJson,
  parseHeroAnimationManifest,
} from '../heroAnimations';

const PUBLIC_DIR = fileURLToPath(new URL('../../../public', import.meta.url));
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'animations', 'manifest.json');

function makeValidLottie(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: '5.7.4',
    fr: 60,
    ip: 0,
    op: 60,
    w: 200,
    h: 200,
    nm: 'TestHero',
    ddd: 0,
    assets: [],
    layers: [{ ty: 4, nm: 'shape', shapes: [] }],
    ...overrides,
  };
}

describe('isValidLottieJson', () => {
  it('accepts valid Lottie JSON objects', () => {
    expect(isValidLottieJson(makeValidLottie())).toBe(true);
    expect(isValidLottieJson(makeValidLottie({ ip: 10, op: 45, fr: 29.97, w: 128, h: 96 }))).toBe(
      true
    );
  });

  it('rejects null, primitives, and arrays', () => {
    expect(isValidLottieJson(null)).toBe(false);
    expect(isValidLottieJson(undefined)).toBe(false);
    expect(isValidLottieJson('lottie')).toBe(false);
    expect(isValidLottieJson(123)).toBe(false);
    expect(isValidLottieJson(true)).toBe(false);
    expect(isValidLottieJson([])).toBe(false);
    expect(isValidLottieJson([makeValidLottie()])).toBe(false);
  });

  it('rejects missing, non-array, or empty layers', () => {
    const withoutLayers = makeValidLottie();
    delete withoutLayers.layers;
    expect(isValidLottieJson(withoutLayers)).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ layers: [] }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ layers: null }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ layers: {} }))).toBe(false);
  });

  it('rejects invalid frame range (op <= ip or non-finite ip/op)', () => {
    expect(isValidLottieJson(makeValidLottie({ ip: 30, op: 30 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ ip: 60, op: 10 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ ip: Number.NaN }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ op: Number.POSITIVE_INFINITY }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ ip: Number.NEGATIVE_INFINITY }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ op: '60' }))).toBe(false);
  });

  it('rejects non-positive or non-finite frame rates', () => {
    expect(isValidLottieJson(makeValidLottie({ fr: 0 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ fr: -60 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ fr: Number.NaN }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ fr: Number.POSITIVE_INFINITY }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ fr: '60' }))).toBe(false);
  });

  it('rejects non-positive or non-finite dimensions', () => {
    expect(isValidLottieJson(makeValidLottie({ w: 0 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ h: 0 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ w: -200 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ h: -100 }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ w: Number.NaN }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ h: Number.POSITIVE_INFINITY }))).toBe(false);
    expect(isValidLottieJson(makeValidLottie({ w: '200' }))).toBe(false);
  });
});

describe('parseHeroAnimationManifest', () => {
  it('keeps valid HERO_ANIMATION_SLOTS with local /animations/*.json or https://*.json URLs', () => {
    const manifest = {
      files: {
        GAVEL_SLAM: ' /animations/gavel_slam.json ',
        COIN_FOUNTAIN: '/animations/coin_fountain.json?v=2',
        WINNER_TROPHY: '/animations/winner_trophy.json#hero',
        BLIND_ENVELOPE: 'https://cdn.example.com/lottie/blind_envelope.json',
        GOING_ONCE: 'https://cdn.example.com/lottie/going_once.json?cache=1',
        GOING_TWICE: '/animations/going_twice.JSON',
      },
    };

    const parsed = parseHeroAnimationManifest(manifest);
    expect(Object.keys(parsed).sort()).toEqual([...HERO_ANIMATION_SLOTS].sort());
    expect(parsed).toEqual({
      GAVEL_SLAM: '/animations/gavel_slam.json',
      COIN_FOUNTAIN: '/animations/coin_fountain.json?v=2',
      WINNER_TROPHY: '/animations/winner_trophy.json#hero',
      BLIND_ENVELOPE: 'https://cdn.example.com/lottie/blind_envelope.json',
      GOING_ONCE: 'https://cdn.example.com/lottie/going_once.json?cache=1',
      GOING_TWICE: '/animations/going_twice.JSON',
    });
  });

  it('strips unknown slots, unsafe schemes, traversal, protocol-relative, non-.json, and non-strings', () => {
    const manifest = {
      files: {
        UNKNOWN_SLOT: '/animations/unknown.json',
        GAVEL_SLAM: 'javascript:alert(1)',
        COIN_FOUNTAIN: 'data:application/json,{}',
        WINNER_TROPHY: '/animations/../secret.json',
        BLIND_ENVELOPE: '//cdn.example.com/blind.json',
        GOING_ONCE: '/animations/going_once.svg',
        GOING_TWICE: 'http://cdn.example.com/going_twice.json',
      },
    };
    expect(parseHeroAnimationManifest(manifest)).toEqual({});

    expect(
      parseHeroAnimationManifest({
        files: {
          GAVEL_SLAM: '/sfx/gavel.json',
          COIN_FOUNTAIN: 'https://cdn.example.com/coin.json.png',
          WINNER_TROPHY: 'https://cdn.example.com/a/../winner.json',
          BLIND_ENVELOPE: 42,
          GOING_ONCE: null,
          GOING_TWICE: { url: '/animations/x.json' },
        },
      })
    ).toEqual({});

    expect(
      parseHeroAnimationManifest({
        files: {
          GAVEL_SLAM: `/animations/${'a'.repeat(2050)}.json`,
          COIN_FOUNTAIN: '   ',
        },
      })
    ).toEqual({});
  });

  it('returns an empty object for malformed payloads', () => {
    expect(parseHeroAnimationManifest(null)).toEqual({});
    expect(parseHeroAnimationManifest(undefined)).toEqual({});
    expect(parseHeroAnimationManifest('manifest')).toEqual({});
    expect(parseHeroAnimationManifest(123)).toEqual({});
    expect(parseHeroAnimationManifest([])).toEqual({});
    expect(parseHeroAnimationManifest({})).toEqual({});
    expect(parseHeroAnimationManifest({ files: null })).toEqual({});
    expect(parseHeroAnimationManifest({ files: [] })).toEqual({});
    expect(parseHeroAnimationManifest({ files: 'bad' })).toEqual({});
  });
});

describe('bundled public/animations assets', () => {
  it('maps all CORE_HERO_ANIMATION_SLOTS to existing, valid Lottie JSON files', () => {
    expect(fs.existsSync(MANIFEST_PATH), `missing manifest at ${MANIFEST_PATH}`).toBe(true);

    const rawManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as unknown;
    const manifest = parseHeroAnimationManifest(rawManifest);

    for (const slot of CORE_HERO_ANIMATION_SLOTS) {
      expect(manifest[slot], `core slot ${slot} missing from manifest`).toBeDefined();
    }

    const entries = Object.entries(manifest);
    expect(entries.length).toBeGreaterThanOrEqual(CORE_HERO_ANIMATION_SLOTS.length);

    for (const [slot, url] of entries) {
      expect(url, `empty URL for ${slot}`).toBeTruthy();
      if (!url || !url.startsWith('/animations/')) continue;

      const cleanRel = url.split(/[?#]/, 1)[0].replace(/^\//, '');
      const filePath = path.join(PUBLIC_DIR, cleanRel);
      expect(fs.existsSync(filePath), `missing asset for ${slot}: ${filePath}`).toBe(true);

      const json = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
      expect(isValidLottieJson(json), `invalid Lottie JSON for ${slot}: ${filePath}`).toBe(true);
    }
  });
});
