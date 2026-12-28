import { resolveArtist } from './artists';
import {
  ARTIST_IDS,
  ARTISTS,
  AUCTION_LABELS,
  DEAL_SCHEDULE,
  DEFAULT_CONFIG_FOR_MODE,
  PLACE_VALUES,
  createEmptyMarketValues,
  createZeroArtistCounts,
  getPlayerBounds,
} from './constants';
import { generateDeck } from './deck';
import { getBeatDurationMs, getPhaseDurationMs, getTimerLabel } from './timers';
import {
  ActiveTimer,
  ArtistId,
  ArtistOverrides,
  AuctionResult,
  AuctionType,
  Card,
  CustomArtItem,
  GameAction,
  GameAnnouncement,
  GameConfig,
  GamePhase,
  GameState,
  HiddenRebidState,
  LogEntry,
  PlayerRoundPayout,
  PlayerState,
  RoundSummary,
  SanitizedAuctionState,
  SanitizedGameState,
  SanitizedPlayerState,
  TimerKind,
} from './types';

export interface EngineResult {
  ok: true;
  state: GameState;
}

export interface EngineError {
  ok: false;
  error: string;
}

export type TransitionResult = EngineResult | EngineError;

export const OPEN_GAVEL_COOLDOWN_MS = 3000;

/**
 * Sorts players descending by revealed Blind Bid amount.
 * Ties break by winnerId first (if provided), then Seller first, then clockwise left of Seller.
 */
export function sortPlayersByRevealedBid<T extends { id: string; seatIndex: number }>(
  players: readonly T[],
  bids: Record<string, number>,
  auctioneerId: string,
  winnerId?: string | null
): T[] {
  const seated = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const sellerIdx = seated.findIndex((p) => p.id === auctioneerId);
  const priority = new Map<string, number>();
  for (let i = 0; i < seated.length; i++) {
    const order =
      sellerIdx >= 0 ? (i - sellerIdx + seated.length) % seated.length : i;
    priority.set(seated[i].id, order);
  }
  const hasBidKeys = Object.keys(bids).length > 0;
  const participants = hasBidKeys
    ? players.filter((p) => Object.prototype.hasOwnProperty.call(bids, p.id))
    : [...players];
  return participants.sort((a, b) => {
    const diff = (bids[b.id] ?? 0) - (bids[a.id] ?? 0);
    if (diff !== 0) return diff;
    if (winnerId) {
      if (a.id === winnerId && b.id !== winnerId) return -1;
      if (b.id === winnerId && a.id !== winnerId) return 1;
    }
    return (priority.get(a.id) ?? 0) - (priority.get(b.id) ?? 0);
  });
}

function buildFinalRebidBids(rebid: HiddenRebidState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pid of rebid.tiedPlayerIds) {
    out[pid] = rebid.rebidBids?.[pid] ?? rebid.baseBid;
  }
  if (rebid.highestBidderId && Object.prototype.hasOwnProperty.call(out, rebid.highestBidderId)) {
    out[rebid.highestBidderId] = Math.max(out[rebid.highestBidderId], rebid.currentBid);
  }
  return out;
}

function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

const tag = (p: { joinOrder: number; name: string }): string => `[${p.joinOrder}] ${p.name}`;

function appendLog(
  state: GameState,
  text: string,
  kind: LogEntry['kind'] = 'INFO'
): void {
  state.log.push({
    id: `log-${state.nextLogSeq}`,
    timestamp: Date.now(),
    round: state.round,
    text,
    kind,
  });
  state.nextLogSeq += 1;
}

function setAnnouncement(state: GameState, payload: Omit<GameAnnouncement, 'seq'>): void {
  state.announcement = {
    seq: state.nextAnnouncementSeq,
    ...payload,
  };
  state.nextAnnouncementSeq += 1;
}

function clearTimer(state: GameState): void {
  state.activeTimer = null;
}

function startTimer(
  state: GameState,
  kind: Exclude<TimerKind, 'BEAT'>,
  now: number,
  labelOverride?: string
): void {
  if (!state.config.timersEnabled) {
    state.activeTimer = null;
    return;
  }
  const durationMs = getPhaseDurationMs(kind, state.config);
  state.activeTimer = {
    id: state.nextTimerId,
    kind,
    label: labelOverride ?? getTimerLabel(kind),
    durationMs,
    startedAt: now,
    endsAt: now + durationMs,
  };
  state.nextTimerId += 1;
}

function startPhaseTimerForCurrentState(state: GameState, now: number): void {
  if (!state.config.timersEnabled) {
    state.activeTimer = null;
    return;
  }
  switch (state.phase) {
    case 'AWAITING_CARD_PLAY':
      startTimer(state, 'CARD_SELECT', now);
      return;
    case 'AUCTION_DOUBLE_OFFER':
      startTimer(state, 'DOUBLE_OFFER', now);
      return;
    case 'AUCTION_OPEN':
      startTimer(state, 'OPEN_BID', now);
      return;
    case 'AUCTION_ONCE_AROUND':
      startTimer(state, 'ONCE_AROUND', now);
      return;
    case 'AUCTION_HIDDEN':
      if (state.auction?.kind === 'HIDDEN' && state.auction.rebid) {
        startTimer(state, 'OPEN_BID', now, 'TIE REBID CLOCK');
      } else {
        startTimer(state, 'BLIND_BID', now);
      }
      return;
    case 'AUCTION_FIXED_PRICE':
      if (state.auction?.kind === 'FIXED_PRICE' && state.auction.substep === 'OFFER_AROUND') {
        startTimer(state, 'FIXED_OFFER', now);
      } else {
        startTimer(state, 'FIXED_SET_PRICE', now);
      }
      return;
    case 'ROUND_SUMMARY':
      if (state.config.autoAdvanceSeasonSummary) {
        startTimer(state, 'SEASON_SUMMARY', now);
      } else {
        clearTimer(state);
      }
      return;
    case 'LOBBY':
    case 'GAME_OVER':
      clearTimer(state);
      return;
  }
}

function activateNextBeat(state: GameState, now: number): void {
  if (!state.config.timersEnabled) {
    state.beatQueue = [];
    clearTimer(state);
    return;
  }
  const next = state.beatQueue.shift();
  if (!next) {
    startPhaseTimerForCurrentState(state, now);
    return;
  }
  const durationMs = next.durationMs ?? getBeatDurationMs(next.kind, state.config);
  state.announcement = { ...next, durationMs };
  state.activeTimer = {
    id: state.nextTimerId,
    kind: 'BEAT',
    label: next.title,
    durationMs,
    startedAt: now,
    endsAt: now + durationMs,
  };
  state.nextTimerId += 1;
}

function enqueueBeats(
  state: GameState,
  beats: Array<Omit<GameAnnouncement, 'seq'>>,
  now: number,
  options?: { legacyBeatIndex?: number; interruptCurrentBeat?: boolean }
): void {
  if (beats.length === 0) return;

  if (!state.config.timersEnabled) {
    const idx = options?.legacyBeatIndex ?? beats.length - 1;
    const chosen = beats[Math.max(0, Math.min(beats.length - 1, idx))];
    setAnnouncement(state, chosen);
    state.beatQueue = [];
    clearTimer(state);
    return;
  }

  const stamped: GameAnnouncement[] = beats.map((b) => {
    const durationMs = b.durationMs ?? getBeatDurationMs(b.kind, state.config);
    const beat: GameAnnouncement = {
      seq: state.nextAnnouncementSeq,
      ...b,
      durationMs,
    };
    state.nextAnnouncementSeq += 1;
    return beat;
  });

  if (options?.interruptCurrentBeat) {
    state.beatQueue = [...stamped];
    state.activeTimer = null;
  } else {
    state.beatQueue.push(...stamped);
  }

  if (state.activeTimer?.kind !== 'BEAT') {
    activateNextBeat(state, now);
  }
}

export interface ActionOptions {
  now?: number;
  isHost?: boolean;
}

export function canContinueAuctionResult(
  state: {
    phase: GamePhase;
    activeTimer: ActiveTimer | null;
    announcement: GameAnnouncement | null;
    currentTurnPlayerId: string | null;
    players: ReadonlyArray<{ id: string; isTestPlayer?: boolean; autoPilot?: boolean }>;
  },
  playerId: string | null,
  isHost: boolean
): boolean {
  if (state.activeTimer?.kind !== 'BEAT' || state.announcement?.kind !== 'BID_WINNER') {
    return false;
  }
  if (isHost) return true;
  if (!playerId) return false;
  const actor = state.players.find((p) => p.id === playerId);
  if (!actor) return false;
  if (state.phase === 'ROUND_SUMMARY') {
    return !actor.isTestPlayer;
  }
  if (state.phase === 'AWAITING_CARD_PLAY') {
    if (state.currentTurnPlayerId === actor.id) return true;
    const nextPlayer = state.players.find((p) => p.id === state.currentTurnPlayerId);
    if (
      nextPlayer &&
      (nextPlayer.isTestPlayer || nextPlayer.autoPilot) &&
      !actor.isTestPlayer
    ) {
      return true;
    }
  }
  return false;
}

