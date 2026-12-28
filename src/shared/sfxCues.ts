import { AnnouncementKind, AuctionResult, AuctionType } from './types';

export type SfxMode = 'ALL' | 'MINE' | 'OFF';

export type SfxScope = 'ROOM' | 'PERSONAL';

export type SfxWave = 'sine' | 'triangle';

export type SfxFoleyKind = 'GAVEL_BANG' | 'CARD_SNAP' | 'COIN_CLINK' | 'BLIND_COUNTDOWN';

export interface SfxFoleyLayer {
  kind: SfxFoleyKind;
  offsetMs: number;
  peakGain: number;
}

export interface SfxTone {
  freq: number;
  offsetMs: number;
  durationMs: number;
  wave: SfxWave;
  peakGain: number;
  attackMs?: number;
}

export type SfxCueId =
  | AnnouncementKind
  | 'AUCTION_OPEN'
  | 'AUCTION_HIDDEN'
  | 'AUCTION_ONCE_AROUND'
  | 'AUCTION_FIXED_PRICE'
  | 'AUCTION_DOUBLE'
  | 'YOUR_TURN'
  | 'YOU_WON'
  | 'OTHER_WON'
  | 'NO_SALE'
  | 'BID_PLACED'
  | 'OUTBID'
  | 'PASS'
  | 'BLIND_LOCKED'
  | 'TICK_URGENT'
  | 'TIMEOUT'
  | 'CARD_PLAYED'
  | 'BLIND_REVEAL'
  | 'GAVEL_CALL'
  | 'FIXED_PRICE_SET'
  | 'ROOM_ENTER'
  | 'PLAYER_JOIN'
  | 'EASTER_EGG_UNLOCK'
  | 'MODE_CONFIRM';

export interface SfxCueSpec {
  id: SfxCueId;
  label: string;
  scope: SfxScope;
  cooldownMs: number;
  tones: readonly SfxTone[];
  foley?: readonly SfxFoleyLayer[];
}

export const MAX_SAFE_GAIN = 0.25;
export const ROOM_MODE_GAIN_SCALE = 0.85;
export const SFX_VOLUME_STORAGE_KEY = 'once-twice-sold-sfx-volume';
export const DEFAULT_SFX_VOLUME = 0.8;
export const BLIND_REVEAL_DELAY_MS = 820;

export const ALL_ANNOUNCEMENT_KINDS: readonly AnnouncementKind[] = [
  'SEASON_START',
  'PLAYER_SEQUENCE',
  'CURRENT_PLAYER',
  'AUCTION_STYLE',
  'BID_WINNER',
  'NEXT_PLAYER',
  'SEASON_END_TRIGGER',
  'SEASON_END',
  'GAME_OVER',
];

export const ALL_AUCTION_TYPES: readonly AuctionType[] = [
  'OPEN',
  'HIDDEN',
  'ONCE_AROUND',
  'FIXED_PRICE',
  'DOUBLE',
];

export const GAMEPLAY_CUE_IDS: readonly SfxCueId[] = [
  'YOUR_TURN',
  'YOU_WON',
  'OTHER_WON',
  'NO_SALE',
  'BID_PLACED',
  'OUTBID',
  'PASS',
  'BLIND_LOCKED',
  'TICK_URGENT',
  'TIMEOUT',
];

export const FOLEY_CUE_IDS: readonly SfxCueId[] = [
  'CARD_PLAYED',
  'BLIND_REVEAL',
  'GAVEL_CALL',
];

export const ROOM_LOBBY_CUE_IDS: readonly SfxCueId[] = [
  'ROOM_ENTER',
  'PLAYER_JOIN',
  'EASTER_EGG_UNLOCK',
];

