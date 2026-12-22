import { AnnouncementKind, GameConfig, TimerKind, TimerSpeed } from './types';

export const BASE_BEAT_DURATIONS_MS: Record<AnnouncementKind, number> = {
  SEASON_START: 1500,
  PLAYER_SEQUENCE: 2200,
  CURRENT_PLAYER: 1000,
  AUCTION_STYLE: 1400,
  BID_WINNER: 1600,
  NEXT_PLAYER: 900,
  SEASON_END_TRIGGER: 1800,
  SEASON_END: 2400,
  GAME_OVER: 3200,
};

export const BASE_PHASE_DURATIONS_MS: Record<Exclude<TimerKind, 'BEAT'>, number> = {
  CARD_SELECT: 30_000, // 30s card pick (random card auto-picked on timeout)
  DOUBLE_OFFER: 10_000, // 10s binary pair-or-pass so 4–5p tables stay snappy
  OPEN_BID: 10_000, // 10s lively rolling clock (resets on every bid)
  ONCE_AROUND: 12_000, // 12s per bidder clockwise
  BLIND_BID: 25_000, // 25s total for all players to lock secret bids
  FIXED_SET_PRICE: 15_000, // 15s for auctioneer to set price
  FIXED_OFFER: 12_000, // 12s per buyer clockwise
  SEASON_SUMMARY: 14_000, // 14s calm pause to laugh & read payouts together
};

const READABLE_BEAT_MIN_MS: Partial<Record<AnnouncementKind, number>> = {
  PLAYER_SEQUENCE: 1200,
  SEASON_END: 1400,
  GAME_OVER: 1800,
};

export function getSpeedMultiplier(speed: TimerSpeed): number {
  return speed === 'FAST' ? 0.5 : 1;
}

export function getBeatDurationMs(kind: AnnouncementKind, config: GameConfig): number {
  const base = BASE_BEAT_DURATIONS_MS[kind];
  const minFloor = READABLE_BEAT_MIN_MS[kind] ?? 500;
  return Math.max(minFloor, Math.round(base * getSpeedMultiplier(config.timerSpeed)));
}

export function getPhaseDurationMs(
  kind: Exclude<TimerKind, 'BEAT'>,
  config: GameConfig
): number {
  const base = BASE_PHASE_DURATIONS_MS[kind];
  return Math.max(5000, Math.round(base * getSpeedMultiplier(config.timerSpeed)));
}

export function getTimerLabel(kind: TimerKind): string {
  switch (kind) {
    case 'BEAT':
      return 'ANNOUNCEMENT';
    case 'CARD_SELECT':
      return 'CHOOSE CARD (RANDOM ON 0)';
    case 'DOUBLE_OFFER':
      return 'PAIR OR PASS';
    case 'OPEN_BID':
      return 'OPEN BID CLOCK';
    case 'ONCE_AROUND':
      return 'ONCE AROUND BID';
    case 'BLIND_BID':
      return 'BLIND BID WINDOW';
    case 'FIXED_SET_PRICE':
      return 'SET FIXED PRICE';
    case 'FIXED_OFFER':
      return 'BUY OR PASS';
    case 'SEASON_SUMMARY':
      return 'NEXT SEASON IN';
  }
}

export function formatSeconds(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped >= 10_000) {
    return `${Math.ceil(clamped / 1000)}s`;
  }
  return `${(clamped / 1000).toFixed(1)}s`;
}
