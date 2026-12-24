import { describe, expect, it } from 'vitest';
import {
  ArtPackFileV1,
  groupArtByArtist,
  MAX_ART_DATA_URL_LENGTH,
  MAX_ART_PACK_ITEMS,
  parseArtPackJson,
  serializeArtPack,
} from '../artPackIO';
import { CustomArtItem } from '../types';

const SAMPLE_IMG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const SAMPLE_IMG_B = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

describe('artPackIO', () => {
  it('round-trips valid art items with serializeArtPack -> parseArtPackJson', () => {
    const items: CustomArtItem[] = [
      {
        id: 'art-1',
        title: 'Sunset Study',
        dataUrl: SAMPLE_IMG_A,
        artistId: 'lite_metal',
      },
      {
        id: 'art-2',
        title: 'A'.repeat(80),
        dataUrl: SAMPLE_IMG_B,
      },
    ];

    const json = serializeArtPack(items, 'Weekend Gallery');
    const serialized = JSON.parse(json) as ArtPackFileV1;
    expect(serialized.version).toBe(1);
    expect(serialized.packName).toBe('Weekend Gallery');
    expect(typeof serialized.exportedAt).toBe('string');
    expect(Number.isNaN(Date.parse(serialized.exportedAt))).toBe(false);

    const parsed = parseArtPackJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.packName).toBe('Weekend Gallery');
    expect(parsed.skipped).toBe(0);
    expect(parsed.items).toEqual([
      {
        id: 'art-1',
        title: 'Sunset Study',
        dataUrl: SAMPLE_IMG_A,
        artistId: 'lite_metal',
      },
      {
        id: 'art-2',
        title: 'A'.repeat(48),
        dataUrl: SAMPLE_IMG_B,
      },
    ]);
  });

  it('uses default packName, title, and generates id when missing', () => {
    const raw = JSON.stringify({
      version: 1,
      items: [
        {
          title: '   ',
          dataUrl: SAMPLE_IMG_A,
        },
      ],
    });

    const parsed = parseArtPackJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.packName).toBe('Custom Gallery Pack');
    expect(parsed.skipped).toBe(0);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].title).toBe('Custom Piece');
    expect(parsed.items[0].id.length).toBeGreaterThan(0);
    expect(parsed.items[0].artistId).toBeUndefined();
  });

  it('groups artwork items by artistId (including undefined)', () => {
    const items: CustomArtItem[] = [
      { id: '1', title: 'Vale 1', dataUrl: SAMPLE_IMG_A, artistId: 'lite_metal' },
      { id: '2', title: 'Any 1', dataUrl: SAMPLE_IMG_B },
      { id: '3', title: 'Vale 2', dataUrl: SAMPLE_IMG_B, artistId: 'lite_metal' },
      { id: '4', title: 'Nyx 1', dataUrl: SAMPLE_IMG_A, artistId: 'krypto' },
    ];

    const grouped = groupArtByArtist(items);
    expect(grouped).toEqual([
      {
        artistId: 'lite_metal',
        images: [
          { id: '1', title: 'Vale 1', dataUrl: SAMPLE_IMG_A },
          { id: '3', title: 'Vale 2', dataUrl: SAMPLE_IMG_B },
        ],
      },
      {
        artistId: undefined,
        images: [{ id: '2', title: 'Any 1', dataUrl: SAMPLE_IMG_B }],
      },
      {
        artistId: 'krypto',
        images: [{ id: '4', title: 'Nyx 1', dataUrl: SAMPLE_IMG_A }],
      },
    ]);
  });

  it('rejects invalid JSON, wrong version, missing items, and empty packs', () => {
    expect(parseArtPackJson('{not valid json').ok).toBe(false);
    expect(parseArtPackJson('[]').ok).toBe(false);
    expect(parseArtPackJson('null').ok).toBe(false);

    const wrongVersion = parseArtPackJson(
      JSON.stringify({ version: 2, items: [{ id: '1', title: 'X', dataUrl: SAMPLE_IMG_A }] })
    );
    expect(wrongVersion.ok).toBe(false);

    const missingItems = parseArtPackJson(JSON.stringify({ version: 1 }));
    expect(missingItems.ok).toBe(false);

    const emptyPack = parseArtPackJson(JSON.stringify({ version: 1, items: [] }));
    expect(emptyPack).toEqual({
      ok: false,
      error: 'No valid artwork images found in pack file.',
    });

    const allInvalidPack = parseArtPackJson(
      JSON.stringify({
        version: 1,
        items: [
          { id: 'bad', title: 'Bad', dataUrl: 'https://example.com/a.png' },
        ],
      })
    );
    expect(allInvalidPack).toEqual({
      ok: false,
      error: 'No valid artwork images found in pack file.',
    });
  });

  it('skips invalid dataUrl, invalid artistId, oversized items, and > 70 overflow', () => {
    const oversizedUrl = `data:image/png;base64,${'A'.repeat(MAX_ART_DATA_URL_LENGTH)}`;
    const validItems = Array.from({ length: MAX_ART_PACK_ITEMS + 5 }, (_, idx) => ({
      id: `ok-${idx}`,
      title: `Piece ${idx}`,
      dataUrl: SAMPLE_IMG_A,
      artistId: idx % 2 === 0 ? 'yoko' : undefined,
    }));

    const raw = JSON.stringify({
      version: 1,
      packName: 'Stress Pack',
      items: [
        null,
        'not-an-object',
        { id: 'bad-url', title: 'HTTP URL', dataUrl: 'https://evil.example/img.png' },
        { id: 'bad-mime', title: 'SVG Text', dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' },
        { id: 'bad-artist', title: 'Unknown', dataUrl: SAMPLE_IMG_A, artistId: 'banksy' },
        { id: 'null-artist', title: 'Null Artist', dataUrl: SAMPLE_IMG_A, artistId: null },
        { id: 'too-big', title: 'Huge', dataUrl: oversizedUrl },
        ...validItems,
      ],
    });

    const parsed = parseArtPackJson(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.items).toHaveLength(MAX_ART_PACK_ITEMS);
    // 7 invalid entries + 5 overflow entries
    expect(parsed.skipped).toBe(12);
    expect(parsed.items[0].id).toBe('ok-0');
    expect(parsed.items[MAX_ART_PACK_ITEMS - 1].id).toBe(`ok-${MAX_ART_PACK_ITEMS - 1}`);
  });
});