export const SFX_CUES: Record<SfxCueId, SfxCueSpec> = {
  // --- Announcement beats (room-wide) ---
  SEASON_START: {
    id: 'SEASON_START',
    label: 'Season Start',
    scope: 'ROOM',
    cooldownMs: 1000,
    tones: [
      { freq: 261.6, offsetMs: 0, durationMs: 160, wave: 'triangle', peakGain: 0.13 },
      { freq: 392.0, offsetMs: 120, durationMs: 160, wave: 'triangle', peakGain: 0.13 },
      { freq: 523.3, offsetMs: 240, durationMs: 320, wave: 'triangle', peakGain: 0.14 },
    ],
  },
  PLAYER_SEQUENCE: {
    id: 'PLAYER_SEQUENCE',
    label: 'Player Sequence',
    scope: 'ROOM',
    cooldownMs: 800,
    tones: [
      { freq: 392.0, offsetMs: 0, durationMs: 90, wave: 'sine', peakGain: 0.10 },
      { freq: 440.0, offsetMs: 90, durationMs: 90, wave: 'sine', peakGain: 0.10 },
      { freq: 493.9, offsetMs: 180, durationMs: 90, wave: 'sine', peakGain: 0.10 },
      { freq: 587.3, offsetMs: 270, durationMs: 180, wave: 'sine', peakGain: 0.11 },
    ],
  },
  CURRENT_PLAYER: {
    id: 'CURRENT_PLAYER',
    label: 'Current Player',
    scope: 'ROOM',
    cooldownMs: 350,
    tones: [
      { freq: 392.0, offsetMs: 0, durationMs: 110, wave: 'sine', peakGain: 0.05 },
    ],
  },
  AUCTION_STYLE: {
    id: 'AUCTION_STYLE',
    label: 'Auction Style (Fallback)',
    scope: 'ROOM',
    cooldownMs: 400,
    tones: [
      { freq: 392.0, offsetMs: 0, durationMs: 80, wave: 'triangle', peakGain: 0.12 },
      { freq: 523.3, offsetMs: 80, durationMs: 160, wave: 'triangle', peakGain: 0.13 },
    ],
  },
  BID_WINNER: {
    id: 'BID_WINNER',
    label: 'Sold Gavel',
    scope: 'ROOM',
    cooldownMs: 600,
    tones: [
      { freq: 392.0, offsetMs: 0, durationMs: 80, wave: 'triangle', peakGain: 0.11 },
      { freq: 293.7, offsetMs: 95, durationMs: 140, wave: 'triangle', peakGain: 0.12 },
    ],
    foley: [{ kind: 'GAVEL_BANG', offsetMs: 0, peakGain: 0.20 }],
  },
  NEXT_PLAYER: {
    id: 'NEXT_PLAYER',
    label: 'Next Player',
    scope: 'ROOM',
    cooldownMs: 350,
    tones: [
      { freq: 329.6, offsetMs: 0, durationMs: 70, wave: 'sine', peakGain: 0.05 },
      { freq: 392.0, offsetMs: 80, durationMs: 100, wave: 'sine', peakGain: 0.05 },
    ],
  },
  SEASON_END_TRIGGER: {
    id: 'SEASON_END_TRIGGER',
    label: 'Season End Trigger',
    scope: 'ROOM',
    cooldownMs: 1000,
    tones: [
      { freq: 440.0, offsetMs: 0, durationMs: 100, wave: 'triangle', peakGain: 0.13 },
      { freq: 415.3, offsetMs: 110, durationMs: 100, wave: 'triangle', peakGain: 0.13 },
      { freq: 392.0, offsetMs: 220, durationMs: 220, wave: 'triangle', peakGain: 0.13 },
    ],
  },
  SEASON_END: {
    id: 'SEASON_END',
    label: 'Season End',
    scope: 'ROOM',
    cooldownMs: 1000,
    tones: [
      { freq: 329.6, offsetMs: 0, durationMs: 110, wave: 'triangle', peakGain: 0.13 },
      { freq: 392.0, offsetMs: 100, durationMs: 110, wave: 'triangle', peakGain: 0.13 },
      { freq: 493.9, offsetMs: 200, durationMs: 110, wave: 'triangle', peakGain: 0.14 },
      { freq: 659.3, offsetMs: 300, durationMs: 280, wave: 'triangle', peakGain: 0.15 },
    ],
    foley: [{ kind: 'COIN_CLINK', offsetMs: 120, peakGain: 0.12 }],
  },
  GAME_OVER: {
    id: 'GAME_OVER',
    label: 'Game Over Fanfare',
    scope: 'ROOM',
    cooldownMs: 1500,
    tones: [
      { freq: 523.3, offsetMs: 0, durationMs: 120, wave: 'triangle', peakGain: 0.14 },
      { freq: 659.3, offsetMs: 110, durationMs: 120, wave: 'triangle', peakGain: 0.14 },
      { freq: 784.0, offsetMs: 220, durationMs: 120, wave: 'triangle', peakGain: 0.14 },
      { freq: 1046.5, offsetMs: 340, durationMs: 420, wave: 'triangle', peakGain: 0.14 },
    ],
  },

  // --- Distinct Auction Style motifs (all <= 410ms for FAST mode safety) ---
  AUCTION_OPEN: {
    id: 'AUCTION_OPEN',
    label: 'Open Bid',
    scope: 'ROOM',
    cooldownMs: 400,
    tones: [
      { freq: 523.3, offsetMs: 0, durationMs: 70, wave: 'triangle', peakGain: 0.11 },
      { freq: 659.3, offsetMs: 65, durationMs: 70, wave: 'triangle', peakGain: 0.11 },
      { freq: 784.0, offsetMs: 130, durationMs: 70, wave: 'triangle', peakGain: 0.12 },
      { freq: 1046.5, offsetMs: 195, durationMs: 150, wave: 'triangle', peakGain: 0.11 },
    ],
  },
  AUCTION_HIDDEN: {
    id: 'AUCTION_HIDDEN',
    label: 'Blind Bid',
    scope: 'ROOM',
    cooldownMs: 400,
    tones: [
      { freq: 261.6, offsetMs: 0, durationMs: 140, wave: 'sine', peakGain: 0.11, attackMs: 22 },
      { freq: 311.1, offsetMs: 140, durationMs: 240, wave: 'sine', peakGain: 0.11, attackMs: 22 },
    ],
  },
  AUCTION_ONCE_AROUND: {
    id: 'AUCTION_ONCE_AROUND',
    label: 'Once Around',
    scope: 'ROOM',
    cooldownMs: 400,
    tones: [
      { freq: 329.6, offsetMs: 0, durationMs: 80, wave: 'triangle', peakGain: 0.12 },
      { freq: 392.0, offsetMs: 85, durationMs: 80, wave: 'triangle', peakGain: 0.12 },
      { freq: 493.9, offsetMs: 170, durationMs: 80, wave: 'triangle', peakGain: 0.12 },
      { freq: 392.0, offsetMs: 255, durationMs: 150, wave: 'triangle', peakGain: 0.12 },
    ],
  },
  AUCTION_FIXED_PRICE: {
    id: 'AUCTION_FIXED_PRICE',
    label: 'Fixed Price',
    scope: 'ROOM',
    cooldownMs: 400,
    tones: [
      { freq: 659.3, offsetMs: 0, durationMs: 110, wave: 'sine', peakGain: 0.11 },
      { freq: 987.8, offsetMs: 130, durationMs: 200, wave: 'sine', peakGain: 0.12 },
      { freq: 987.8, offsetMs: 130, durationMs: 180, wave: 'triangle', peakGain: 0.04 },
    ],
  },
  AUCTION_DOUBLE: {
    id: 'AUCTION_DOUBLE',
    label: 'Double Auction',
    scope: 'ROOM',
    cooldownMs: 400,
    tones: [
      { freq: 523.3, offsetMs: 0, durationMs: 90, wave: 'triangle', peakGain: 0.07 },
      { freq: 784.0, offsetMs: 0, durationMs: 90, wave: 'triangle', peakGain: 0.07 },
      { freq: 587.3, offsetMs: 130, durationMs: 180, wave: 'triangle', peakGain: 0.07 },
      { freq: 880.0, offsetMs: 130, durationMs: 180, wave: 'triangle', peakGain: 0.07 },
    ],
  },

  // --- Gameplay & Turn cues ---
  YOUR_TURN: {
    id: 'YOUR_TURN',
    label: 'Your Turn',
    scope: 'PERSONAL',
    cooldownMs: 700,
    tones: [
      { freq: 587.3, offsetMs: 0, durationMs: 100, wave: 'triangle', peakGain: 0.14 },
      { freq: 587.3, offsetMs: 0, durationMs: 100, wave: 'sine', peakGain: 0.03 },
      { freq: 880.0, offsetMs: 110, durationMs: 220, wave: 'triangle', peakGain: 0.14 },
      { freq: 880.0, offsetMs: 110, durationMs: 220, wave: 'sine', peakGain: 0.03 },
    ],
  },
  YOU_WON: {
    id: 'YOU_WON',
    label: 'You Won',
    scope: 'PERSONAL',
    cooldownMs: 700,
    tones: [
      { freq: 523.3, offsetMs: 0, durationMs: 85, wave: 'triangle', peakGain: 0.13 },
      { freq: 659.3, offsetMs: 75, durationMs: 85, wave: 'sine', peakGain: 0.13 },
      { freq: 784.0, offsetMs: 150, durationMs: 85, wave: 'triangle', peakGain: 0.13 },
      { freq: 1046.5, offsetMs: 225, durationMs: 260, wave: 'triangle', peakGain: 0.13 },
      { freq: 1046.5, offsetMs: 225, durationMs: 240, wave: 'sine', peakGain: 0.03 },
    ],
    foley: [{ kind: 'GAVEL_BANG', offsetMs: 0, peakGain: 0.20 }],
  },
  OTHER_WON: {
    id: 'OTHER_WON',
    label: 'Other Collector Won',
    scope: 'ROOM',
    cooldownMs: 600,
    tones: [
      { freq: 329.6, offsetMs: 0, durationMs: 70, wave: 'triangle', peakGain: 0.12 },
      { freq: 440.0, offsetMs: 85, durationMs: 80, wave: 'triangle', peakGain: 0.12 },
      { freq: 587.3, offsetMs: 180, durationMs: 190, wave: 'triangle', peakGain: 0.13 },
      { freq: 587.3, offsetMs: 180, durationMs: 180, wave: 'sine', peakGain: 0.03 },
    ],
    foley: [{ kind: 'GAVEL_BANG', offsetMs: 0, peakGain: 0.20 }],
  },
  NO_SALE: {
    id: 'NO_SALE',
    label: 'No Sale',
    scope: 'ROOM',
    cooldownMs: 600,
    tones: [
      { freq: 349.2, offsetMs: 0, durationMs: 130, wave: 'sine', peakGain: 0.10 },
      { freq: 311.1, offsetMs: 140, durationMs: 220, wave: 'sine', peakGain: 0.10 },
    ],
  },
  BID_PLACED: {
    id: 'BID_PLACED',
    label: 'Bid Placed',
    scope: 'PERSONAL',
    cooldownMs: 220,
    tones: [
      { freq: 659.3, offsetMs: 0, durationMs: 50, wave: 'sine', peakGain: 0.065 },
    ],
  },
  OUTBID: {
    id: 'OUTBID',
    label: 'Outbid',
    scope: 'PERSONAL',
    cooldownMs: 350,
    tones: [
      { freq: 440.0, offsetMs: 0, durationMs: 75, wave: 'sine', peakGain: 0.12 },
      { freq: 349.2, offsetMs: 85, durationMs: 130, wave: 'sine', peakGain: 0.12 },
    ],
  },
  PASS: {
    id: 'PASS',
    label: 'Pass',
    scope: 'PERSONAL',
    cooldownMs: 260,
    tones: [
      { freq: 329.6, offsetMs: 0, durationMs: 55, wave: 'sine', peakGain: 0.055 },
      { freq: 261.6, offsetMs: 65, durationMs: 90, wave: 'sine', peakGain: 0.055 },
    ],
  },
  BLIND_LOCKED: {
    id: 'BLIND_LOCKED',
    label: 'Blind Bid Locked',
    scope: 'PERSONAL',
    cooldownMs: 300,
    tones: [
      { freq: 261.6, offsetMs: 0, durationMs: 75, wave: 'sine', peakGain: 0.09, attackMs: 18 },
      { freq: 392.0, offsetMs: 80, durationMs: 140, wave: 'sine', peakGain: 0.09, attackMs: 18 },
    ],
  },
  TICK_URGENT: {
    id: 'TICK_URGENT',
    label: 'Urgent Countdown Tick',
    scope: 'PERSONAL',
    cooldownMs: 850,
    tones: [
      { freq: 587.3, offsetMs: 0, durationMs: 65, wave: 'sine', peakGain: 0.11 },
    ],
  },
  TIMEOUT: {
    id: 'TIMEOUT',
    label: 'Timeout Auto-Action',
    scope: 'ROOM',
    cooldownMs: 700,
    tones: [
      { freq: 349.2, offsetMs: 0, durationMs: 110, wave: 'triangle', peakGain: 0.12 },
      { freq: 293.7, offsetMs: 120, durationMs: 200, wave: 'triangle', peakGain: 0.12 },
    ],
  },

  // --- Tabletop foley cues (room-wide) ---
  CARD_PLAYED: {
    id: 'CARD_PLAYED',
    label: 'Card Snap',
    scope: 'ROOM',
    cooldownMs: 250,
    tones: [
      { freq: 293.7, offsetMs: 0, durationMs: 45, wave: 'triangle', peakGain: 0.045 },
    ],
    foley: [{ kind: 'CARD_SNAP', offsetMs: 0, peakGain: 0.15 }],
  },
  BLIND_REVEAL: {
    id: 'BLIND_REVEAL',
    label: 'Blind Reveal Countdown',
    scope: 'ROOM',
    cooldownMs: 900,
    tones: [
      { freq: 440.0, offsetMs: 0, durationMs: 45, wave: 'triangle', peakGain: 0.085 },
      { freq: 523.3, offsetMs: 260, durationMs: 45, wave: 'triangle', peakGain: 0.095 },
      { freq: 659.3, offsetMs: 520, durationMs: 65, wave: 'triangle', peakGain: 0.105 },
    ],
    foley: [{ kind: 'BLIND_COUNTDOWN', offsetMs: 0, peakGain: 0.15 }],
  },
  GAVEL_CALL: {
    id: 'GAVEL_CALL',
    label: 'Gavel Warning Tap',
    scope: 'ROOM',
    cooldownMs: 250,
    tones: [
      { freq: 349.2, offsetMs: 0, durationMs: 55, wave: 'triangle', peakGain: 0.065 },
    ],
    foley: [{ kind: 'GAVEL_BANG', offsetMs: 0, peakGain: 0.14 }],
  },
  FIXED_PRICE_SET: {
    id: 'FIXED_PRICE_SET',
    label: 'Fixed Price Locked',
    scope: 'ROOM',
    cooldownMs: 320,
    tones: [
      { freq: 784.0, offsetMs: 0, durationMs: 65, wave: 'triangle', peakGain: 0.08, attackMs: 8 },
      { freq: 1174.7, offsetMs: 70, durationMs: 165, wave: 'sine', peakGain: 0.095, attackMs: 8 },
    ],
  },

  // --- Room, Lobby & Easter Egg cues ---
  ROOM_ENTER: {
    id: 'ROOM_ENTER',
    label: 'Room Enter',
    scope: 'PERSONAL',
    cooldownMs: 450,
    tones: [
      { freq: 349.2, offsetMs: 0, durationMs: 140, wave: 'sine', peakGain: 0.09, attackMs: 16 },
      { freq: 523.3, offsetMs: 110, durationMs: 260, wave: 'sine', peakGain: 0.10, attackMs: 18 },
    ],
  },
  PLAYER_JOIN: {
    id: 'PLAYER_JOIN',
    label: 'Collector Seated',
    scope: 'ROOM',
    cooldownMs: 450,
    tones: [
      { freq: 493.9, offsetMs: 0, durationMs: 70, wave: 'sine', peakGain: 0.065, attackMs: 12 },
      { freq: 659.3, offsetMs: 65, durationMs: 110, wave: 'sine', peakGain: 0.075, attackMs: 12 },
    ],
  },
  EASTER_EGG_UNLOCK: {
    id: 'EASTER_EGG_UNLOCK',
    label: 'Easter Egg Unlocked',
    scope: 'ROOM',
    cooldownMs: 900,
    tones: [
      { freq: 587.3, offsetMs: 0, durationMs: 100, wave: 'triangle', peakGain: 0.10, attackMs: 10 },
      { freq: 740.0, offsetMs: 95, durationMs: 110, wave: 'triangle', peakGain: 0.11, attackMs: 10 },
      { freq: 880.0, offsetMs: 190, durationMs: 280, wave: 'sine', peakGain: 0.12, attackMs: 12 },
    ],
  },

  // --- UI confirmation ping ---
  MODE_CONFIRM: {
    id: 'MODE_CONFIRM',
    label: 'SFX Mode Confirmation',
    scope: 'PERSONAL',
    cooldownMs: 80,
    tones: [
      { freq: 880.0, offsetMs: 0, durationMs: 60, wave: 'sine', peakGain: 0.07 },
    ],
  },
};

