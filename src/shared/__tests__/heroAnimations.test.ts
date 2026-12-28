import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CORE_HERO_ANIMATION_SLOTS,
  HERO_ANIMATION_SLOTS,
  is3DShowpieceSlot,
  isValidLottieJson,
  parseHeroAnimationManifest,
  parseHeroTvClipsManifest,
  shouldEnable3DShowpiece,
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

describe('is3DShowpieceSlot', () => {
  it('returns true only for the 3 built-in WebGL 3D showpiece slots', () => {
    expect(is3DShowpieceSlot('GAVEL_SLAM')).toBe(true);
    expect(is3DShowpieceSlot('COIN_FOUNTAIN')).toBe(true);
    expect(is3DShowpieceSlot('WINNER_TROPHY')).toBe(true);
  });

  it('returns false for non-3D slots', () => {
    expect(is3DShowpieceSlot('BLIND_ENVELOPE')).toBe(false);
    expect(is3DShowpieceSlot('GOING_ONCE')).toBe(false);
    expect(is3DShowpieceSlot('GOING_TWICE')).toBe(false);
  });
});

describe('shouldEnable3DShowpiece', () => {
  it('always enables 3D in TV mode even on narrow viewports', () => {
    expect(shouldEnable3DShowpiece('TV', 360)).toBe(true);
    expect(shouldEnable3DShowpiece('TV', 0)).toBe(true);
    expect(shouldEnable3DShowpiece('TV', Number.NaN)).toBe(true);
    expect(shouldEnable3DShowpiece('TV', 1920)).toBe(true);
  });

  it('always disables 3D in CONTROLLER mode even on wide viewports', () => {
    expect(shouldEnable3DShowpiece('CONTROLLER', 1920)).toBe(false);
    expect(shouldEnable3DShowpiece('CONTROLLER', 1024)).toBe(false);
    expect(shouldEnable3DShowpiece('CONTROLLER', 900)).toBe(false);
    expect(shouldEnable3DShowpiece('CONTROLLER', 360)).toBe(false);
  });

  it('enables 3D in STANDARD mode only when finite viewportWidth >= 900', () => {
    expect(shouldEnable3DShowpiece('STANDARD', 900)).toBe(true);
    expect(shouldEnable3DShowpiece('STANDARD', 1280)).toBe(true);
    expect(shouldEnable3DShowpiece('STANDARD', 899)).toBe(false);
    expect(shouldEnable3DShowpiece('STANDARD', 360)).toBe(false);
    expect(shouldEnable3DShowpiece('STANDARD', Number.NaN)).toBe(false);
    expect(shouldEnable3DShowpiece('STANDARD', Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('parseHeroTvClipsManifest', () => {
  it('parses valid object entries with webm, mov, mp4, and fallbackImage', () => {
    const manifest = {
      tvClips: {
        GAVEL_SLAM: {
          webm: ' /animations/gavel.webm?v=1 ',
          mov: '/animations/gavel.mov#alpha',
          mp4: 'https://cdn.example.com/clips/gavel.mp4',
          fallbackImage: 'https://cdn.example.com/clips/gavel.webp',
        },
        WINNER_TROPHY: {
          fallbackImage: '/animations/trophy.apng',
        },
        COIN_FOUNTAIN: {
          webm: 'https://cdn.example.com/clips/coins.WEBM',
          fallbackImage: '/animations/coins.png',
        },
        BLIND_ENVELOPE: {
          fallbackImage: '/animations/envelope.gif',
        },
      },
    };

    expect(parseHeroTvClipsManifest(manifest)).toEqual({
      GAVEL_SLAM: {
        webm: '/animations/gavel.webm?v=1',
        mov: '/animations/gavel.mov#alpha',
        mp4: 'https://cdn.example.com/clips/gavel.mp4',
        fallbackImage: 'https://cdn.example.com/clips/gavel.webp',
      },
      WINNER_TROPHY: {
        fallbackImage: '/animations/trophy.apng',
      },
      COIN_FOUNTAIN: {
        webm: 'https://cdn.example.com/clips/coins.WEBM',
        fallbackImage: '/animations/coins.png',
      },
      BLIND_ENVELOPE: {
        fallbackImage: '/animations/envelope.gif',
      },
    });
  });

  it('auto-classifies shorthand string URLs by extension', () => {
    const manifest = {
      tvClips: {
        GAVEL_SLAM: ' /animations/gavel.webm ',
        COIN_FOUNTAIN: '/animations/coins.mov',
        WINNER_TROPHY: 'https://cdn.example.com/trophy.mp4?cache=2',
        BLIND_ENVELOPE: '/animations/envelope.webp',
        GOING_ONCE: 'https://cdn.example.com/once.apng',
        GOING_TWICE: '/animations/twice.gif',
      },
    };

    expect(parseHeroTvClipsManifest(manifest)).toEqual({
      GAVEL_SLAM: { webm: '/animations/gavel.webm' },
      COIN_FOUNTAIN: { mov: '/animations/coins.mov' },
      WINNER_TROPHY: { mp4: 'https://cdn.example.com/trophy.mp4?cache=2' },
      BLIND_ENVELOPE: { fallbackImage: '/animations/envelope.webp' },
      GOING_ONCE: { fallbackImage: 'https://cdn.example.com/once.apng' },
      GOING_TWICE: { fallbackImage: '/animations/twice.gif' },
    });
  });

  it('rejects unknown slots, unsafe schemes, traversal, protocol-relative, wrong extensions, and empty objects', () => {
    const manifest = {
      tvClips: {
        UNKNOWN_SLOT: '/animations/unknown.webm',
        GAVEL_SLAM: 'javascript:alert(1)',
        COIN_FOUNTAIN: 'data:video/webm;base64,AAAA',
        WINNER_TROPHY: 'http://cdn.example.com/trophy.webm',
        BLIND_ENVELOPE: '/animations/../secret.webm',
        GOING_ONCE: '//cdn.example.com/once.webm',
        GOING_TWICE: '/animations/twice.json',
      },
    };
    expect(parseHeroTvClipsManifest(manifest)).toEqual({});

    expect(
      parseHeroTvClipsManifest({
        tvClips: {
          GAVEL_SLAM: {},
          COIN_FOUNTAIN: {
            webm: '/animations/coins.mp4',
            mov: 'http://cdn.example.com/coins.mov',
            mp4: '/sfx/coins.mp4',
            fallbackImage: '/animations/coins.svg',
          },
          WINNER_TROPHY: {
            webm: 'https://cdn.example.com/a/../trophy.webm',
            fallbackImage: 'data:image/png;base64,AAAA',
          },
          BLIND_ENVELOPE: '/animations/envelope.jpg',
          GOING_ONCE: 123,
          GOING_TWICE: [],
        },
      })
    ).toEqual({});

    // Valid sibling fields survive while invalid fields on the same entry are dropped
    expect(
      parseHeroTvClipsManifest({
        tvClips: {
          GAVEL_SLAM: {
            webm: '/animations/gavel.webm',
            mov: 'javascript:alert(1)',
            mp4: '/animations/wrong.webm',
          },
        },
      })
    ).toEqual({
      GAVEL_SLAM: { webm: '/animations/gavel.webm' },
    });
  });

  it('returns an empty object for malformed payloads', () => {
    expect(parseHeroTvClipsManifest(null)).toEqual({});
    expect(parseHeroTvClipsManifest(undefined)).toEqual({});
    expect(parseHeroTvClipsManifest('manifest')).toEqual({});
    expect(parseHeroTvClipsManifest(123)).toEqual({});
    expect(parseHeroTvClipsManifest([])).toEqual({});
    expect(parseHeroTvClipsManifest({})).toEqual({});
    expect(parseHeroTvClipsManifest({ tvClips: null })).toEqual({});
    expect(parseHeroTvClipsManifest({ tvClips: [] })).toEqual({});
    expect(parseHeroTvClipsManifest({ tvClips: 'bad' })).toEqual({});
  });
});

describe('bundled public/animations assets', () => {
  it('maps all CORE_HERO_ANIMATION_SLOTS to existing, valid Lottie JSON files and parses tvClips cleanly', () => {
    expect(fs.existsSync(MANIFEST_PATH), `missing manifest at ${MANIFEST_PATH}`).toBe(true);

    const rawManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as Record<
      string,
      unknown
    >;
    const manifest = parseHeroAnimationManifest(rawManifest);
    expect(rawManifest).toHaveProperty('tvClips');
    const tvClips = parseHeroTvClipsManifest(rawManifest);
    expect(tvClips).toEqual({});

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
