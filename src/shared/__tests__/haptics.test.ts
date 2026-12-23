import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HAPTIC_PATTERNS,
  HapticKind,
  isHapticsSupported,
  triggerHaptic,
} from '../../hooks/useHaptics';

const ALL_HAPTIC_KINDS: HapticKind[] = [
  'YOUR_TURN',
  'OUTBID',
  'YOU_WON',
  'TICK_URGENT',
  'TIMEOUT',
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HAPTIC_PATTERNS', () => {
  it('defines distinct, non-empty positive integer patterns under 400ms total', () => {
    const seen = new Set<string>();

    for (const kind of ALL_HAPTIC_KINDS) {
      const pattern = HAPTIC_PATTERNS[kind];
      expect(pattern, `missing pattern for ${kind}`).toBeDefined();
      expect(pattern.length, `empty pattern for ${kind}`).toBeGreaterThan(0);

      let totalMs = 0;
      for (const segment of pattern) {
        expect(Number.isInteger(segment), `${kind} segment must be integer`).toBe(true);
        expect(segment, `${kind} segment must be positive`).toBeGreaterThan(0);
        totalMs += segment;
      }

      expect(totalMs, `${kind} total duration must be < 400ms`).toBeLessThan(400);

      const sig = pattern.join(',');
      expect(seen.has(sig), `duplicate pattern for ${kind}`).toBe(false);
      seen.add(sig);
    }

    expect(HAPTIC_PATTERNS.YOUR_TURN).toEqual([60, 40, 80]);
    expect(HAPTIC_PATTERNS.OUTBID).toEqual([45, 35, 45]);
    expect(HAPTIC_PATTERNS.YOU_WON).toEqual([40, 30, 40, 30, 120]);
    expect(HAPTIC_PATTERNS.TICK_URGENT).toEqual([25]);
    expect(HAPTIC_PATTERNS.TIMEOUT).toEqual([90, 40, 90]);
  });
});

describe('isHapticsSupported', () => {
  it('returns false when navigator is undefined or vibrate is unavailable', () => {
    vi.stubGlobal('navigator', undefined);
    expect(isHapticsSupported()).toBe(false);

    vi.stubGlobal('navigator', {});
    expect(isHapticsSupported()).toBe(false);
  });

  it('returns true when navigator.vibrate is a function', () => {
    vi.stubGlobal('navigator', { vibrate: vi.fn(() => true) });
    expect(isHapticsSupported()).toBe(true);
  });
});

describe('triggerHaptic', () => {
  it('returns false and does not call vibrate when disabled', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });

    expect(triggerHaptic('YOUR_TURN', false)).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('returns false when navigator or vibrate is unsupported', () => {
    vi.stubGlobal('navigator', undefined);
    expect(triggerHaptic('YOUR_TURN')).toBe(false);

    vi.stubGlobal('navigator', {});
    expect(triggerHaptic('OUTBID', true)).toBe(false);
  });

  it('invokes navigator.vibrate with the exact pattern when supported and enabled', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });

    for (const kind of ALL_HAPTIC_KINDS) {
      expect(triggerHaptic(kind)).toBe(true);
      expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS[kind]);
    }
    expect(vibrate).toHaveBeenCalledTimes(ALL_HAPTIC_KINDS.length);
  });

  it('catches errors thrown by navigator.vibrate and returns false', () => {
    const vibrate = vi.fn(() => {
      throw new Error('blocked');
    });
    vi.stubGlobal('navigator', { vibrate });

    expect(triggerHaptic('YOU_WON')).toBe(false);
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.YOU_WON);
  });
});