export const ANNOUNCEMENT_TO_CUE: Record<AnnouncementKind, SfxCueId> = {
  SEASON_START: 'SEASON_START',
  PLAYER_SEQUENCE: 'PLAYER_SEQUENCE',
  CURRENT_PLAYER: 'CURRENT_PLAYER',
  AUCTION_STYLE: 'AUCTION_STYLE',
  BID_WINNER: 'BID_WINNER',
  NEXT_PLAYER: 'NEXT_PLAYER',
  SEASON_END_TRIGGER: 'SEASON_END_TRIGGER',
  SEASON_END: 'SEASON_END',
  GAME_OVER: 'GAME_OVER',
};

export const AUCTION_TYPE_TO_CUE: Record<AuctionType, SfxCueId> = {
  OPEN: 'AUCTION_OPEN',
  HIDDEN: 'AUCTION_HIDDEN',
  ONCE_AROUND: 'AUCTION_ONCE_AROUND',
  FIXED_PRICE: 'AUCTION_FIXED_PRICE',
  DOUBLE: 'AUCTION_DOUBLE',
};

export function resolveAnnouncementCue(
  kind: AnnouncementKind,
  auctionType?: AuctionType
): SfxCueSpec {
  if (kind === 'AUCTION_STYLE' && auctionType && auctionType in AUCTION_TYPE_TO_CUE) {
    return SFX_CUES[AUCTION_TYPE_TO_CUE[auctionType]];
  }
  return SFX_CUES[ANNOUNCEMENT_TO_CUE[kind]];
}

