import { describe, expect, it } from 'vitest';
import {
  buildRoomJoinUrl,
  generateRoomCode,
  getSessionStorageKey,
  normalizeRoomCode,
  parseRoomCodeFromSearch,
  ROOM_CODE_ALPHABET,
} from '../roomCode';

describe('roomCode helpers', () => {
  it('normalizes valid 4-character codes and rejects invalid inputs', () => {
    expect(normalizeRoomCode('k7mp')).toBe('K7MP');
    expect(normalizeRoomCode('  a2-b3  ')).toBe('A2B3');
    expect(normalizeRoomCode('ab cd')).toBe('ABCD');
    expect(normalizeRoomCode('')).toBeNull();
    expect(normalizeRoomCode(null)).toBeNull();
    expect(normalizeRoomCode('ABC')).toBeNull();
    expect(normalizeRoomCode('ABCDE')).toBeNull();
    expect(normalizeRoomCode('!!??')).toBeNull();
  });

  it('generates unambiguous 4-character room codes', () => {
    for (let i = 0; i < 40; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(4);
      expect(code).not.toMatch(/[0O1IL]/);
      for (const ch of code) {
        expect(ROOM_CODE_ALPHABET).toContain(ch);
      }
    }
    expect(generateRoomCode(() => 0)).toBe('AAAA');
  });

  it('parses room code from query strings safely', () => {
    expect(parseRoomCodeFromSearch('?room=k7mp')).toBe('K7MP');
    expect(parseRoomCodeFromSearch('view=tv&room=ab23')).toBe('AB23');
    expect(parseRoomCodeFromSearch('?room=bad')).toBeNull();
    expect(parseRoomCodeFromSearch('?view=controller')).toBeNull();
  });

  it('builds shareable room join URLs preserving/setting view mode', () => {
    expect(buildRoomJoinUrl('http://localhost:5173', 'k7mp')).toBe(
      'http://localhost:5173/?room=K7MP'
    );
    expect(buildRoomJoinUrl('https://example.com/?foo=1', 'ab23', 'CONTROLLER')).toBe(
      'https://example.com/?foo=1&room=AB23&view=controller'
    );
    expect(buildRoomJoinUrl('https://example.com/?view=tv', 'ab23', 'STANDARD')).toBe(
      'https://example.com/?room=AB23'
    );
    expect(buildRoomJoinUrl('/relative', 'xy99', 'TV')).toBe('/relative?room=XY99&view=tv');
    expect(buildRoomJoinUrl('https://example.com/?room=OLD', null, 'CONTROLLER')).toBe(
      'https://example.com/?view=controller'
    );
  });

  it('scopes session storage keys per room code', () => {
    expect(getSessionStorageKey('K7MP')).toBe('once-twice-sold-session-K7MP');
    expect(getSessionStorageKey('ART4')).toBe('once-twice-sold-session-ART4');
    expect(getSessionStorageKey(null)).toBe('modern-art-session-token');
  });
});