function getPlayer(state: GameState, playerId: string): PlayerState | undefined {
  return state.players.find((p) => p.id === playerId);
}

function getPlayerIndex(state: GameState, playerId: string): number {
  return state.players.findIndex((p) => p.id === playerId);
}

function getClockwisePlayerIdsFrom(state: GameState, startPlayerId: string, includeStart: boolean): string[] {
  const n = state.players.length;
  const startIdx = getPlayerIndex(state, startPlayerId);
  if (startIdx < 0 || n === 0) return [];
  const result: string[] = [];
  if (includeStart) {
    for (let offset = 0; offset < n; offset++) {
      result.push(state.players[(startIdx + offset) % n].id);
    }
  } else {
    for (let offset = 1; offset < n; offset++) {
      result.push(state.players[(startIdx + offset) % n].id);
    }
  }
  return result;
}

function findNextPlayerWithCards(state: GameState, afterPlayerId: string): string | null {
  const order = getClockwisePlayerIdsFrom(state, afterPlayerId, false);
  order.push(afterPlayerId);
  for (const pid of order) {
    const p = getPlayer(state, pid);
    if (p && p.hand.length > 0) return p.id;
  }
  return null;
}

function allHandsEmpty(state: GameState): boolean {
  return state.players.every((p) => p.hand.length === 0);
}

export function getDealCountForRound(playerCount: number, round: number, deckMultiplier: number): number {
  const schedule = DEAL_SCHEDULE[playerCount];
  if (schedule) {
    return schedule[round - 1] ?? 0;
  }
  // Safe fallback for unusual player counts
  if (round === 4) return 0;
  const approx = Math.floor((70 * deckMultiplier) / Math.max(1, playerCount) / 3);
  return Math.max(1, approx);
}

export function createLobbyState(config?: Partial<GameConfig>): GameState {
  const mode = config?.mode ?? 'STANDARD';
  const base = DEFAULT_CONFIG_FOR_MODE[mode];
  return {
    config: {
      ...base,
      ...config,
      mode,
    },
    phase: 'LOBBY',
    round: 1,
    players: [],
    deck: [],
    currentTurnPlayerId: null,
    lastRoundEndedByPlayerId: null,
    roundArtistCounts: createZeroArtistCounts(),
    unauctionedRoundEndCards: [],
    marketValues: createEmptyMarketValues(),
    auction: null,
    lastAuctionResult: null,
    auctionHistory: [],
    roundSummaries: [],
    announcement: null,
    beatQueue: [],
    nextAnnouncementSeq: 1,
    activeTimer: null,
    nextTimerId: 1,
    log: [],
    nextLogSeq: 1,
  };
}

export interface StartGameOptions {
  players: Array<{ id: string; name: string; joinOrder?: number; isTestPlayer?: boolean; connected?: boolean }>;
  config: GameConfig;
  customArt?: CustomArtItem[];
  artistOverrides?: ArtistOverrides;
  rng?: () => number;
  deckOverride?: Card[]; // useful for deterministic tests
  now?: number;
}

export function startNewGame(options: StartGameOptions): TransitionResult {
  const { minPlayers, maxPlayers } = getPlayerBounds(options.config.mode);
  if (options.players.length < minPlayers || options.players.length > maxPlayers) {
    return {
      ok: false,
      error: `${options.config.mode} mode requires ${minPlayers}–${maxPlayers} players (got ${options.players.length}).`,
    };
  }

  const normalizedConfig: GameConfig = {
    ...options.config,
    startingCash: Math.max(
      0,
      Math.min(
        10000,
        Math.floor(Number.isFinite(options.config.startingCash) ? options.config.startingCash : 100)
      )
    ),
    fifthCardLimit: Math.max(
      3,
      Math.min(
        12,
        Math.floor(Number.isFinite(options.config.fifthCardLimit) ? options.config.fifthCardLimit : 5)
      )
    ),
    deckMultiplier: Math.max(
      1,
      Math.min(
        3,
        Math.floor(Number.isFinite(options.config.deckMultiplier) ? options.config.deckMultiplier : 1)
      )
    ),
  };
  if (options.players.length >= 6 && normalizedConfig.deckMultiplier < 2) {
    normalizedConfig.deckMultiplier = 2;
  }

  const deck = options.deckOverride
    ? [...options.deckOverride]
    : generateDeck({
        deckMultiplier: normalizedConfig.deckMultiplier,
        customArt: options.customArt,
        artPackId: normalizedConfig.artPackId,
        rng: options.rng,
      });

  const players: PlayerState[] = options.players.map((p, idx) => ({
    id: p.id,
    name: p.name.trim() || `Player ${idx + 1}`,
    joinOrder: p.joinOrder ?? idx + 1,
    seatIndex: idx,
    cash: normalizedConfig.startingCash,
    hand: [],
    roundPaintings: [],
    totalPaintingsSold: 0,
    isTestPlayer: Boolean(p.isTestPlayer),
    connected: p.connected !== false,
  }));

  const state: GameState = {
    config: normalizedConfig,
    ...(options.artistOverrides ? { artistOverrides: structuredClone(options.artistOverrides) } : {}),
    phase: 'AWAITING_CARD_PLAY',
    round: 1,
    players,
    deck,
    currentTurnPlayerId: players[0].id,
    lastRoundEndedByPlayerId: null,
    roundArtistCounts: createZeroArtistCounts(),
    unauctionedRoundEndCards: [],
    marketValues: createEmptyMarketValues(),
    auction: null,
    lastAuctionResult: null,
    auctionHistory: [],
    roundSummaries: [],
    announcement: null,
    beatQueue: [],
    nextAnnouncementSeq: 1,
    activeTimer: null,
    nextTimerId: 1,
    log: [],
    nextLogSeq: 1,
  };

  const now = options.now ?? Date.now();
  dealRoundCards(state, 1);
  appendLog(
    state,
    `Auction opened (${state.config.mode}, ${players.length} collectors, $${state.config.startingCash} start, limit ${state.config.fifthCardLimit} cards).`,
    'ROUND'
  );
  appendLog(state, `Season 1 begins. ${tag(players[0])} plays first.`, 'INFO');
  const seqText = players.map((p) => tag(p)).join(' → ');
  const pickSec = Math.round(getPhaseDurationMs('CARD_SELECT', state.config) / 1000);
  enqueueBeats(
    state,
    [
      {
        kind: 'SEASON_START',
        season: 1,
        kicker: 'GAME START // AUCTION OPENED',
        title: 'SEASON 1 BEGINS!',
        subtitle: state.config.timersEnabled
          ? `${state.config.mode} · $${state.config.startingCash} start · Limit ${state.config.fifthCardLimit} cards`
          : `${tag(players[0])} chooses the first painting.`,
      },
      {
        kind: 'PLAYER_SEQUENCE',
        season: 1,
        kicker: 'SEASON 1 // TURN ORDER',
        title: 'PLAYER SEQUENCE',
        subtitle: seqText,
      },
      {
        kind: 'CURRENT_PLAYER',
        season: 1,
        kicker: 'SEASON 1 // FIRST PICK',
        title: `${tag(players[0]).toUpperCase()}'S TURN`,
        subtitle: `Choosing the first painting to auction (${pickSec}s)...`,
      },
    ],
    now,
    { legacyBeatIndex: 0 }
  );
  return { ok: true, state };
}

function dealRoundCards(state: GameState, round: number): number {
  const target = getDealCountForRound(state.players.length, round, state.config.deckMultiplier);
  if (target <= 0 || state.deck.length === 0) return 0;

  let dealtEach = 0;
  for (let i = 0; i < target; i++) {
    if (state.deck.length < state.players.length) break;
    for (const player of state.players) {
      const card = state.deck.shift();
      if (card) {
        player.hand.push(card);
      }
    }
    dealtEach += 1;
  }
  return dealtEach;
}

export function getCumulativeArtistValue(
  marketValues: Record<ArtistId, [number, number, number, number]>,
  artistId: ArtistId,
  throughRound: number // 1..4
): number {
  let sum = 0;
  for (let r = 0; r < throughRound; r++) {
    sum += marketValues[artistId][r] ?? 0;
  }
  return sum;
}

export function getCurrentArtistPayout(
  marketValues: Record<ArtistId, [number, number, number, number]>,
  artistId: ArtistId,
  round: number // 1..4
): number {
  const rIdx = round - 1;
  if ((marketValues[artistId][rIdx] ?? 0) === 0) return 0;
  return getCumulativeArtistValue(marketValues, artistId, round);
}

