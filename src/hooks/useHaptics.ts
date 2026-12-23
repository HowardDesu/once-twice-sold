export type HapticKind = 'YOUR_TURN' | 'OUTBID' | 'YOU_WON' | 'TICK_URGENT' | 'TIMEOUT';

export const HAPTIC_PATTERNS: Record<HapticKind, number[]> = {
  YOUR_TURN: [60, 40, 80],
  OUTBID: [45, 35, 45],
  YOU_WON: [40, 30, 40, 30, 120],
  TICK_URGENT: [25],
  TIMEOUT: [90, 40, 90],
};

export function isHapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function triggerHaptic(kind: HapticKind, enabled = true): boolean {
  if (!enabled || !isHapticsSupported()) {
    return false;
  }

  try {
    navigator.vibrate(HAPTIC_PATTERNS[kind]);
    return true;
  } catch {
    return false;
  }
}
