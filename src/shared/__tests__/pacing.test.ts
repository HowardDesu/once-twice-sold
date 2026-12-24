import { describe, expect, it } from 'vitest';
import { getPendingBotPlayerId } from '../botAI';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { advanceTimer, applyGameAction, sanitizeStateForViewer, startNewGame, togglePauseTimer } from '../engine';
import { deriveActionPrompt } from '../prompts';
import { getBeatDurationMs, getPhaseDurationMs } from '../timers';
import { ArtistId, AuctionType, Card, GameState, RoomMeta } from '../types';

function makeCard(id: string, artist: ArtistId, auctionType: AuctionType): Card {
  return { id, artist, auctionType, title: `${artist}-${id}`, artSeed: 1 };
}

function makeRoom(config = DEFAULT_CONFIG_FOR_MODE.STANDARD): RoomMeta {
  return {
    roomName: 'PRIVATE GALLERY',
    hostClaimed: true,
    hostPlayerId: 'p1',
    hotSeatEnabled: false,
    config,
    players: [
      { id: 'p1', name: 'Howard', joinOrder: 1, seatIndex: 0, connected: true, isHost: true, isTestPlayer: false },
      { id: 'p2', name: 'Alex', joinOrder: 2, seatIndex: 1, connected: true, isHost: false, isTestPlayer: false },
      { id: 'p3', name: 'James', joinOrder: 3, seatIndex: 2, connected: true, isHost: false, isTestPlayer: false },
    ],
    customArt: [],
    customArtCount: 0,
    minPlayers: 3,
    maxPlayers: 5,
  };
}

function startTimedGame(
  hands?: Record<string, Card[]>,
  now = 1000,
  configOverride?: Partial<typeof DEFAULT_CONFIG_FOR_MODE.STANDARD>
): GameState {
  const res = startNewGame({
    players: [
      { id: 'p1', name: 'Howard', joinOrder: 1 },
      { id: 'p2', name: 'Alex', joinOrder: 2 },
      { id: 'p3', name: 'James', joinOrder: 3 },
    ],
    config: {
      ...DEFAULT_CONFIG_FOR_MODE.STANDARD,
      timersEnabled: true,
      timerSpeed: 'NORMAL',
      ...configOverride,
    },
    now,
  });
  if (!res.ok) throw new Error(res.error);
  const state = res.state;
  if (hands) {
    for (const p of state.players) {
      p.hand = [...(hands[p.id] ?? [])];
    }
  }
  return state;
}

function tick(state: GameState, now: number, rng: () => number = () => 0): GameState {
  const res = advanceTimer(state, now, rng);
  if (!res.ok) throw new Error(res.error);
  return res.state;
}