function resolveEndOfRound(
  state: GameState,
  endedByPlayerId: string | null,
  endedReason: RoundSummary['endedReason'],
  now: number,
  options?: {
    triggerSubtitle?: string;
    triggerAccentColor?: string;
    leadingBeats?: Array<Omit<GameAnnouncement, 'seq'>>;
  }
): void {
  const rIdx = state.round - 1;
  state.auction = null;
  state.currentTurnPlayerId = null;
  state.lastRoundEndedByPlayerId = endedByPlayerId;

  // Only artists with at least 1 painting played this round may rank.
  const rankedArtists = ARTISTS.filter((a) => state.roundArtistCounts[a.id] > 0)
    .sort((a, b) => {
      const countDiff = state.roundArtistCounts[b.id] - state.roundArtistCounts[a.id];
      if (countDiff !== 0) return countDiff;
      return a.boardOrder - b.boardOrder;
    })
    .slice(0, 3)
    .map((a) => a.id);

  const roundTileValues = createZeroArtistCounts();
  rankedArtists.forEach((artistId, idx) => {
    const val = PLACE_VALUES[idx];
    roundTileValues[artistId] = val;
    state.marketValues[artistId][rIdx] = val;
  });

  const payoutPerCard = createZeroArtistCounts();
  for (const artistId of ARTIST_IDS) {
    if (roundTileValues[artistId] > 0) {
      payoutPerCard[artistId] = getCumulativeArtistValue(state.marketValues, artistId, state.round);
    } else {
      payoutPerCard[artistId] = 0;
    }
  }

  const playerPayouts: PlayerRoundPayout[] = state.players.map((player) => {
    const paintingsByArtist = createZeroArtistCounts();
    let earned = 0;
    for (const card of player.roundPaintings) {
      paintingsByArtist[card.artist] += 1;
      earned += payoutPerCard[card.artist];
    }
    player.cash += earned;
    player.totalPaintingsSold += player.roundPaintings.length;
    player.roundPaintings = [];

    return {
      playerId: player.id,
      playerName: player.name,
      paintingsByArtist,
      earned,
      endingCash: player.cash,
    };
  });

  const summary: RoundSummary = {
    round: state.round,
    endedByPlayerId,
    endedReason,
    artistCounts: { ...state.roundArtistCounts },
    rankings: rankedArtists,
    roundTileValues,
    payoutPerCard,
    playerPayouts,
  };

  state.roundSummaries.push(summary);
  state.phase = 'ROUND_SUMMARY';

  const rankingText =
    rankedArtists.length > 0
      ? rankedArtists
          .map((id, i) => `${i + 1}. ${resolveArtist(id, state.artistOverrides).name} (+$${roundTileValues[id]} -> $${payoutPerCard[id]}/card)`)
          .join(' | ')
      : 'No paintings sold.';
  appendLog(state, `Season ${state.round} ended! ${rankingText}`, 'ROUND');

  const beats: Array<Omit<GameAnnouncement, 'seq'>> = [...(options?.leadingBeats ?? [])];
  if (state.config.timersEnabled) {
    beats.push({
      kind: 'SEASON_END_TRIGGER',
      season: state.round,
      kicker:
        endedReason === 'LIMIT_REACHED'
          ? `${state.config.fifthCardLimit}TH CARD HIT`
          : 'NO CARDS REMAIN',
      title:
        endedReason === 'LIMIT_REACHED'
          ? `END OF SEASON ${state.round} TRIGGERED!`
          : 'ALL HANDS EMPTY!',
      subtitle:
        options?.triggerSubtitle ??
        (endedReason === 'LIMIT_REACHED'
          ? 'The final painting is not auctioned.'
          : 'Tallying season payouts...'),
      accentColor: options?.triggerAccentColor,
    });
  }
  beats.push({
    kind: 'SEASON_END',
    season: state.round,
    kicker:
      endedReason === 'LIMIT_REACHED'
        ? `${state.config.fifthCardLimit}TH CARD HIT — SEASON OVER`
        : 'ALL HANDS EMPTY — SEASON OVER',
    title: `END OF SEASON ${state.round}!`,
    subtitle: rankingText,
  });

  if (
    !state.config.timersEnabled &&
    options?.leadingBeats?.length &&
    state.config.pauseOnAuctionResult !== false
  ) {
    setAnnouncement(state, options.leadingBeats[0]);
    state.beatQueue = [];
    state.activeTimer = {
      id: state.nextTimerId++,
      kind: 'BEAT',
      label: options.leadingBeats[0].title,
      durationMs: 0,
      startedAt: now,
      endsAt: now,
      manualOnly: true,
    };
    return;
  }

  enqueueBeats(state, beats, now, {
    legacyBeatIndex: beats.length - 1,
    interruptCurrentBeat: true,
  });
}

function startAuctionForType(
  state: GameState,
  auctionType: Exclude<AuctionType, 'DOUBLE'>,
  lotCards: Card[],
  auctioneerId: string,
  now: number
): void {
  const auctioneer = getPlayer(state, auctioneerId)!;
  const artist = resolveArtist(lotCards[0].artist, state.artistOverrides);
  const lotLabel = lotCards.length === 2
    ? `DOUBLE ${artist.name}`
    : artist.name;

  enqueueBeats(
    state,
    [
      {
        kind: 'AUCTION_STYLE',
        season: state.round,
        kicker: `SEASON ${state.round} // ${tag(auctioneer)} · ${artist.name}`,
        title:
          lotCards.length > 1
            ? `DOUBLE · ${AUCTION_LABELS[auctionType].loudTitle}!`
            : `${AUCTION_LABELS[auctionType].loudTitle}!`,
        subtitle: AUCTION_LABELS[auctionType].hint,
        auctionType,
        artistId: lotCards[0].artist,
        accentColor: artist.accentColor,
      },
    ],
    now,
    { interruptCurrentBeat: true }
  );

  if (auctionType === 'OPEN') {
    state.phase = 'AUCTION_OPEN';
    state.auction = {
      kind: 'OPEN',
      auctioneerId,
      lotCards,
      currentBid: 0,
      highestBidderId: null,
      passedPlayerIds: [],
      gavelStage: 0,
      gavelLockedUntil: now + OPEN_GAVEL_COOLDOWN_MS,
    };
    appendLog(state, `Open Auction opened by ${tag(auctioneer)}: ${lotLabel}.`, 'PLAY');
  } else if (auctionType === 'ONCE_AROUND') {
    const queue = getClockwisePlayerIdsFrom(state, auctioneerId, false);
    queue.push(auctioneerId);
    state.phase = 'AUCTION_ONCE_AROUND';
    state.auction = {
      kind: 'ONCE_AROUND',
      auctioneerId,
      lotCards,
      turnQueue: queue,
      queueIndex: 0,
      currentBid: 0,
      highestBidderId: null,
      actions: {},
    };
    appendLog(state, `Once Around opened by ${tag(auctioneer)}: ${lotLabel}.`, 'PLAY');
  } else if (auctionType === 'HIDDEN') {
    state.phase = 'AUCTION_HIDDEN';
    state.auction = {
      kind: 'HIDDEN',
      auctioneerId,
      lotCards,
      submittedBids: {},
    };
    appendLog(state, `Sealed Bid opened by ${tag(auctioneer)}: ${lotLabel}. Submit secret bids.`, 'PLAY');
  } else if (auctionType === 'FIXED_PRICE') {
    const queue = getClockwisePlayerIdsFrom(state, auctioneerId, false);
    state.phase = 'AUCTION_FIXED_PRICE';
    state.auction = {
      kind: 'FIXED_PRICE',
      auctioneerId,
      lotCards,
      substep: 'SET_PRICE',
      price: null,
      turnQueue: queue,
      queueIndex: 0,
      passedPlayerIds: [],
    };
    appendLog(state, `Fixed Price opened by ${tag(auctioneer)}: ${lotLabel}. Waiting for price.`, 'PLAY');
  }
}