export function resolveUrgentTickCue(secondsLeft: number): SfxCueSpec {
  if (secondsLeft >= 3) {
    return {
      ...SFX_CUES.TICK_URGENT,
      tones: [{ freq: 523.3, offsetMs: 0, durationMs: 65, wave: 'sine', peakGain: 0.08 }],
    };
  }
  if (secondsLeft === 2) {
    return {
      ...SFX_CUES.TICK_URGENT,
      tones: [{ freq: 587.3, offsetMs: 0, durationMs: 65, wave: 'sine', peakGain: 0.11 }],
    };
  }
  return {
    ...SFX_CUES.TICK_URGENT,
    tones: [{ freq: 698.5, offsetMs: 0, durationMs: 65, wave: 'sine', peakGain: 0.14 }],
  };
}

export function shouldPlayCue(
  cue: SfxCueSpec,
  mode: SfxMode,
  options?: { isPersonal?: boolean }
): boolean {
  if (mode === 'OFF') return false;
  if (mode === 'ALL') return true;
  // mode === 'MINE': explicit isPersonal overrides cue default so other players' actions stay quiet
  if (options?.isPersonal !== undefined) {
    return options.isPersonal;
  }
  return cue.scope === 'PERSONAL';
}

export function clampMasterVolume(vol: number): number {
  if (!Number.isFinite(vol)) return DEFAULT_SFX_VOLUME;
  return Math.max(0, Math.min(1, vol));
}

