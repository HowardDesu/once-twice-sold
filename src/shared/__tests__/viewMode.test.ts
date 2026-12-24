import { describe, expect, it } from 'vitest';
import { buildControllerJoinUrl, parseViewModeParam } from '../viewMode';

describe('viewMode helpers', () => {
  it('parses tv/board/controller/pad/standard query parameters case-insensitively', () => {
    expect(parseViewModeParam('?view=tv')).toBe('TV');
    expect(parseViewModeParam('?view=BOARD')).toBe('TV');
    expect(parseViewModeParam('view=controller')).toBe('CONTROLLER');
    expect(parseViewModeParam('?foo=1&view=Pad')).toBe('CONTROLLER');
    expect(parseViewModeParam('?view=standard')).toBe('STANDARD');
    expect(parseViewModeParam('?view=full')).toBe('STANDARD');
    expect(parseViewModeParam('?view=unknown')).toBeNull();
    expect(parseViewModeParam('')).toBeNull();
  });

  it('builds controller join URLs cleanly without duplicate view params', () => {
    expect(buildControllerJoinUrl('http://192.168.1.10:5173')).toBe(
      'http://192.168.1.10:5173/?view=controller'
    );
    expect(buildControllerJoinUrl('https://once-twice-sold.example.com/?view=tv&room=ABCD')).toBe(
      'https://once-twice-sold.example.com/?view=controller&room=ABCD'
    );
  });
});