function settleAuction(
  state: GameState,
  winnerId: string,
  price: number,
  auctioneerId: string,
  lotCards: Card[],
  auctionType: AuctionType,
  now: number,
  hiddenBidsRevealed?: Record<string, number>,
  note?: string,
  wasTieRebid?: boolean
): void {
  const winner = getPlayer(state, winnerId)!;
  const auctioneer = getPlayer(state, auctioneerId)!;
  const paidToBank = winnerId === auctioneerId;
  const artist = resolveArtist(lotCards[0].artist, state.artistOverrides);

  winner.roundPaintings.push(...lotCards);
  if (price > 0) {
    winner.cash -= price;
    if (!paidToBank) {
      auctioneer.cash += price;
    }
  }

  const result: AuctionResult = {
    round: state.round,
    auctionType,
    auctioneerId,
    winnerId,
    price,
    paidToBank,
    lotCards,
    hiddenBidsRevealed,
    ...(wasTieRebid ? { wasTieRebid: true } : {}),
    note,
  };
  state.lastAuctionResult = result;
  (state.auctionHistory ??= []).push(result);
  state.auction = null;

  const artistName = artist.name;
  const lotDesc = lotCards.length > 1 ? `${lotCards.length}× ${artistName}` : artistName;
  const isNoSale = price === 0 && winnerId === auctioneerId;
  if (price === 0) {
    if (isNoSale) {
      appendLog(state, `${tag(winner)} takes ${lotDesc} for free ($0).${note ? ` (${note})` : ''}`, 'WIN');
    } else {
      appendLog(state, `${tag(winner)} wins ${lotDesc} for $0 (from ${tag(auctioneer)}).${note ? ` (${note})` : ''}`, 'WIN');
    }
  } else if (paidToBank) {
    appendLog(state, `${tag(winner)} buys own ${lotDesc} for $${price} (paid to Bank).${note ? ` (${note})` : ''}`, 'WIN');
  } else {
    appendLog(state, `${tag(winner)} wins ${lotDesc} for $${price} (paid to ${tag(auctioneer)}).${note ? ` (${note})` : ''}`, 'WIN');
  }

  const bidsSuffix = hiddenBidsRevealed
    ? ` [${sortPlayersByRevealedBid(state.players, hiddenBidsRevealed, auctioneerId, winnerId).map((p) => `${tag(p)}: $${hiddenBidsRevealed[p.id]}`).join(', ')}]`
    : '';
  const winnerBeat: Omit<GameAnnouncement, 'seq'> = {
    kind: 'BID_WINNER',
    season: state.round,
    kicker: `SEASON ${state.round} // ${AUCTION_LABELS[auctionType].loudTitle} RESULT`,
    title: isNoSale
      ? `NO SALE — ${tag(winner).toUpperCase()} ($0)`
      : `SOLD! ${tag(winner).toUpperCase()} — $${price}`,
    subtitle: isNoSale
      ? `${tag(winner)} takes ${lotDesc} for free${note ? ` · ${note}` : ''}`
      : price === 0
        ? `${tag(winner)} wins ${lotDesc} for $0 (from ${tag(auctioneer)})${note ? ` · ${note}` : ''}`
        : paidToBank
          ? `${tag(winner)} buys own ${lotDesc} (paid to Bank)${bidsSuffix}`
          : `${tag(winner)} wins ${lotDesc} (paid to ${tag(auctioneer)})${bidsSuffix}`,
    artistId: lotCards[0].artist,
    accentColor: artist.accentColor,
    isNoSale,
  };

  const holdOnSale =
    state.config.timersEnabled || state.config.pauseOnAuctionResult !== false;

  if (allHandsEmpty(state)) {
    resolveEndOfRound(state, auctioneerId, 'ALL_HANDS_EMPTY', now, {
      leadingBeats: holdOnSale ? [winnerBeat] : [],
    });
    return;
  }

  const nextPlayerId = findNextPlayerWithCards(state, auctioneerId);
  if (!nextPlayerId) {
    resolveEndOfRound(state, auctioneerId, 'ALL_HANDS_EMPTY', now, {
      leadingBeats: holdOnSale ? [winnerBeat] : [],
    });
    return;
  }

  state.phase = 'AWAITING_CARD_PLAY';
  state.currentTurnPlayerId = nextPlayerId;
  const nextPlayer = getPlayer(state, nextPlayerId)!;

  if (state.config.timersEnabled) {
    enqueueBeats(
      state,
      [
        winnerBeat,
        {
          kind: 'NEXT_PLAYER',
          season: state.round,
          kicker: `SEASON ${state.round} // NEXT UP`,
          title: `NEXT: ${tag(nextPlayer).toUpperCase()}`,
          subtitle: `${tag(nextPlayer)} chooses the next painting to auction.`,
        },
      ],
      now,
      { interruptCurrentBeat: true }
    );
  } else if (state.config.pauseOnAuctionResult !== false) {
    setAnnouncement(state, winnerBeat);
    state.beatQueue = [];
    state.activeTimer = {
      id: state.nextTimerId++,
      kind: 'BEAT',
      label: winnerBeat.title,
      durationMs: 0,
      startedAt: now,
      endsAt: now,
      manualOnly: true,
    };
  } else {
    clearTimer(state);
  }
}

function advanceDoubleOffer(state: GameState, now: number): void {
  const auction = state.auction;
  if (!auction || auction.kind !== 'DOUBLE_OFFER') return;

  const clockwise = getClockwisePlayerIdsFrom(state, auction.initiatorId, true);
  const nextId = clockwise.find((pid) => {
    if (auction.askedPlayerIds.includes(pid)) return false;
    const p = getPlayer(state, pid);
    return Boolean(p && p.hand.length > 0);
  });

  if (!nextId) {
    // Nobody offered a second card: initiator wins C1 for free ($0)
    const initiator = getPlayer(state, auction.initiatorId)!;
    settleAuction(
      state,
      initiator.id,
      0,
      initiator.id,
      [auction.firstCard],
      'DOUBLE',
      now,
      undefined,
      'Unpaired Double Auction'
    );
    return;
  }

  auction.offerTurnPlayerId = nextId;
  if (state.activeTimer?.kind !== 'BEAT') {
    startTimer(state, 'DOUBLE_OFFER', now);
  }
}

function validateWholeDollar(amount: number, maxCash: number, minAmount: number): string | null {
  if (!Number.isInteger(amount) || Number.isNaN(amount)) {
    return 'Bid must be a whole number.';
  }
  if (amount < minAmount) {
    return `Amount must be at least $${minAmount}.`;
  }
  if (amount > maxCash) {
    return `Insufficient cash (max $${maxCash}).`;
  }
  return null;
}