export function computePitchMultiplier(
  cueId: SfxCueId,
  streak: number,
  jitterUnit = 0
): number {
  const jitter = Math.max(-1, Math.min(1, Number.isFinite(jitterUnit) ? jitterUnit : 0));
  if (cueId === 'BID_PLACED') {
    const step = Math.min(Math.max(0, streak), 6);
    const raw = 1 + step * 0.025 + jitter * 0.015;
    return Math.max(0.95, Math.min(1.18, raw));
  }
  if (cueId === 'CARD_PLAYED' || cueId === 'PASS') {
    const raw = 1 + jitter * 0.04;
    return Math.max(0.94, Math.min(1.06, raw));
  }
  if (cueId === 'GAVEL_CALL') {
    const base = streak >= 1 ? 1.07 : 1.0;
    const spread = streak >= 1 ? 0.015 : 0.02;
    return Math.max(0.95, Math.min(1.12, base + jitter * spread));
  }
  return 1.0;
}

export function computeEffectiveGain(
  cue: SfxCueSpec,
  baseGain: number,
  mode: SfxMode,
  options?: { isPersonal?: boolean; masterVolume?: number }
): number {
  if (mode === 'OFF') return 0;
  const isPersonal =
    options?.isPersonal !== undefined ? options.isPersonal : cue.scope === 'PERSONAL';
  const scale = mode === 'ALL' && !isPersonal ? ROOM_MODE_GAIN_SCALE : 1;
  const master = options?.masterVolume !== undefined ? clampMasterVolume(options.masterVolume) : 1;
  return Math.max(0, Math.min(MAX_SAFE_GAIN, baseGain * scale * master));
}