describe('Timed Pacing & Waiting Sequence', () => {
  it('runs Season 1 intro sequence: SEASON_START -> PLAYER_SEQUENCE -> CURRENT_PLAYER -> 30s CARD_SELECT', () => {
    let s = startTimedGame(undefined, 10_000);
    const room = makeRoom();

    // Beat 1: Season Start
    expect(s.announcement?.kind).toBe('SEASON_START');
    expect(s.announcement?.title).toBe('SEASON 1 BEGINS!');
    expect(s.activeTimer?.kind).toBe('BEAT');
    expect(s.beatQueue.length).toBe(2);

    // Actions blocked during announcement beat
    const blocked = applyGameAction(s, {
      type: 'PLAY_CARD',
      playerId: 'p1',
      cardId: s.players[0].hand[0].id,
    });
    expect(blocked.ok).toBe(false);

    // Prompt reports ANNOUNCING stage & locks controls
    const beatPrompt = deriveActionPrompt(sanitizeStateForViewer(s, 'p1'), room, 'p1', false);
    expect(beatPrompt.stage).toBe('ANNOUNCING');
    expect(beatPrompt.canViewerAct).toBe(false);

    // Beat 2: Player Sequence
    s = tick(s, 13_000);
    expect(s.announcement?.kind).toBe('PLAYER_SEQUENCE');
    expect(s.announcement?.subtitle).toBe('[1] Howard → [2] Alex → [3] James');

    // Beat 3: Current Player
    s = tick(s, 16_500);
    expect(s.announcement?.kind).toBe('CURRENT_PLAYER');
    expect(s.announcement?.title).toBe("[1] HOWARD'S TURN");

    // Now 30s Card Select timer begins!
    s = tick(s, 19_000);
    expect(s.activeTimer?.kind).toBe('CARD_SELECT');
    expect(s.activeTimer?.durationMs).toBe(30_000);
    expect(s.activeTimer?.endsAt).toBe(49_000);
  });

  it('auto-picks a random card when 30s CARD_SELECT timer expires', () => {
    let s = startTimedGame({
      p1: [makeCard('c1', 'yoko', 'OPEN'), makeCard('c2', 'krypto', 'HIDDEN')],
      p2: [makeCard('c3', 'lite_metal', 'OPEN')],
      p3: [makeCard('c4', 'karl_gitter', 'OPEN')],
    });
    // Flush intro beats
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    expect(s.activeTimer?.kind).toBe('CARD_SELECT');

    // rng returns 0.9 -> picks index 1 (krypto / HIDDEN)
    s = tick(s, 34_000, () => 0.9);
    expect(s.phase).toBe('AUCTION_HIDDEN');
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('BLIND BID!');
    expect(s.activeTimer?.kind).toBe('BEAT');

    // After AUCTION_STYLE beat -> 25s Blind Bid timer
    s = tick(s, 37_000);
    expect(s.activeTimer?.kind).toBe('BLIND_BID');
    expect(s.activeTimer?.durationMs).toBe(25_000);
  });

  it('resets 10s OPEN_BID clock on bid, settles on timeout, then announces winner and next player', () => {
    let s = startTimedGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);

    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' }, { now: 5000 });
    expect(play.ok).toBe(true);
    if (!play.ok) return;
    s = tick(play.state, 8000); // finish AUCTION_STYLE beat
    expect(s.activeTimer?.kind).toBe('OPEN_BID');
    expect(s.activeTimer?.durationMs).toBe(10_000);
    const firstTimerId = s.activeTimer!.id;

    // Bob bids -> resets 10s rolling clock with a new timer id
    const bid = applyGameAction(s, { type: 'OPEN_BID', playerId: 'p2', amount: 18 }, { now: 14_000 });
    expect(bid.ok).toBe(true);
    if (!bid.ok) return;
    s = bid.state;
    expect(s.activeTimer?.id).not.toBe(firstTimerId);
    expect(s.activeTimer?.endsAt).toBe(24_000);

    // Clock expires -> Alex wins at $18 -> BID_WINNER beat -> NEXT_PLAYER beat -> 30s CARD_SELECT
    s = tick(s, 24_000);
    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.lastAuctionResult?.price).toBe(18);
    expect(s.announcement?.kind).toBe('BID_WINNER');
    expect(s.announcement?.title).toBe('SOLD! [2] ALEX — $18');

    s = tick(s, 26_000);
    expect(s.announcement?.kind).toBe('NEXT_PLAYER');
    expect(s.announcement?.title).toBe('NEXT: [2] ALEX');

    s = tick(s, 27_500);
    expect(s.phase).toBe('AWAITING_CARD_PLAY');
    expect(s.activeTimer?.kind).toBe('CARD_SELECT');
    expect(s.activeTimer?.durationMs).toBe(30_000);
  });

  it('auto-submits $0 on BLIND_BID timeout and resolves winner', () => {
    let s = startTimedGame({
      p1: [makeCard('h1', 'christin_p', 'HIDDEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('h2', 'yoko', 'OPEN')],
      p3: [makeCard('h3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'h1' });
    if (!play.ok) throw new Error(play.error);
    s = tick(play.state, 6000);

    const b2 = applyGameAction(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 14 });
    if (!b2.ok) throw new Error(b2.error);
    s = b2.state;

    // p1 & p3 never submitted -> time expires -> both auto-$0, p2 wins for $14!
    s = tick(s, 32_000);
    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.lastAuctionResult?.price).toBe(14);
    expect(s.lastAuctionResult?.hiddenBidsRevealed).toEqual({ p1: 0, p2: 14, p3: 0 });
    expect(s.announcement?.kind).toBe('BID_WINNER');
  });

  it('announces season-end trigger, END OF SEASON, auto-advances after 14s, and announces GAME_OVER after Season 4', () => {
    let s = startTimedGame(
      {
        p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
        p2: [makeCard('x2', 'yoko', 'OPEN')],
        p3: [makeCard('x3', 'krypto', 'OPEN')],
      },
      1000,
      { autoAdvanceSeasonSummary: true }
    );
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    s.roundArtistCounts.lite_metal = 4;

    const endPlay = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' }, { now: 5000 });
    if (!endPlay.ok) throw new Error(endPlay.error);
    s = endPlay.state;

    expect(s.phase).toBe('ROUND_SUMMARY');
    expect(s.announcement?.kind).toBe('SEASON_END_TRIGGER');
    expect(s.announcement?.title).toBe('END OF SEASON 1 TRIGGERED!');

    s = tick(s, 8500);
    expect(s.announcement?.kind).toBe('SEASON_END');
    expect(s.announcement?.title).toBe('END OF SEASON 1!');

    // Finish SEASON_END beat -> 14s SEASON_SUMMARY timer
    s = tick(s, 13_000);
    expect(s.activeTimer?.kind).toBe('SEASON_SUMMARY');
    expect(s.activeTimer?.durationMs).toBe(14_000);

    // Timeout auto-advances to Season 2 + announces Season 2 + first player
    s = tick(s, 27_000);
    expect(s.round).toBe(2);
    expect(s.announcement?.kind).toBe('SEASON_START');
    expect(s.announcement?.title).toBe('SEASON 2 BEGINS!');

    s = tick(s, 30_000);
    expect(s.announcement?.kind).toBe('CURRENT_PLAYER');

    // Fast-forward Season 4 end -> GAME_OVER announcement
    s.round = 4;
    s.phase = 'ROUND_SUMMARY';
    s.beatQueue = [];
    s.activeTimer = null;
    const go = applyGameAction(s, { type: 'ADVANCE_ROUND', playerId: 'p1' }, { now: 35_000 });
    if (!go.ok) throw new Error(go.error);
    expect(go.state.phase).toBe('GAME_OVER');
    expect(go.state.announcement?.kind).toBe('GAME_OVER');
    expect(go.state.activeTimer?.kind).toBe('BEAT');
  });

  it('enforces readable floors in FAST mode (0.5x multiplier)', () => {
    const fast = { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: true, timerSpeed: 'FAST' as const };
    expect(getBeatDurationMs('PLAYER_SEQUENCE', fast)).toBeGreaterThanOrEqual(1200);
    expect(getBeatDurationMs('BID_WINNER', fast)).toBeGreaterThanOrEqual(2000);
    expect(getBeatDurationMs('SEASON_END', fast)).toBeGreaterThanOrEqual(1400);
    expect(getBeatDurationMs('GAME_OVER', fast)).toBeGreaterThanOrEqual(1800);
    expect(getBeatDurationMs('NEXT_PLAYER', fast)).toBeGreaterThanOrEqual(500);
    expect(getPhaseDurationMs('OPEN_BID', fast)).toBeGreaterThanOrEqual(5000);
    expect(getPhaseDurationMs('DOUBLE_OFFER', fast)).toBeGreaterThanOrEqual(5000);
    expect(getPhaseDurationMs('FIXED_OFFER', fast)).toBeGreaterThanOrEqual(5000);
    expect(getPhaseDurationMs('CARD_SELECT', fast)).toBe(15_000);
    expect(getPhaseDurationMs('SEASON_SUMMARY', fast)).toBe(7_000);
  });

  it('auto-sets Fixed Price to 10 + half of current artist value (capped at cash)', () => {
    let s = startTimedGame({
      p1: [makeCard('f1', 'yoko', 'FIXED_PRICE'), makeCard('x1', 'lite_metal', 'OPEN')],
      p2: [makeCard('x2', 'lite_metal', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    s.round = 3;
    s.marketValues.yoko = [30, 20, 0, 0]; // cumulative value = $50 -> 10 + 25 = $35

    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'f1' }, { now: 5000 });
    if (!play.ok) throw new Error(play.error);
    s = tick(play.state, 7000); // finish AUCTION_STYLE beat
    expect(s.activeTimer?.kind).toBe('FIXED_SET_PRICE');

    s = tick(s, 25_000);
    expect(s.auction?.kind).toBe('FIXED_PRICE');
    if (s.auction?.kind === 'FIXED_PRICE') {
      expect(s.auction.substep).toBe('OFFER_AROUND');
      expect(s.auction.price).toBe(35);
    }
  });

  it('allows initiator to reselect a Double card before passing, and rejects after passing', () => {
    let s = startTimedGame({
      p1: [makeCard('d1', 'krypto', 'DOUBLE'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'yoko', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);

    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' }, { now: 5000 });
    if (!play.ok) throw new Error(play.error);
    s = tick(play.state, 7000); // finish DOUBLE AUCTION beat

    const reselect = applyGameAction(s, { type: 'RESELECT_DOUBLE_CARD', playerId: 'p1' }, { now: 8000 });
    expect(reselect.ok).toBe(true);
    if (!reselect.ok) return;
    s = reselect.state;
    expect(s.phase).toBe('AWAITING_CARD_PLAY');
    expect(s.roundArtistCounts.krypto).toBe(0);
    expect(s.players[0].hand.some((c) => c.id === 'd1')).toBe(true);
    expect(s.activeTimer?.kind).toBe('CARD_SELECT');
    expect(s.activeTimer?.durationMs).toBe(30_000);

    // Play again, pass to p2, then reselect must be rejected
    const play2 = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' }, { now: 9000 });
    if (!play2.ok) throw new Error(play2.error);
    s = tick(play2.state, 11_000);
    const pass = applyGameAction(s, { type: 'DECLINE_DOUBLE_SECOND', playerId: 'p1' }, { now: 12_000 });
    if (!pass.ok) throw new Error(pass.error);
    expect(applyGameAction(pass.state, { type: 'RESELECT_DOUBLE_CARD', playerId: 'p1' }).ok).toBe(false);
  });

  it('settles Blind Bid tie rebid on timeout to seller first under official rules if no raise', () => {
    let s = startTimedGame({
      p1: [makeCard('h1', 'christin_p', 'HIDDEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('h2', 'yoko', 'OPEN')],
      p3: [makeCard('h3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'h1' });
    if (!play.ok) throw new Error(play.error);
    s = tick(play.state, 6000);

    let res = applyGameAction(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 50 });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 50 });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 10 });
    if (!res.ok) throw new Error(res.error);
    s = res.state;

    expect(s.announcement?.title).toBe('TIE! REBID!');
    s = tick(s, 10_000); // finish TIE! REBID! beat -> 10s rolling clock
    expect(s.activeTimer?.kind).toBe('OPEN_BID');
    expect(s.activeTimer?.durationMs).toBe(10_000);

    // Timeout with no raises -> seller p1 wins tie at $50 (pays Bank) under official rules
    s = tick(s, 20_000);
    expect(s.lastAuctionResult?.winnerId).toBe('p1');
    expect(s.lastAuctionResult?.price).toBe(50);
    expect(s.lastAuctionResult?.paidToBank).toBe(true);
  });

  it('defaults SEASON_SUMMARY to manual Host advance even when timersEnabled is true', () => {
    let s = startTimedGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    s.roundArtistCounts.lite_metal = 4;

    const endPlay = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' }, { now: 5000 });
    if (!endPlay.ok) throw new Error(endPlay.error);
    s = endPlay.state;
    expect(s.announcement?.kind).toBe('SEASON_END_TRIGGER');

    s = tick(s, 8500);
    expect(s.announcement?.kind).toBe('SEASON_END');

    s = tick(s, 13_000);
    expect(s.phase).toBe('ROUND_SUMMARY');
    expect(s.activeTimer).toBeNull();
  });

  it('blocks actions while timer is paused and resumes cleanly', () => {
    let s = startTimedGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    expect(s.activeTimer?.kind).toBe('CARD_SELECT');

    const paused = togglePauseTimer(s, 6000);
    if (!paused.ok) throw new Error(paused.error);
    s = paused.state;
    expect(s.activeTimer?.paused).toBe(true);

    const blocked = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' }, { now: 7000 });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error).toBe('Game is paused by Host.');
    }

    const prompt = deriveActionPrompt(sanitizeStateForViewer(s, 'p1'), makeRoom(), 'p1', false);
    expect(prompt.canViewerAct).toBe(false);
    expect(prompt.headline).toBe('GAME PAUSED BY HOST');

    const resumed = togglePauseTimer(s, 9000);
    if (!resumed.ok) throw new Error(resumed.error);
    s = resumed.state;
    expect(s.activeTimer?.paused).toBe(false);

    const allowed = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' }, { now: 9500 });
    expect(allowed.ok).toBe(true);
  });

  it('scales Fixed Price auto-timeout by lot count for Double lots', () => {
    let s = startTimedGame({
      p1: [makeCard('d1', 'yoko', 'DOUBLE'), makeCard('f1', 'yoko', 'FIXED_PRICE')],
      p2: [makeCard('x2', 'lite_metal', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);
    s.round = 3;
    s.marketValues.yoko = [20, 20, 0, 0]; // cumulative value = $40 -> single = 10 + 20 = $30, double = $60

    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' }, { now: 5000 });
    if (!play.ok) throw new Error(play.error);
    s = tick(play.state, 7000);
    const pair = applyGameAction(s, { type: 'OFFER_DOUBLE_SECOND', playerId: 'p1', cardId: 'f1' }, { now: 8000 });
    if (!pair.ok) throw new Error(pair.error);
    s = tick(pair.state, 10_000);
    expect(s.activeTimer?.kind).toBe('FIXED_SET_PRICE');

    s = tick(s, 26_000);
    expect(s.auction?.kind).toBe('FIXED_PRICE');
    if (s.auction?.kind === 'FIXED_PRICE') {
      expect(s.auction.substep).toBe('OFFER_AROUND');
      expect(s.auction.price).toBe(60);
    }
  });

  it('holds SOLD! result in Relaxed Table default until CONTINUE_AFTER_AUCTION', () => {
    const startRes = startNewGame({
      players: [
        { id: 'p1', name: 'Howard', joinOrder: 1 },
        { id: 'p2', name: 'Alex', joinOrder: 2 },
        { id: 'p3', name: 'James', joinOrder: 3 },
      ],
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD },
      now: 1000,
    });
    if (!startRes.ok) throw new Error(startRes.error);
    let s = startRes.state;
    s.players[0].hand = [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')];
    s.players[1].hand = [makeCard('c2', 'yoko', 'OPEN')];
    s.players[2].hand = [makeCard('c3', 'krypto', 'OPEN')];

    let res = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'OPEN_BID', playerId: 'p2', amount: 20 });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'OPEN_PASS', playerId: 'p1' });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'OPEN_PASS', playerId: 'p3' });
    if (!res.ok) throw new Error(res.error);
    s = res.state;

    expect(s.announcement?.kind).toBe('BID_WINNER');
    expect(s.activeTimer?.kind).toBe('BEAT');
    expect(s.activeTimer?.manualOnly).toBe(true);
    expect(s.phase).toBe('AWAITING_CARD_PLAY');
    expect(s.currentTurnPlayerId).toBe('p2');

    // Actions and bots are paused while holding SOLD! result
    const blockedPlay = applyGameAction(s, {
      type: 'PLAY_CARD',
      playerId: 'p2',
      cardId: 'c2',
    });
    expect(blockedPlay.ok).toBe(false);
    expect(getPendingBotPlayerId(s, new Set(['p2']))).toBeNull();

    // Unrelated spectator cannot dismiss
    const blockedContinue = applyGameAction(
      s,
      { type: 'CONTINUE_AFTER_AUCTION', playerId: 'p3' },
      { isHost: false }
    );
    expect(blockedContinue.ok).toBe(false);

    // Next player can continue
    const resumed = applyGameAction(
      s,
      { type: 'CONTINUE_AFTER_AUCTION', playerId: 'p2' },
      { isHost: false }
    );
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(resumed.state.activeTimer).toBeNull();
    expect(resumed.state.phase).toBe('AWAITING_CARD_PLAY');

    // And when a bot is next, a human player can dismiss the hold
    s.players[1].isTestPlayer = true;
    const humanForBot = applyGameAction(
      s,
      { type: 'CONTINUE_AFTER_AUCTION', playerId: 'p3' },
      { isHost: false }
    );
    expect(humanForBot.ok).toBe(true);
  });

  it('holds final auction SOLD! result in Relaxed mode before showing ROUND_SUMMARY', () => {
    const startRes = startNewGame({
      players: [
        { id: 'p1', name: 'Howard', joinOrder: 1 },
        { id: 'p2', name: 'Alex', joinOrder: 2 },
        { id: 'p3', name: 'James', joinOrder: 3 },
      ],
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD },
      now: 1000,
    });
    if (!startRes.ok) throw new Error(startRes.error);
    let s = startRes.state;
    s.players[0].hand = [makeCard('c1', 'lite_metal', 'OPEN')];
    s.players[1].hand = [];
    s.players[2].hand = [];

    let res = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'OPEN_BID', playerId: 'p2', amount: 15 });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'OPEN_PASS', playerId: 'p1' });
    if (!res.ok) throw new Error(res.error);
    res = applyGameAction(res.state, { type: 'OPEN_PASS', playerId: 'p3' });
    if (!res.ok) throw new Error(res.error);
    s = res.state;

    expect(s.phase).toBe('ROUND_SUMMARY');
    expect(s.announcement?.kind).toBe('BID_WINNER');
    expect(s.activeTimer?.kind).toBe('BEAT');
    expect(s.activeTimer?.manualOnly).toBe(true);

    const cont = applyGameAction(
      s,
      { type: 'CONTINUE_AFTER_AUCTION', playerId: 'p3' },
      { isHost: false }
    );
    expect(cont.ok).toBe(true);
    if (!cont.ok) return;
    expect(cont.state.activeTimer).toBeNull();
    expect(cont.state.phase).toBe('ROUND_SUMMARY');
  });

  it('skips NEXT_PLAYER beat immediately on CONTINUE_AFTER_AUCTION in Timed Party mode', () => {
    let s = startTimedGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = tick(s, 2000);
    s = tick(s, 3000);
    s = tick(s, 4000);

    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' }, { now: 5000 });
    if (!play.ok) throw new Error(play.error);
    s = tick(play.state, 8000);
    const bid = applyGameAction(s, { type: 'OPEN_BID', playerId: 'p2', amount: 18 }, { now: 9000 });
    if (!bid.ok) throw new Error(bid.error);
    s = tick(bid.state, 19_000);

    expect(s.announcement?.kind).toBe('BID_WINNER');
    expect(s.beatQueue.some((b) => b.kind === 'NEXT_PLAYER')).toBe(true);

    const cont = applyGameAction(
      s,
      { type: 'CONTINUE_AFTER_AUCTION', playerId: 'p2' },
      { now: 20_000, isHost: false }
    );
    expect(cont.ok).toBe(true);
    if (!cont.ok) return;
    expect(cont.state.phase).toBe('AWAITING_CARD_PLAY');
    expect(cont.state.activeTimer?.kind).toBe('CARD_SELECT');
    expect(cont.state.activeTimer?.durationMs).toBe(30_000);
  });
});