export function applyGameAction(
  current: GameState,
  action: GameAction,
  options: ActionOptions = {}
): TransitionResult {
  const now = options.now ?? Date.now();
  const state = cloneState(current);
  const player = getPlayer(state, action.playerId);
  if (!player) {
    return { ok: false, error: 'Unknown player.' };
  }

  if (
    state.activeTimer?.kind === 'BEAT' &&
    action.type !== 'ADVANCE_ROUND' &&
    action.type !== 'CONTINUE_AFTER_AUCTION'
  ) {
    return { ok: false, error: 'Waiting for announcement timer to finish.' };
  }
  if (state.activeTimer?.paused && action.type !== 'ADVANCE_ROUND') {
    return { ok: false, error: 'Game is paused by Host.' };
  }

  switch (action.type) {
    case 'PLAY_CARD': {
      if (state.phase !== 'AWAITING_CARD_PLAY') {
        return { ok: false, error: 'Not waiting for a card play right now.' };
      }
      if (state.currentTurnPlayerId !== player.id) {
        return { ok: false, error: 'It is not your turn to play a card.' };
      }
      const cardIdx = player.hand.findIndex((c) => c.id === action.cardId);
      if (cardIdx < 0) {
        return { ok: false, error: 'Card not found in your hand.' };
      }

      const [card] = player.hand.splice(cardIdx, 1);
      state.roundArtistCounts[card.artist] += 1;
      const artist = resolveArtist(card.artist, state.artistOverrides);
      appendLog(
        state,
        `${tag(player)} plays ${artist.name} [${AUCTION_LABELS[card.auctionType].short}] (${state.roundArtistCounts[card.artist]}/${state.config.fifthCardLimit}).`,
        'PLAY'
      );

      if (state.roundArtistCounts[card.artist] >= state.config.fifthCardLimit) {
        state.unauctionedRoundEndCards.push(card);
        appendLog(
          state,
          `${artist.name} reached ${state.config.fifthCardLimit} cards! Final card is not auctioned.`,
          'ROUND'
        );
        resolveEndOfRound(state, player.id, 'LIMIT_REACHED', now, {
          triggerSubtitle: `${tag(player)} played ${artist.name} (${state.roundArtistCounts[card.artist]}/${state.config.fifthCardLimit}) — final card NOT auctioned.`,
          triggerAccentColor: artist.accentColor,
        });
        return { ok: true, state };
      }

      if (card.auctionType === 'DOUBLE') {
        state.phase = 'AUCTION_DOUBLE_OFFER';
        state.auction = {
          kind: 'DOUBLE_OFFER',
          initiatorId: player.id,
          offerTurnPlayerId: player.id,
          firstCard: card,
          askedPlayerIds: [],
        };
        enqueueBeats(
          state,
          [
            {
              kind: 'AUCTION_STYLE',
              season: state.round,
              kicker: `SEASON ${state.round} // ${tag(player)} PLAYED ${artist.name}`,
              title: 'DOUBLE AUCTION!',
              subtitle: AUCTION_LABELS.DOUBLE.hint,
              auctionType: 'DOUBLE',
              artistId: card.artist,
              accentColor: artist.accentColor,
            },
          ],
          now,
          { interruptCurrentBeat: true }
        );
        if (player.hand.length === 0) {
          state.auction.askedPlayerIds.push(player.id);
          advanceDoubleOffer(state, now);
        }
        return { ok: true, state };
      }

      startAuctionForType(state, card.auctionType, [card], player.id, now);
      return { ok: true, state };
    }

    case 'OFFER_DOUBLE_SECOND': {
      if (state.phase !== 'AUCTION_DOUBLE_OFFER' || state.auction?.kind !== 'DOUBLE_OFFER') {
        return { ok: false, error: 'No Double Auction offer in progress.' };
      }
      if (state.auction.offerTurnPlayerId !== player.id) {
        return { ok: false, error: 'Not your turn to pair the Double Auction.' };
      }
      const cardIdx = player.hand.findIndex((c) => c.id === action.cardId);
      if (cardIdx < 0) {
        return { ok: false, error: 'Card not found in your hand.' };
      }
      const secondCard = player.hand[cardIdx];
      if (secondCard.artist !== state.auction.firstCard.artist) {
        return { ok: false, error: `Second card must be ${resolveArtist(state.auction.firstCard.artist, state.artistOverrides).name}.` };
      }
      if (secondCard.auctionType === 'DOUBLE') {
        return { ok: false, error: 'Cannot pair a Double card with another Double card.' };
      }

      player.hand.splice(cardIdx, 1);
      const firstCard = state.auction.firstCard;
      state.roundArtistCounts[secondCard.artist] += 1;

      const artist = resolveArtist(secondCard.artist, state.artistOverrides);
      appendLog(
        state,
        `${tag(player)} pairs a 2nd ${artist.name} [${AUCTION_LABELS[secondCard.auctionType].short}] (${state.roundArtistCounts[secondCard.artist]}/${state.config.fifthCardLimit}) and takes over as Auctioneer!`,
        'PLAY'
      );

      if (state.roundArtistCounts[secondCard.artist] >= state.config.fifthCardLimit) {
        state.unauctionedRoundEndCards.push(firstCard, secondCard);
        appendLog(
          state,
          `${artist.name} reached ${state.config.fifthCardLimit} cards! Neither Double Auction card is sold.`,
          'ROUND'
        );
        resolveEndOfRound(state, player.id, 'LIMIT_REACHED', now, {
          triggerSubtitle: `${tag(player)} paired 2nd ${artist.name} (${state.roundArtistCounts[secondCard.artist]}/${state.config.fifthCardLimit}) — neither card is sold.`,
          triggerAccentColor: artist.accentColor,
        });
        return { ok: true, state };
      }

      startAuctionForType(state, secondCard.auctionType, [firstCard, secondCard], player.id, now);
      return { ok: true, state };
    }

    case 'DECLINE_DOUBLE_SECOND': {
      if (state.phase !== 'AUCTION_DOUBLE_OFFER' || state.auction?.kind !== 'DOUBLE_OFFER') {
        return { ok: false, error: 'No Double Auction offer in progress.' };
      }
      if (state.auction.offerTurnPlayerId !== player.id) {
        return { ok: false, error: 'Not your turn to respond to Double Auction.' };
      }
      if (!state.auction.askedPlayerIds.includes(player.id)) {
        state.auction.askedPlayerIds.push(player.id);
      }
      appendLog(state, `${tag(player)} passes on pairing the Double Auction.`, 'INFO');
      advanceDoubleOffer(state, now);
      return { ok: true, state };
    }

    case 'RESELECT_DOUBLE_CARD': {
      if (state.phase !== 'AUCTION_DOUBLE_OFFER' || state.auction?.kind !== 'DOUBLE_OFFER') {
        return { ok: false, error: 'No Double Auction offer in progress.' };
      }
      if (state.auction.initiatorId !== player.id) {
        return { ok: false, error: 'Only the player who played the Double card can reselect.' };
      }
      if (state.auction.offerTurnPlayerId !== player.id || state.auction.askedPlayerIds.length > 0) {
        return { ok: false, error: 'Cannot reselect after passing to another player.' };
      }
      const firstCard = state.auction.firstCard;
      player.hand.push(firstCard);
      state.roundArtistCounts[firstCard.artist] = Math.max(
        0,
        state.roundArtistCounts[firstCard.artist] - 1
      );
      state.auction = null;
      state.beatQueue = [];
      state.phase = 'AWAITING_CARD_PLAY';
      state.currentTurnPlayerId = player.id;
      startTimer(state, 'CARD_SELECT', now);
      appendLog(
        state,
        `${tag(player)} took back ${resolveArtist(firstCard.artist, state.artistOverrides).name} [2×] to reselect.`,
        'INFO'
      );
      return { ok: true, state };
    }

    case 'OPEN_BID': {
      if (state.phase !== 'AUCTION_OPEN' || state.auction?.kind !== 'OPEN') {
        return { ok: false, error: 'No Open Auction active.' };
      }
      if (state.auction.highestBidderId === player.id) {
        return { ok: false, error: 'You already hold the highest bid.' };
      }
      const err = validateWholeDollar(action.amount, player.cash, state.auction.currentBid + 1);
      if (err) return { ok: false, error: err };

      state.auction.currentBid = action.amount;
      state.auction.highestBidderId = player.id;
      state.auction.passedPlayerIds = [];
      state.auction.gavelStage = 0;
      state.auction.gavelLockedUntil = now + OPEN_GAVEL_COOLDOWN_MS;
      startTimer(state, 'OPEN_BID', now);
      appendLog(state, `${tag(player)} bids $${action.amount}.`, 'BID');
      return { ok: true, state };
    }

    case 'OPEN_CALL_GAVEL': {
      if (state.phase !== 'AUCTION_OPEN' || state.auction?.kind !== 'OPEN') {
        return { ok: false, error: 'No Open Auction active.' };
      }
      if (player.id !== state.auction.auctioneerId) {
        return { ok: false, error: 'Only the Auctioneer can call the gavel.' };
      }
      if (
        state.auction.gavelLockedUntil !== undefined &&
        now < state.auction.gavelLockedUntil
      ) {
        const waitSec = Math.max(1, Math.ceil((state.auction.gavelLockedUntil - now) / 1000));
        return {
          ok: false,
          error: `Wait ${waitSec}s before calling the gavel again.`,
        };
      }
      const stage = state.auction.gavelStage ?? 0;
      if (stage === 0) {
        state.auction.gavelStage = 1;
        state.auction.gavelLockedUntil = now + OPEN_GAVEL_COOLDOWN_MS;
        startTimer(state, 'OPEN_BID', now);
        appendLog(
          state,
          `${tag(player)} calls: GOING ONCE${state.auction.currentBid > 0 ? ` at $${state.auction.currentBid}` : ' (no bids)'}!`,
          'INFO'
        );
        return { ok: true, state };
      }
      if (stage === 1) {
        state.auction.gavelStage = 2;
        state.auction.gavelLockedUntil = now + OPEN_GAVEL_COOLDOWN_MS;
        startTimer(state, 'OPEN_BID', now);
        appendLog(
          state,
          `${tag(player)} calls: GOING TWICE${state.auction.currentBid > 0 ? ` at $${state.auction.currentBid}` : ' (no bids)'}!`,
          'INFO'
        );
        return { ok: true, state };
      }
      if (state.auction.highestBidderId) {
        settleAuction(
          state,
          state.auction.highestBidderId,
          state.auction.currentBid,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'OPEN',
          now,
          undefined,
          'Gavel called'
        );
      } else {
        settleAuction(
          state,
          state.auction.auctioneerId,
          0,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'OPEN',
          now,
          undefined,
          'Gavel called — no bids'
        );
      }
      return { ok: true, state };
    }

    case 'OPEN_PASS': {
      if (state.phase !== 'AUCTION_OPEN' || state.auction?.kind !== 'OPEN') {
        return { ok: false, error: 'No Open Auction active.' };
      }
      if (state.auction.highestBidderId === player.id) {
        return { ok: false, error: 'You hold the highest bid and cannot pass.' };
      }
      if (!state.auction.passedPlayerIds.includes(player.id)) {
        state.auction.passedPlayerIds.push(player.id);
        appendLog(state, `${tag(player)} passes.`, 'INFO');
      }

      const n = state.players.length;
      if (state.auction.highestBidderId === null && state.auction.passedPlayerIds.length >= n) {
        settleAuction(
          state,
          state.auction.auctioneerId,
          0,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'OPEN',
          now,
          undefined,
          'All passed'
        );
      } else if (state.auction.highestBidderId !== null && state.auction.passedPlayerIds.length >= n - 1) {
        settleAuction(
          state,
          state.auction.highestBidderId,
          state.auction.currentBid,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'OPEN',
          now
        );
      }
      return { ok: true, state };
    }

    case 'ONCE_BID': {
      if (state.phase !== 'AUCTION_ONCE_AROUND' || state.auction?.kind !== 'ONCE_AROUND') {
        return { ok: false, error: 'No Once Around auction active.' };
      }
      const turnPid = state.auction.turnQueue[state.auction.queueIndex];
      if (turnPid !== player.id) {
        return { ok: false, error: 'Not your turn to bid.' };
      }
      const err = validateWholeDollar(action.amount, player.cash, state.auction.currentBid + 1);
      if (err) return { ok: false, error: err };

      state.auction.currentBid = action.amount;
      state.auction.highestBidderId = player.id;
      state.auction.actions[player.id] = { type: 'BID', amount: action.amount };
      state.auction.queueIndex += 1;
      appendLog(state, `${tag(player)} bids $${action.amount}.`, 'BID');

      if (state.auction.queueIndex >= state.auction.turnQueue.length) {
        settleAuction(
          state,
          state.auction.highestBidderId,
          state.auction.currentBid,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'ONCE_AROUND',
          now
        );
      } else {
        startTimer(state, 'ONCE_AROUND', now);
      }
      return { ok: true, state };
    }

    case 'ONCE_PASS': {
      if (state.phase !== 'AUCTION_ONCE_AROUND' || state.auction?.kind !== 'ONCE_AROUND') {
        return { ok: false, error: 'No Once Around auction active.' };
      }
      const turnPid = state.auction.turnQueue[state.auction.queueIndex];
      if (turnPid !== player.id) {
        return { ok: false, error: 'Not your turn to pass.' };
      }
      state.auction.actions[player.id] = { type: 'PASS' };
      state.auction.queueIndex += 1;
      appendLog(state, `${tag(player)} passes.`, 'INFO');

      if (state.auction.queueIndex >= state.auction.turnQueue.length) {
        const winnerId = state.auction.highestBidderId ?? state.auction.auctioneerId;
        const price = state.auction.highestBidderId ? state.auction.currentBid : 0;
        settleAuction(
          state,
          winnerId,
          price,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'ONCE_AROUND',
          now,
          undefined,
          state.auction.highestBidderId ? undefined : 'All passed'
        );
      } else {
        startTimer(state, 'ONCE_AROUND', now);
      }
      return { ok: true, state };
    }

    case 'HIDDEN_SUBMIT_BID': {
      if (state.phase !== 'AUCTION_HIDDEN' || state.auction?.kind !== 'HIDDEN') {
        return { ok: false, error: 'No Sealed Bid auction active.' };
      }
      if (state.auction.rebid) {
        return { ok: false, error: 'Blind Bid tie rebid is in progress.' };
      }
      if (player.id in state.auction.submittedBids) {
        return { ok: false, error: 'You already locked in your secret bid.' };
      }
      const err = validateWholeDollar(action.amount, player.cash, 0);
      if (err) return { ok: false, error: err };

      state.auction.submittedBids[player.id] = action.amount;
      appendLog(state, `${tag(player)} locked a secret bid.`, 'BID');

      if (Object.keys(state.auction.submittedBids).length === state.players.length) {
        resolveHiddenBids(state, now);
      }
      return { ok: true, state };
    }

    case 'HIDDEN_REBID': {
      if (state.phase !== 'AUCTION_HIDDEN' || state.auction?.kind !== 'HIDDEN' || !state.auction.rebid) {
        return { ok: false, error: 'No Blind Bid tie rebid active.' };
      }
      const rebid = state.auction.rebid;
      if (!rebid.tiedPlayerIds.includes(player.id)) {
        return { ok: false, error: 'Only tied highest bidders may participate in the rebid.' };
      }
      if (rebid.highestBidderId === player.id) {
        return { ok: false, error: 'You already hold the highest rebid.' };
      }
      const err = validateWholeDollar(action.amount, player.cash, rebid.currentBid + 1);
      if (err) return { ok: false, error: err };

      rebid.currentBid = action.amount;
      rebid.highestBidderId = player.id;
      rebid.passedPlayerIds = [];
      if (!rebid.rebidBids) {
        rebid.rebidBids = Object.fromEntries(rebid.tiedPlayerIds.map((pid) => [pid, rebid.baseBid]));
      }
      rebid.rebidBids[player.id] = action.amount;
      startTimer(state, 'OPEN_BID', now, 'TIE REBID CLOCK');
      appendLog(state, `${tag(player)} rebids $${action.amount}!`, 'BID');
      return { ok: true, state };
    }

    case 'HIDDEN_REBID_PASS': {
      if (state.phase !== 'AUCTION_HIDDEN' || state.auction?.kind !== 'HIDDEN' || !state.auction.rebid) {
        return { ok: false, error: 'No Blind Bid tie rebid active.' };
      }
      const rebid = state.auction.rebid;
      if (!rebid.tiedPlayerIds.includes(player.id)) {
        return { ok: false, error: 'Only tied highest bidders may pass in the rebid.' };
      }
      if (rebid.highestBidderId === player.id) {
        return { ok: false, error: 'You hold the highest rebid and cannot pass.' };
      }
      if (!rebid.passedPlayerIds.includes(player.id)) {
        rebid.passedPlayerIds.push(player.id);
        appendLog(state, `${tag(player)} passes on tie rebid.`, 'INFO');
      }

      const n = rebid.tiedPlayerIds.length;
      if (rebid.highestBidderId !== null && rebid.passedPlayerIds.length >= n - 1) {
        settleAuction(
          state,
          rebid.highestBidderId,
          rebid.currentBid,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'HIDDEN',
          now,
          buildFinalRebidBids(rebid),
          'Won tie rebid',
          true
        );
      } else if (rebid.highestBidderId === null && rebid.passedPlayerIds.length >= n) {
        const winnerId = rebid.tiedPlayerIds[0];
        settleAuction(
          state,
          winnerId,
          rebid.baseBid,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'HIDDEN',
          now,
          buildFinalRebidBids(rebid),
          'All tied players passed — seller or closest clockwise',
          true
        );
      }
      return { ok: true, state };
    }

    case 'FIXED_SET_PRICE': {
      if (state.phase !== 'AUCTION_FIXED_PRICE' || state.auction?.kind !== 'FIXED_PRICE') {
        return { ok: false, error: 'No Fixed Price auction active.' };
      }
      if (state.auction.substep !== 'SET_PRICE') {
        return { ok: false, error: 'Price is already set.' };
      }
      if (state.auction.auctioneerId !== player.id) {
        return { ok: false, error: 'Only the auctioneer can set the fixed price.' };
      }
      const minPrice = player.cash > 0 ? 1 : 0;
      const err = validateWholeDollar(action.price, player.cash, minPrice);
      if (err) return { ok: false, error: err };

      state.auction.price = action.price;
      state.auction.substep = 'OFFER_AROUND';
      startTimer(state, 'FIXED_OFFER', now);
      appendLog(state, `${tag(player)} sets Fixed Price at $${action.price}.`, 'BID');
      return { ok: true, state };
    }

    case 'FIXED_BUY': {
      if (state.phase !== 'AUCTION_FIXED_PRICE' || state.auction?.kind !== 'FIXED_PRICE') {
        return { ok: false, error: 'No Fixed Price auction active.' };
      }
      if (state.auction.substep !== 'OFFER_AROUND' || state.auction.price === null) {
        return { ok: false, error: 'Waiting for auctioneer to set price.' };
      }
      const turnPid = state.auction.turnQueue[state.auction.queueIndex];
      if (turnPid !== player.id) {
        return { ok: false, error: 'Not your turn to buy at fixed price.' };
      }
      if (player.cash < state.auction.price) {
        return { ok: false, error: `Insufficient cash to buy at $${state.auction.price}.` };
      }
      settleAuction(
        state,
        player.id,
        state.auction.price,
        state.auction.auctioneerId,
        state.auction.lotCards,
        'FIXED_PRICE',
        now
      );
      return { ok: true, state };
    }

    case 'FIXED_PASS': {
      if (state.phase !== 'AUCTION_FIXED_PRICE' || state.auction?.kind !== 'FIXED_PRICE') {
        return { ok: false, error: 'No Fixed Price auction active.' };
      }
      if (state.auction.substep !== 'OFFER_AROUND' || state.auction.price === null) {
        return { ok: false, error: 'Waiting for auctioneer to set price.' };
      }
      const turnPid = state.auction.turnQueue[state.auction.queueIndex];
      if (turnPid !== player.id) {
        return { ok: false, error: 'Not your turn to pass.' };
      }
      state.auction.passedPlayerIds.push(player.id);
      state.auction.queueIndex += 1;
      appendLog(state, `${tag(player)} passes on $${state.auction.price}.`, 'INFO');

      if (state.auction.queueIndex >= state.auction.turnQueue.length) {
        settleAuction(
          state,
          state.auction.auctioneerId,
          state.auction.price,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'FIXED_PRICE',
          now,
          undefined,
          'All passed — Auctioneer must buy'
        );
      } else {
        startTimer(state, 'FIXED_OFFER', now);
      }
      return { ok: true, state };
    }

    case 'CONTINUE_AFTER_AUCTION': {
      if (state.activeTimer?.kind !== 'BEAT' || state.announcement?.kind !== 'BID_WINNER') {
        return { ok: false, error: 'No auction result to continue from.' };
      }
      if (!canContinueAuctionResult(state, player.id, Boolean(options.isHost))) {
        return { ok: false, error: 'Waiting for the next player or Host to continue.' };
      }
      state.beatQueue = state.beatQueue.filter((b) => b.kind !== 'NEXT_PLAYER');
      activateNextBeat(state, now);
      return { ok: true, state };
    }

    case 'ADVANCE_ROUND': {
      if (state.phase !== 'ROUND_SUMMARY') {
        return { ok: false, error: 'Round summary is not active.' };
      }
      state.beatQueue = [];
      clearTimer(state);

      if (state.round >= 4) {
        state.phase = 'GAME_OVER';
        const sorted = [...state.players].sort(
          (a, b) => b.cash - a.cash || a.joinOrder - b.joinOrder
        );
        const topCash = sorted[0]?.cash ?? 0;
        const winners = sorted.filter((p) => p.cash === topCash);
        const winnerNames = winners.map((p) => p.name);
        const winnerTags = winners.map((p) => tag(p));
        appendLog(
          state,
          `Game Over! ${winners.length > 1 ? 'Winners' : 'Winner'}: ${winnerTags.join(' & ')} ($${topCash}).`,
          'ROUND'
        );
        enqueueBeats(
          state,
          [
            {
              kind: 'GAME_OVER',
              season: 4,
              kicker: 'END OF SEASON 4 // FINAL STANDINGS',
              title: `${winnerNames.join(' & ').toUpperCase()} ${winners.length > 1 ? 'WIN' : 'WINS'}!`,
              subtitle: `Winning wealth: $${topCash}.`,
            },
          ],
          now,
          { interruptCurrentBeat: true }
        );
        return { ok: true, state };
      }

      state.round += 1;
      state.roundArtistCounts = createZeroArtistCounts();
      state.unauctionedRoundEndCards = [];
      state.lastAuctionResult = null;
      const dealt = dealRoundCards(state, state.round);

      if (allHandsEmpty(state)) {
        appendLog(state, `Season ${state.round} begins with no cards left in hands — scoring immediately.`, 'ROUND');
        resolveEndOfRound(state, state.lastRoundEndedByPlayerId, 'ALL_HANDS_EMPTY', now);
        return { ok: true, state };
      }

      const startAnchor = state.lastRoundEndedByPlayerId ?? state.players[state.players.length - 1].id;
      const nextStarter = findNextPlayerWithCards(state, startAnchor);
      if (!nextStarter) {
        resolveEndOfRound(state, state.lastRoundEndedByPlayerId, 'ALL_HANDS_EMPTY', now);
        return { ok: true, state };
      }

      state.phase = 'AWAITING_CARD_PLAY';
      state.currentTurnPlayerId = nextStarter;
      const starter = getPlayer(state, nextStarter)!;
      appendLog(
        state,
        `Season ${state.round} begins (${dealt > 0 ? `+${dealt} cards dealt each` : 'no new cards dealt'}). ${tag(starter)} plays first.`,
        'ROUND'
      );
      const pickSec = Math.round(getPhaseDurationMs('CARD_SELECT', state.config) / 1000);
      enqueueBeats(
        state,
        [
          {
            kind: 'SEASON_START',
            season: state.round,
            kicker:
              dealt > 0
                ? `+${dealt} CARDS DEALT EACH`
                : state.round === 4
                  ? 'FINAL SEASON — NO NEW CARDS'
                  : 'DECK EXHAUSTED — NO NEW CARDS',
            title: `SEASON ${state.round} BEGINS!`,
            subtitle: `${tag(starter)} chooses the first painting.`,
          },
          {
            kind: 'CURRENT_PLAYER',
            season: state.round,
            kicker: `SEASON ${state.round} // FIRST PICK`,
            title: `${tag(starter).toUpperCase()}'S TURN`,
            subtitle: `Choosing the first painting of Season ${state.round} (${pickSec}s)...`,
          },
        ],
        now,
        { legacyBeatIndex: 0, interruptCurrentBeat: true }
      );
      return { ok: true, state };
    }
  }
}