export function cycleSfxMode(mode: SfxMode): SfxMode {
  switch (mode) {
    case 'ALL':
      return 'MINE';
    case 'MINE':
      return 'OFF';
    case 'OFF':
      return 'ALL';
  }
}

export function getDefaultSfxMode(isHost: boolean, isOffline: boolean): SfxMode {
  return isOffline || isHost ? 'ALL' : 'MINE';
}

export function formatSfxModeLabel(mode: SfxMode): string {
  switch (mode) {
    case 'ALL':
      return 'SFX: ALL';
    case 'MINE':
      return 'SFX: MINE';
    case 'OFF':
      return 'SFX: OFF';
  }
}

export function getSfxModeTitle(mode: SfxMode): string {
  switch (mode) {
    case 'ALL':
      return 'Playing room announcements + your personal turn cues (tap to switch to MINE)';
    case 'MINE':
      return 'Personal turn, bid & win cues only — prevents room echo across phones (tap to mute)';
    case 'OFF':
      return 'All sound effects muted (tap to enable ALL)';
  }
}

export function isTimeoutLogText(text: string): boolean {
  return /timed out|time up|clock expired/i.test(text);
}

export function buildAuctionResultKey(result: AuctionResult): string {
  const cardIds = result.lotCards.map((c) => c.id).join(',');
  return `${result.round}:${result.auctioneerId}:${result.winnerId}:${result.price}:${cardIds}`;
}

