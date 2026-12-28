import { describe, expect, it, vi } from 'vitest';
import {
  EasterEggServerConfig,
  fetchEasterEggArtPack,
  parseEasterEggEnv,
} from '../../../server/easterEgg';
import {
  isValidHexColor,
  resolveArtist,
  resolveArtistMap,
  resolveArtists,
  sanitizeArtistOverride,
} from '../artists';
import { ARTIST_IDS, ARTIST_MAP, ARTISTS } from '../constants';

describe('parseEasterEggEnv', () => {
  it('returns null when EASTER_EGG_PIN is unset or blank', () => {
    expect(parseEasterEggEnv({})).toBeNull();
    expect(parseEasterEggEnv({ EASTER_EGG_PIN: '' })).toBeNull();
    expect(parseEasterEggEnv({ EASTER_EGG_PIN: '   \t\n  ' })).toBeNull();
  });

  it('parses valid EASTER_EGG_CONFIG JSON and merges URL/token secrets', () => {
    const config = parseEasterEggEnv({
      EASTER_EGG_PIN: '  my-party-pin  ',
      EASTER_EGG_CONFIG: JSON.stringify({
        label: 'Friday Night Crew',
        badge: '🥂 VIP',
        artists: {
          lite_metal: {
            name: 'Friend One',
            shortName: 'fr1',
            accentColor: '#112233',
            secondaryColor: '#AABBCC',
          },
          yoko: {
            name: 'Friend Two',
            accentColor: '#445566',
          },
          christin_p: { name: 'Friend Three' },
          karl_gitter: { name: 'Friend Four' },
          krypto: { name: 'Friend Five' },
        },
      }),
      EASTER_EGG_ART_PACK_URL: 'https://your-private-bucket.example.com/party-pack.json',
      EASTER_EGG_ART_PACK_TOKEN: 'secret-token-value',
    });

    expect(config).toEqual({
      pin: 'my-party-pin',
      label: 'Friday Night Crew',
      badge: '🥂 VIP',
      artists: {
        lite_metal: {
          name: 'Friend One',
          shortName: 'FR1',
          accentColor: '#112233',
          secondaryColor: '#AABBCC',
        },
        yoko: {
          name: 'Friend Two',
          shortName: 'FRIEND',
          accentColor: '#445566',
        },
        christin_p: { name: 'Friend Three', shortName: 'FRIEND' },
        karl_gitter: { name: 'Friend Four', shortName: 'FRIEND' },
        krypto: { name: 'Friend Five', shortName: 'FRIEND' },
      },
      artPackUrl: 'https://your-private-bucket.example.com/party-pack.json',
      artPackToken: 'secret-token-value',
    });
  });

  it('handles malformed or non-object EASTER_EGG_CONFIG safely with defaults', () => {
    for (const raw of ['{not valid json', '[]', 'null', '"hello"', '123', '{}']) {
      const config = parseEasterEggEnv({
        EASTER_EGG_PIN: 'my-party-pin',
        EASTER_EGG_CONFIG: raw,
      });
      expect(config).toEqual({
        pin: 'my-party-pin',
        label: 'Party Edition',
        badge: '🎉 VIP',
        artists: {},
      });
    }
  });

  it('sanitizes artist overrides, ignores unknown artist IDs and invalid hex colors, and truncates long labels/badges', () => {
    const longLabel = '🎉'.repeat(45);
    const longBadge = '★'.repeat(25);
    const config = parseEasterEggEnv({
      EASTER_EGG_PIN: 'my-party-pin',
      EASTER_EGG_CONFIG: JSON.stringify({
        label: longLabel,
        badge: longBadge,
        artists: {
          lite_metal: {
            name: '   AliceWonderlandOfTheGallery   ',
            accentColor: '#abc',
            secondaryColor: 'not-a-hex',
          },
          yoko: {
            name: 'Bob',
            shortName: '  bobby-extra  ',
            accentColor: '#GGGGGG',
            secondaryColor: '#00ff99',
          },
          christin_p: { name: '   ' },
          unknown_artist: { name: 'Sneaky', accentColor: '#123456' },
          karl_gitter: 'invalid-shape',
        },
      }),
    });

    expect(config).not.toBeNull();
    expect(Array.from(config!.label).length).toBe(40);
    expect(Array.from(config!.badge).length).toBe(16);
    expect(config!.artists).toEqual({
      lite_metal: {
        name: 'AliceWonderlandOfTheGall',
        shortName: 'ALICEW',
      },
      yoko: {
        name: 'Bob',
        shortName: 'BOBBY-',
        secondaryColor: '#00ff99',
      },
    });
    expect('unknown_artist' in config!.artists).toBe(false);
    expect('christin_p' in config!.artists).toBe(false);
    expect('karl_gitter' in config!.artists).toBe(false);
  });

  it('validates EASTER_EGG_ART_PACK_URL strictly (allows https and localhost http, rejects javascript and remote http)', () => {
    const allowed = [
      'https://your-private-bucket.example.com/party-pack.json',
      'http://localhost:8080/pack.json',
      'http://127.0.0.1:3000/pack.json',
    ];
    for (const url of allowed) {
      const cfg = parseEasterEggEnv({
        EASTER_EGG_PIN: 'my-party-pin',
        EASTER_EGG_ART_PACK_URL: url,
      });
      expect(cfg?.artPackUrl).toBe(url);
    }

    const rejected = [
      'javascript:alert(1)',
      'http://example.com/party-pack.json',
      'http://internal.local/party-pack.json',
      'data:application/json,{}',
      'ftp://example.com/pack.json',
      'not a url',
    ];
    for (const url of rejected) {
      const cfg = parseEasterEggEnv({
        EASTER_EGG_PIN: 'my-party-pin',
        EASTER_EGG_ART_PACK_URL: url,
      });
      expect(cfg?.artPackUrl).toBeUndefined();
    }
  });
});