function resolveHiddenBids(state: GameState, now: number, notePrefix?: string): void {
  if (!state.auction || state.auction.kind !== 'HIDDEN') return;
  const bids = state.auction.submittedBids;
  const maxBid = Math.max(...Object.values(bids));

  // Official Modern Art rules: seller/auctioneer wins ties first, then closest clockwise left of seller.
  const clockwiseFromSeller = getClockwisePlayerIdsFrom(state, state.auction.auctioneerId, true);
  const tiedClockwise = clockwiseFromSeller.filter((pid) => bids[pid] === maxBid);

  const revealSummary = state.players
    .map((p) => `${tag(p)}: $${bids[p.id]}`)
    .join(', ');
  appendLog(state, `Blind bids revealed — ${revealSummary}.`, 'INFO');

  const canAnyTiedRaise = tiedClockwise.some((pid) => (getPlayer(state, pid)?.cash ?? 0) > maxBid);

  // House rule: trigger a rebid between tied highest bidders when maxBid > 0 and someone can raise.
  if (maxBid > 0 && tiedClockwise.length >= 2 && canAnyTiedRaise) {
    const initialRebidBids: Record<string, number> = {};
    for (const pid of tiedClockwise) {
      initialRebidBids[pid] = maxBid;
    }
    state.auction.rebid = {
      tiedPlayerIds: tiedClockwise,
      baseBid: maxBid,
      minBid: maxBid + 1,
      currentBid: maxBid,
      highestBidderId: null,
      passedPlayerIds: [],
      rebidBids: initialRebidBids,
    };
    const tiedTags = tiedClockwise
      .map((pid) => {
        const p = getPlayer(state, pid);
        return p ? tag(p) : pid;
      })
      .join(' vs ');
    const artist = resolveArtist(state.auction.lotCards[0].artist, state.artistOverrides);
    appendLog(
      state,
      `Tie at $${maxBid} between ${tiedTags}! Rebid starts at $${maxBid + 1}.`,
      'BID'
    );
    enqueueBeats(
      state,
      [
        {
          kind: 'AUCTION_STYLE',
          season: state.round,
          kicker: `SEASON ${state.round} // BLIND BID TIE ($${maxBid})`,
          title: 'TIE! REBID!',
          subtitle: `${tiedTags} · min $${maxBid + 1}`,
          auctionType: 'HIDDEN',
          artistId: state.auction.lotCards[0].artist,
          accentColor: artist.accentColor,
        },
      ],
      now,
      { interruptCurrentBeat: true }
    );
    return;
  }

  const winnerId =
    maxBid === 0
      ? state.auction.auctioneerId
      : tiedClockwise[0] ?? state.auction.auctioneerId;
  const tieNote =
    maxBid === 0
      ? 'No bids ($0) — kept by Auctioneer'
      : tiedClockwise.length > 1
        ? 'Tie (max cash reached) — seller or closest clockwise'
        : undefined;
  const combinedNote = [notePrefix, tieNote].filter(Boolean).join(' · ') || undefined;

  settleAuction(
    state,
    winnerId,
    maxBid,
    state.auction.auctioneerId,
    state.auction.lotCards,
    'HIDDEN',
    now,
    { ...bids },
    combinedNote
  );
}

