import { AnnouncementKind, GameConfig, TimerKind, TimerSpeed } from './types';

export const BASE_BEAT_DURATIONS_MS: Record<AnnouncementKind, number> = {
  SEASON_START: 3000,
  PLAYER_SEQUENCE: 3500,
  CURRENT_PLAYER: 2500,
  AUCTION_STYLE: 2500,
  BID_WINNER: 3500,
  NEXT_PLAYER: 2500,
  SEASON_END_TRIGGER: 3500,
  SEASON_END: 4000,
  GAME_OVER: 5000,
};

export const BASE_PHASE_DURATIONS_MS: Record<Exclude<TimerKind, 'BEAT'>, number> = {
  CARD_SELECT: 30_000, // 30s card pick (random card auto-picked on timeout)
  DOUBLE_OFFER: 15_000, // 15s per player to pair or pass
  OPEN_BID: 15_000, // 15s rolling timer (resets on every bid)
  ONCE_AROUND: 15_000, // 15s per bidder clockwise
  BLIND_BID: 25_000, // 25s total for all players to lock secret bids
  FIXED_SET_PRICE: 20_000, // 20s for auctioneer to set price
  FIXED_OFFER: 12_000, // 12s per buyer clockwise
  SEASON_SUMMARY: 8_000, // 8s to read season payouts before advancing
};

export function getSpeedMultiplier(speed: TimerSpeed): number {
  return speed === 'FAST' ? 0.4 : 1;
}

export function getBeatDurationMs(kind: AnnouncementKind, config: GameConfig): number {
  const base = BASE_BEAT_DURATIONS_MS[kind];
  return Math.max(800, Math.round(base * getSpeedMultiplier(config.timerSpeed)));
}

export function getPhaseDurationMs(
  kind: Exclude<TimerKind, 'BEAT'>,
  config: GameConfig
): number {
  const base = BASE_PHASE_DURATIONS_MS[kind];
  return Math.max(1500, Math.round(base * getSpeedMultiplier(config.timerSpeed)));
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