export function getAuctionStyleCueIdForPhase(phase: string): SfxCueId | null {
  switch (phase) {
    case 'AUCTION_OPEN':
      return 'AUCTION_OPEN';
    case 'AUCTION_HIDDEN':
      return 'AUCTION_HIDDEN';
    case 'AUCTION_ONCE_AROUND':
      return 'AUCTION_ONCE_AROUND';
    case 'AUCTION_FIXED_PRICE':
      return 'AUCTION_FIXED_PRICE';
    case 'AUCTION_DOUBLE_OFFER':
      return 'AUCTION_DOUBLE';
    default:
      return null;
  }
}

export function shouldFireRoomEnter(
  prevRoomCode: string | null | undefined,
  prevTransport: 'ONLINE' | 'OFFLINE' | undefined,
  nextRoomCode: string | null | undefined,
  nextTransport: 'ONLINE' | 'OFFLINE' | undefined
): boolean {
  if (prevTransport === 'ONLINE' && nextTransport === 'OFFLINE') {
    return true;
  }
  if (nextTransport === 'OFFLINE') {
    return false;
  }
  if (typeof nextRoomCode !== 'string' || nextRoomCode.trim().length === 0) {
    return false;
  }
  if (prevRoomCode === null || prevRoomCode === '') {
    return true;
  }
  if (typeof prevRoomCode === 'string' && prevRoomCode !== nextRoomCode) {
    return true;
  }
  return false;
}