export function togglePauseTimer(
  current: GameState,
  now: number = Date.now()
): TransitionResult {
  if (!current.activeTimer || current.activeTimer.manualOnly) {
    return { ok: true, state: current };
  }
  const state = cloneState(current);
  const timer = state.activeTimer!;
  if (timer.paused) {
    const remaining = Math.max(500, timer.pausedRemainingMs ?? timer.durationMs);
    timer.paused = false;
    timer.pausedRemainingMs = undefined;
    timer.endsAt = now + remaining;
    timer.id = state.nextTimerId++;
    appendLog(state, 'Timer resumed by Host.', 'INFO');
  } else {
    timer.paused = true;
    timer.pausedRemainingMs = Math.max(0, timer.endsAt - now);
    appendLog(state, 'Timer paused by Host.', 'INFO');
  }
  return { ok: true, state };
}

/**
 * Pure timer expiration / skip handler.
 * Advances announcement beats or executes the safe default timeout action for the current step.
 */
export function advanceTimer(
  current: GameState,
  now: number = Date.now(),
  rng: () => number = Math.random
): TransitionResult {
  const timer = current.activeTimer;
  if (!timer) {
    return { ok: true, state: current };
  }

  const state = cloneState(current);
  switch (timer.kind) {
    case 'BEAT': {
      activateNextBeat(state, now);
      return { ok: true, state };
    }
    case 'CARD_SELECT': {
      if (state.phase !== 'AWAITING_CARD_PLAY' || !state.currentTurnPlayerId) {
        clearTimer(state);
        return { ok: true, state };
      }
      const actor = getPlayer(state, state.currentTurnPlayerId);
      if (!actor || actor.hand.length === 0) {
        clearTimer(state);
        return { ok: true, state };
      }
      const pickIdx = Math.floor(rng() * actor.hand.length);
      const card = actor.hand[Math.max(0, Math.min(actor.hand.length - 1, pickIdx))];
      clearTimer(state);
      appendLog(state, `${tag(actor)} timed out — randomly picked a painting.`, 'INFO');
      return applyGameAction(
        state,
        { type: 'PLAY_CARD', playerId: actor.id, cardId: card.id },
        { now }
      );
    }
    case 'DOUBLE_OFFER': {
      if (state.phase !== 'AUCTION_DOUBLE_OFFER' || state.auction?.kind !== 'DOUBLE_OFFER') {
        clearTimer(state);
        return { ok: true, state };
      }
      const actorId = state.auction.offerTurnPlayerId;
      const actor = getPlayer(state, actorId);
      clearTimer(state);
      if (actor) {
        appendLog(state, `${tag(actor)} timed out — auto-passed Double pairing.`, 'INFO');
      }
      return applyGameAction(state, { type: 'DECLINE_DOUBLE_SECOND', playerId: actorId }, { now });
    }
    case 'OPEN_BID': {
      if (state.phase === 'AUCTION_HIDDEN' && state.auction?.kind === 'HIDDEN' && state.auction.rebid) {
        const rebid = state.auction.rebid;
        clearTimer(state);
        if (rebid.highestBidderId !== null) {
          appendLog(state, 'Tie rebid clock expired — sold to highest bidder!', 'INFO');
          settleAuction(
            state,
            rebid.highestBidderId,
            rebid.currentBid,
            state.auction.auctioneerId,
            state.auction.lotCards,
            'HIDDEN',
            now,
            buildFinalRebidBids(rebid),
            'Time up — won tie rebid',
            true
          );
        } else {
          appendLog(state, 'Tie rebid clock expired with no raise — seller or closest clockwise wins.', 'INFO');
          settleAuction(
            state,
            rebid.tiedPlayerIds[0],
            rebid.baseBid,
            state.auction.auctioneerId,
            state.auction.lotCards,
            'HIDDEN',
            now,
            buildFinalRebidBids(rebid),
            'Time up — seller or closest clockwise',
            true
          );
        }
        return { ok: true, state };
      }
      if (state.phase !== 'AUCTION_OPEN' || state.auction?.kind !== 'OPEN') {
        clearTimer(state);
        return { ok: true, state };
      }
      clearTimer(state);
      if (state.auction.highestBidderId !== null) {
        appendLog(state, 'Open Bid clock expired — sold to highest bidder!', 'INFO');
        settleAuction(
          state,
          state.auction.highestBidderId,
          state.auction.currentBid,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'OPEN',
          now,
          undefined,
          'Time up'
        );
      } else {
        appendLog(state, 'Open Bid clock expired with no bids — Auctioneer takes free.', 'INFO');
        settleAuction(
          state,
          state.auction.auctioneerId,
          0,
          state.auction.auctioneerId,
          state.auction.lotCards,
          'OPEN',
          now,
          undefined,
          'Time up — No bids'
        );
      }
      return { ok: true, state };
    }
    case 'ONCE_AROUND': {
      if (state.phase !== 'AUCTION_ONCE_AROUND' || state.auction?.kind !== 'ONCE_AROUND') {
        clearTimer(state);
        return { ok: true, state };
      }
      const actorId = state.auction.turnQueue[state.auction.queueIndex];
      const actor = getPlayer(state, actorId);
      clearTimer(state);
      if (!actor) return { ok: true, state };
      appendLog(state, `${tag(actor)} timed out — auto-passed Once Around.`, 'INFO');
      return applyGameAction(state, { type: 'ONCE_PASS', playerId: actorId }, { now });
    }
    case 'BLIND_BID': {
      if (state.phase !== 'AUCTION_HIDDEN' || state.auction?.kind !== 'HIDDEN') {
        clearTimer(state);
        return { ok: true, state };
      }
      clearTimer(state);
      const defaulted: string[] = [];
      for (const p of state.players) {
        if (!(p.id in state.auction.submittedBids)) {
          state.auction.submittedBids[p.id] = 0;
          defaulted.push(tag(p));
        }
      }
      if (defaulted.length > 0) {
        appendLog(state, `Blind Bid time up — auto-$0 for ${defaulted.join(', ')}.`, 'INFO');
      }
      resolveHiddenBids(state, now, defaulted.length > 0 ? 'Time up' : undefined);
      return { ok: true, state };
    }
    case 'FIXED_SET_PRICE': {
      if (state.phase !== 'AUCTION_FIXED_PRICE' || state.auction?.kind !== 'FIXED_PRICE') {
        clearTimer(state);
        return { ok: true, state };
      }
      const auctioneer = getPlayer(state, state.auction.auctioneerId);
      clearTimer(state);
      if (!auctioneer) return { ok: true, state };
      const artistId = state.auction.lotCards[0].artist;
      const lotCount = state.auction.lotCards.length;
      const artistMarketValue = getCumulativeArtistValue(state.marketValues, artistId, state.round);
      const minPrice = auctioneer.cash > 0 ? 1 : 0;
      const targetAuto = (10 + Math.floor(artistMarketValue / 2)) * lotCount;
      const autoPrice = Math.min(auctioneer.cash, Math.max(minPrice, targetAuto));
      const formulaText =
        lotCount > 1
          ? `(10 + ½ of $${artistMarketValue}) × ${lotCount}`
          : `10 + ½ of $${artistMarketValue}`;
      appendLog(
        state,
        `${tag(auctioneer)} timed out — auto-set Fixed Price $${autoPrice} (${formulaText}).`,
        'INFO'
      );
      return applyGameAction(
        state,
        { type: 'FIXED_SET_PRICE', playerId: auctioneer.id, price: autoPrice },
        { now }
      );
    }
    case 'FIXED_OFFER': {
      if (state.phase !== 'AUCTION_FIXED_PRICE' || state.auction?.kind !== 'FIXED_PRICE') {
        clearTimer(state);
        return { ok: true, state };
      }
      const actorId = state.auction.turnQueue[state.auction.queueIndex];
      const actor = getPlayer(state, actorId);
      clearTimer(state);
      if (!actor) return { ok: true, state };
      appendLog(state, `${tag(actor)} timed out — auto-passed Fixed Price.`, 'INFO');
      return applyGameAction(state, { type: 'FIXED_PASS', playerId: actorId }, { now });
    }
    case 'SEASON_SUMMARY': {
      if (state.phase !== 'ROUND_SUMMARY') {
        clearTimer(state);
        return { ok: true, state };
      }
      const actorId = state.players[0]?.id;
      if (!actorId) {
        clearTimer(state);
        return { ok: true, state };
      }
      clearTimer(state);
      return applyGameAction(state, { type: 'ADVANCE_ROUND', playerId: actorId }, { now });
    }
  }
}