describe('fetchEasterEggArtPack', () => {
  const baseConfig: EasterEggServerConfig = {
    pin: 'super-secret-pin',
    label: 'Party Edition',
    badge: '🎉 VIP',
    artists: {},
    artPackUrl: 'https://your-private-bucket.example.com/party-pack.json',
    artPackToken: 'super-secret-token',
  };

  it('returns clean error without fetching when URL is missing or invalid', async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const missingRes = await fetchEasterEggArtPack(
      { ...baseConfig, artPackUrl: undefined },
      fetchMock
    );
    expect(missingRes).toEqual({ ok: false, error: 'No Easter Egg art pack URL configured.' });

    const invalidRes = await fetchEasterEggArtPack(
      { ...baseConfig, artPackUrl: 'http://example.com/pack.json' },
      fetchMock
    );
    expect(invalidRes).toEqual({ ok: false, error: 'Invalid Easter Egg art pack URL.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts both data:image/ and https:// items and sends Authorization Bearer header when token is set', async () => {
    const payload = JSON.stringify({
      version: 1,
      packName: 'Party Memories',
      items: [
        {
          id: 'img-1',
          title: 'Data Photo',
          artistId: 'lite_metal',
          dataUrl: 'data:image/png;base64,AAAA',
        },
        {
          id: 'img-2',
          title: 'HTTPS Photo',
          artistId: 'yoko',
          dataUrl: 'https://your-private-bucket.example.com/photo-2.jpg',
        },
        {
          id: 'img-bad-http',
          title: 'Unsafe HTTP',
          artistId: 'krypto',
          dataUrl: 'http://example.com/unsafe.jpg',
        },
        {
          id: 'img-bad-js',
          title: 'Unsafe JS',
          artistId: 'christin_p',
          dataUrl: 'javascript:alert(1)',
        },
      ],
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(payload, { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await fetchEasterEggArtPack(baseConfig, fetchMock);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.packName).toBe('Party Memories');
      expect(res.items.map((i) => i.id)).toEqual(['img-1', 'img-2']);
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(baseConfig.artPackUrl);
    expect(init?.method).toBe('GET');
    expect((init?.headers as Record<string, string>)?.Authorization).toBe(
      `Bearer ${baseConfig.artPackToken}`
    );

    // Without token, Authorization header should not be sent
    const fetchNoToken = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(payload, { status: 200 })
    );
    await fetchEasterEggArtPack({ ...baseConfig, artPackToken: undefined }, fetchNoToken);
    const [, initNoToken] = fetchNoToken.mock.calls[0];
    expect((initNoToken?.headers as Record<string, string>)?.Authorization).toBeUndefined();
  });

  it('returns clean errors on non-OK HTTP status or network failure without leaking secrets', async () => {
    const httpErrorFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('forbidden secret dump', { status: 403 }));
    const httpRes = await fetchEasterEggArtPack(baseConfig, httpErrorFetch);
    expect(httpRes).toEqual({ ok: false, error: 'Art pack fetch failed (HTTP 403).' });
    if (!httpRes.ok) {
      expect(httpRes.error).not.toContain(baseConfig.artPackUrl!);
      expect(httpRes.error).not.toContain(baseConfig.artPackToken!);
      expect(httpRes.error).not.toContain(baseConfig.pin);
    }

    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error(`GET ${baseConfig.artPackUrl} failed with ${baseConfig.artPackToken}`));
    const netRes = await fetchEasterEggArtPack(baseConfig, networkErrorFetch);
    expect(netRes).toEqual({ ok: false, error: 'Failed to fetch art pack.' });
    if (!netRes.ok) {
      expect(netRes.error).not.toContain(baseConfig.artPackUrl!);
      expect(netRes.error).not.toContain(baseConfig.artPackToken!);
      expect(netRes.error).not.toContain(baseConfig.pin);
    }
  });

  it('resolves grouped and item-level secret artist names using config.artists and reports skipped count', async () => {
    const cfg: EasterEggServerConfig = {
      ...baseConfig,
      artists: {
        lite_metal: { name: 'Friend One', shortName: 'FR1' },
        yoko: { name: 'Friend Two', shortName: 'FR2' },
      },
    };
    const payload = JSON.stringify({
      version: 1,
      packName: 'Secret Crew Pack',
      artists: {
        'Friend One': [
          { id: 'f1-1', title: 'Pic 1', dataUrl: 'https://your-private-bucket.example.com/1.jpg' },
        ],
        FR2: ['https://your-private-bucket.example.com/2.jpg'],
        UnknownPerson: ['https://your-private-bucket.example.com/skip.jpg'],
      },
      items: [
        {
          id: 'f1-2',
          title: 'Pic 3',
          artist: 'Friend One',
          dataUrl: 'data:image/png;base64,AAAA',
        },
      ],
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(payload, { status: 200 }));

    const res = await fetchEasterEggArtPack(cfg, fetchMock);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.skipped).toBe(1);
      expect(res.items.map((i) => i.artistId)).toEqual(['lite_metal', 'yoko', 'lite_metal']);
    }
  });
});

describe('artist override helpers', () => {
  it('validates hex colors and sanitizes individual overrides', () => {
    expect(isValidHexColor('#0f9A1b')).toBe(true);
    expect(isValidHexColor(' #123456 ')).toBe(true);
    expect(isValidHexColor('#123')).toBe(false);
    expect(isValidHexColor('123456')).toBe(false);
    expect(isValidHexColor('#zzzzzz')).toBe(false);
    expect(isValidHexColor(null)).toBe(false);

    expect(sanitizeArtistOverride(null)).toBeNull();
    expect(sanitizeArtistOverride([])).toBeNull();
    expect(sanitizeArtistOverride({ name: '   ' })).toBeNull();
    expect(
      sanitizeArtistOverride({
        name: 'Friend One',
        accentColor: '#123456',
        secondaryColor: '#bad',
      })
    ).toEqual({
      name: 'Friend One',
      shortName: 'FRIEND',
      accentColor: '#123456',
    });
  });

  it('overlays display fields while keeping boardOrder, baseCount, and auctionBreakdown immutable', () => {
    expect(resolveArtists()).toBe(ARTISTS);
    expect(resolveArtistMap()).toBe(ARTIST_MAP);

    const overrides = {
      lite_metal: {
        name: 'Friend One',
        shortName: 'ONE',
        accentColor: '#111111',
        secondaryColor: '#222222',
      },
      yoko: {
        name: '   ',
        shortName: 'two',
        accentColor: 'invalid-color',
      },
    };

    const resolved = resolveArtist('lite_metal', overrides);
    const base = ARTIST_MAP.lite_metal;
    expect(resolved.name).toBe('Friend One');
    expect(resolved.shortName).toBe('ONE');
    expect(resolved.accentColor).toBe('#111111');
    expect(resolved.secondaryColor).toBe('#222222');
    expect(resolved.id).toBe(base.id);
    expect(resolved.boardOrder).toBe(base.boardOrder);
    expect(resolved.baseCount).toBe(base.baseCount);
    expect(resolved.auctionBreakdown).toEqual(base.auctionBreakdown);

    // Base constant remains unmutated
    expect(ARTIST_MAP.lite_metal.name).toBe('Crimson Vale');

    const fallbackYoko = resolveArtist('yoko', overrides);
    expect(fallbackYoko.name).toBe(ARTIST_MAP.yoko.name);
    expect(fallbackYoko.shortName).toBe('TWO');
    expect(fallbackYoko.accentColor).toBe(ARTIST_MAP.yoko.accentColor);
    expect(fallbackYoko.boardOrder).toBe(ARTIST_MAP.yoko.boardOrder);
    expect(fallbackYoko.baseCount).toBe(ARTIST_MAP.yoko.baseCount);
    expect(fallbackYoko.auctionBreakdown).toEqual(ARTIST_MAP.yoko.auctionBreakdown);

    const list = resolveArtists(overrides);
    expect(list.map((a) => a.id)).toEqual(ARTIST_IDS);
    expect(list.map((a) => a.boardOrder)).toEqual([0, 1, 2, 3, 4]);
    expect(list.map((a) => a.baseCount)).toEqual([12, 13, 14, 15, 16]);

    const map = resolveArtistMap(overrides);
    for (const id of ARTIST_IDS) {
      expect(map[id].boardOrder).toBe(ARTIST_MAP[id].boardOrder);
      expect(map[id].baseCount).toBe(ARTIST_MAP[id].baseCount);
      expect(map[id].auctionBreakdown).toEqual(ARTIST_MAP[id].auctionBreakdown);
    }
    expect(map.lite_metal.name).toBe('Friend One');
    expect(map.krypto.name).toBe(ARTIST_MAP.krypto.name);
  });
});