export interface SanitizeOptions {
  revealAllForHotSeat?: boolean;
  revealTestPlayersOnly?: boolean;
}

export function sanitizeStateForViewer(
  state: GameState,
  viewerPlayerId: string | null,
  options: SanitizeOptions = {}
): SanitizedGameState {
  const revealAll = Boolean(options.revealAllForHotSeat);
  const revealTestPlayersOnly = Boolean(options.revealTestPlayersOnly);
  const showAllCash = state.config.publicCash || state.phase === 'GAME_OVER' || revealAll;

  const players: SanitizedPlayerState[] = state.players.map((p) => {
    const isSelf = viewerPlayerId !== null && p.id === viewerPlayerId;
    const showHand =
      isSelf ||
      revealAll ||
      (revealTestPlayersOnly && Boolean(p.isTestPlayer)) ||
      state.phase === 'GAME_OVER';
    const showCash =
      isSelf || showAllCash || (revealTestPlayersOnly && Boolean(p.isTestPlayer));
    return {
      id: p.id,
      name: p.name,
      joinOrder: p.joinOrder,
      seatIndex: p.seatIndex,
      cash: showCash ? p.cash : null,
      hand: showHand ? p.hand : [],
      handCount: p.hand.length,
      roundPaintings: p.roundPaintings,
      totalPaintingsSold: p.totalPaintingsSold,
      isTestPlayer: p.isTestPlayer,
      autoPilot: Boolean(p.autoPilot),
      connected: p.connected,
    };
  });

  let auction: SanitizedAuctionState | null = null;
  if (state.auction) {
    if (state.auction.kind === 'HIDDEN') {
      const submittedIds = Object.keys(state.auction.submittedBids);
      const myBid =
        viewerPlayerId && viewerPlayerId in state.auction.submittedBids
          ? state.auction.submittedBids[viewerPlayerId]
          : null;
      auction = {
        kind: 'HIDDEN',
        auctioneerId: state.auction.auctioneerId,
        lotCards: state.auction.lotCards,
        submittedPlayerIds: submittedIds,
        mySubmittedBid: myBid,
        ...(revealAll || state.auction.rebid ? { revealedBids: { ...state.auction.submittedBids } } : {}),
        ...(state.auction.rebid ? { rebid: state.auction.rebid } : {}),
      };
    } else {
      auction = state.auction;
    }
  }

  const sanitizedRoundSummaries = state.roundSummaries.map((summary) => ({
    ...summary,
    playerPayouts: summary.playerPayouts.map((pp) => ({
      ...pp,
      endingCash: state.phase === 'GAME_OVER' ? pp.endingCash : null,
    })),
  }));

  return {
    config: state.config,
    ...(state.artistOverrides ? { artistOverrides: state.artistOverrides } : {}),
    phase: state.phase,
    round: state.round,
    players,
    deckCount: state.deck.length,
    currentTurnPlayerId: state.currentTurnPlayerId,
    lastRoundEndedByPlayerId: state.lastRoundEndedByPlayerId,
    roundArtistCounts: state.roundArtistCounts,
    unauctionedRoundEndCards: state.unauctionedRoundEndCards,
    marketValues: state.marketValues,
    auction,
    lastAuctionResult: state.lastAuctionResult,
    auctionHistory: state.auctionHistory ?? [],
    roundSummaries: sanitizedRoundSummaries,
    announcement: state.announcement,
    beatQueueLength: state.beatQueue.length,
    activeTimer: state.activeTimer,
    log: state.log.slice(-120),
  };
}
