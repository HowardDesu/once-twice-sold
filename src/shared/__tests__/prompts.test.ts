import { describe, expect, it } from 'vitest';
import { AUCTION_LABELS, DEFAULT_CONFIG_FOR_MODE } from '../constants';
import {
  applyGameAction,
  createLobbyState,
  sanitizeStateForViewer,
  startNewGame,
} from '../engine';
import {
  PendingActor,
  deriveActionPrompt,
  formatPlayerTag,
  sortPlayersAlphabetically,
} from '../prompts';
import { ArtistId, AuctionType, Card, GameState, RoomMeta } from '../types';

function makeCard(id: string, artist: ArtistId, auctionType: AuctionType): Card {
  return { id, artist, auctionType, title: `${artist}-${id}`, artSeed: 1 };
}

function makeRoomMeta(overrides: Partial<RoomMeta> = {}): RoomMeta {
  const config = overrides.config ?? DEFAULT_CONFIG_FOR_MODE.STANDARD;
  return {
    roomName: 'Test Gallery',
    hostClaimed: true,
    hostPlayerId: 'p1',
    hotSeatEnabled: false,
    config,
    players: [
      { id: 'p1', joinOrder: 1, name: 'Alice', seatIndex: 0, connected: true, isHost: true, isTestPlayer: false },
      { id: 'p2', joinOrder: 2, name: 'Bob', seatIndex: 1, connected: true, isHost: false, isTestPlayer: false },
      { id: 'p3', joinOrder: 3, name: 'Cara', seatIndex: 2, connected: true, isHost: false, isTestPlayer: false },
    ],
    customArt: [],
    customArtCount: 0,
    maxPlayers: 5,
    minPlayers: 3,
    ...overrides,
  };
}

function buildControlledGame(
  hands: Record<string, Card[]>,
  extraDeck: Card[] = [],
  fifthCardLimit = 5,
  playerMeta?: Record<string, { name?: string; joinOrder?: number }>
): GameState {
  const names: Record<string, string> = { p1: 'Alice', p2: 'Bob', p3: 'Cara' };
  const players = Object.keys(hands).map((id, idx) => ({
    id,
    name: playerMeta?.[id]?.name ?? names[id] ?? id,
    joinOrder: playerMeta?.[id]?.joinOrder ?? idx + 1,
  }));
  const res = startNewGame({
    players,
    config: {
      ...DEFAULT_CONFIG_FOR_MODE.STANDARD,
      fifthCardLimit,
      timersEnabled: false,
      pauseOnAuctionResult: false,
    },
    deckOverride: [...extraDeck],
  });
  if (!res.ok) throw new Error(res.error);
  const state = res.state;
  state.players.forEach((p) => {
    p.hand = [...hands[p.id]];
  });
  state.deck = [...extraDeck];
  return state;
}

function mustApply(state: GameState, action: Parameters<typeof applyGameAction>[1]): GameState {
  const res = applyGameAction(state, action);
  if (!res.ok) throw new Error(`Expected ok, got error: ${res.error}`);
  return res.state;
}

function expectUnlocked(lockReason: string | null | undefined) {
  expect(Boolean(lockReason)).toBe(false);
}

function expectLocked(lockReason: string | null | undefined) {
  expect(typeof lockReason).toBe('string');
  expect((lockReason ?? '').trim().length).toBeGreaterThan(0);
}

describe('AUCTION_LABELS contract', () => {
  it('uses bold auction naming and loudTitle labels', () => {
    expect(AUCTION_LABELS.OPEN.name).toBe('Open Bid');
    expect(AUCTION_LABELS.OPEN.loudTitle).toBe('OPEN BID');

    expect(AUCTION_LABELS.HIDDEN.name).toBe('Blind Bid');
    expect(AUCTION_LABELS.HIDDEN.loudTitle).toBe('BLIND BID');

    expect(AUCTION_LABELS.ONCE_AROUND.name).toBe('Once Around');
    expect(AUCTION_LABELS.ONCE_AROUND.loudTitle).toBe('ONCE AROUND');

    expect(AUCTION_LABELS.FIXED_PRICE.name).toBe('Fixed Price');
    expect(AUCTION_LABELS.FIXED_PRICE.loudTitle).toBe('FIXED PRICE');

    expect(AUCTION_LABELS.DOUBLE.name).toBe('Double Auction');
    expect(AUCTION_LABELS.DOUBLE.loudTitle).toBe('DOUBLE AUCTION');
  });
});

describe('formatPlayerTag & sortPlayersAlphabetically', () => {
  it('formats player tags as "[joinOrder] Name"', () => {
    expect(formatPlayerTag({ joinOrder: 1, name: 'Howard' })).toBe('[1] Howard');
    expect(formatPlayerTag({ joinOrder: 2, name: 'Alex' })).toBe('[2] Alex');
    expect(formatPlayerTag({ joinOrder: 3, name: 'James' })).toBe('[3] James');
  });

  it('sorts players case-insensitively without mutating input', () => {
    const input = [
      { id: 'p1', joinOrder: 1, name: 'Howard' },
      { id: 'p2', joinOrder: 2, name: 'alex' },
      { id: 'p3', joinOrder: 3, name: 'James' },
      { id: 'p4', joinOrder: 4, name: 'bob' },
    ];
    const snapshot = [...input];
    const sorted = sortPlayersAlphabetically(input);

    expect(sorted.map((p) => p.id)).toEqual(['p2', 'p4', 'p1', 'p3']);
    expect(input).toEqual(snapshot);
  });

  it('handles weird symbols deterministically', () => {
    const input = [
      { id: 'p5', joinOrder: 5, name: 'Zed ★' },
      { id: 'p2', joinOrder: 2, name: 'Alex' },
      { id: 'p4', joinOrder: 4, name: 'maya_99' },
      { id: 'p1', joinOrder: 1, name: '!Zed' },
      { id: 'p3', joinOrder: 3, name: '#Ace' },
    ];
    const sorted = sortPlayersAlphabetically(input);

    expect(sorted.map((p) => p.name)).toEqual(['!Zed', '#Ace', 'Alex', 'maya_99', 'Zed ★']);
  });

  it('breaks identical-name ties by joinOrder', () => {
    const input = [
      { id: 'p5', joinOrder: 5, name: 'Alex' },
      { id: 'p1', joinOrder: 1, name: 'alex' },
      { id: 'p3', joinOrder: 3, name: 'Alex' },
    ];
    const sorted = sortPlayersAlphabetically(input);

    expect(sorted.map((p) => p.joinOrder)).toEqual([1, 3, 5]);
    expect(sorted.map((p) => p.id)).toEqual(['p1', 'p3', 'p5']);
  });
});

describe('deriveActionPrompt across all 10 stages', () => {
  it('1. HOST_SETUP (LOBBY) differentiates Host vs non-Host and spectator', () => {
    const lobby = createLobbyState();
    const room = makeRoomMeta();

    const hostView = sanitizeStateForViewer(lobby, 'p1');
    const hostPrompt = deriveActionPrompt(hostView, room, 'p1', true);
    expect(hostPrompt.stage).toBe('HOST_SETUP');
    expect(hostPrompt.season).toBe(1);
    expect(hostPrompt.hostOnly).toBe(true);
    expect(hostPrompt.canViewerAct).toBe(true);
    expectUnlocked(hostPrompt.lockReason);
    expect(hostPrompt.viewerBadge.trim().length).toBeGreaterThan(0);
    expect(hostPrompt.headline.trim().length).toBeGreaterThan(0);
    expect(hostPrompt.kicker.trim().length).toBeGreaterThan(0);
    expect(hostPrompt.detail.trim().length).toBeGreaterThan(0);
    expect(hostPrompt.pendingActors).toEqual([]);
    expect(hostPrompt.nextUp.trim().length).toBeGreaterThan(0);

    const guestView = sanitizeStateForViewer(lobby, 'p2');
    const guestPrompt = deriveActionPrompt(guestView, room, 'p2', false);
    expect(guestPrompt.stage).toBe('HOST_SETUP');
    expect(guestPrompt.hostOnly).toBe(true);
    expect(guestPrompt.canViewerAct).toBe(false);
    expectLocked(guestPrompt.lockReason);
    expect(guestPrompt.viewerBadge.trim().length).toBeGreaterThan(0);
    expect(guestPrompt.viewerBadge).not.toBe(hostPrompt.viewerBadge);
    expect(guestPrompt.headline.trim().length).toBeGreaterThan(0);

    const specView = sanitizeStateForViewer(lobby, null);
    const specPrompt = deriveActionPrompt(specView, room, null, false);
    expect(specPrompt.stage).toBe('HOST_SETUP');
    expect(specPrompt.canViewerAct).toBe(false);
    expectLocked(specPrompt.lockReason);
  });

  it('2. CHOOSE_CARD (AWAITING_CARD_PLAY) unlocks active turn player and locks waiting viewers', () => {
    const room = makeRoomMeta();
    const state = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });

    const p1Prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(p1Prompt.stage).toBe('CHOOSE_CARD');
    expect(p1Prompt.season).toBe(1);
    expect(p1Prompt.hostOnly).toBe(false);
    expect(p1Prompt.canViewerAct).toBe(true);
    expect(p1Prompt.actorPlayerIds).toEqual(['p1']);
    expect(p1Prompt.actorNames).toEqual(['Alice']);
    expect(p1Prompt.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: true },
    ]);
    expect(p1Prompt.nextUp.trim().length).toBeGreaterThan(0);
    expectUnlocked(p1Prompt.lockReason);
    expect(p1Prompt.viewerBadge.trim().length).toBeGreaterThan(0);
    expect(p1Prompt.headline.trim().length).toBeGreaterThan(0);

    const p2Prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(p2Prompt.stage).toBe('CHOOSE_CARD');
    expect(p2Prompt.canViewerAct).toBe(false);
    expect(p2Prompt.actorPlayerIds).toEqual(['p1']);
    expect(p2Prompt.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: false },
    ]);
    expect(p2Prompt.headline).toMatch(/\[1\] Alice/i);
    expect(p2Prompt.detail).toContain('[1] Alice');
    expect(p2Prompt.lockReason).toContain('[1] Alice');
    expect(p2Prompt.nextUp.trim().length).toBeGreaterThan(0);
    expectLocked(p2Prompt.lockReason);
    expect(p2Prompt.viewerBadge).not.toBe(p1Prompt.viewerBadge);

    // A host who is seated as a non-active player cannot act out of turn when hot-seat is off
    const waitingHostRoom = makeRoomMeta({ hostPlayerId: 'p2' });
    const waitingHostPrompt = deriveActionPrompt(
      sanitizeStateForViewer(state, 'p2'),
      waitingHostRoom,
      'p2',
      true
    );
    expect(waitingHostPrompt.canViewerAct).toBe(false);
    expectLocked(waitingHostPrompt.lockReason);

    const specPrompt = deriveActionPrompt(sanitizeStateForViewer(state, null), room, null, false);
    expect(specPrompt.canViewerAct).toBe(false);
    expectLocked(specPrompt.lockReason);
  });

  it('3. DOUBLE_PAIRING (AUCTION_DOUBLE_OFFER) tracks offerTurnPlayerId and loudStyleLabel', () => {
    const room = makeRoomMeta();
    let state = buildControlledGame({
      p1: [makeCard('d1', 'krypto', 'DOUBLE'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('k2', 'krypto', 'OPEN')],
      p3: [makeCard('x3', 'yoko', 'OPEN')],
    });
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' });

    const p1Prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(p1Prompt.stage).toBe('DOUBLE_PAIRING');
    expect(p1Prompt.hostOnly).toBe(false);
    expect(p1Prompt.canViewerAct).toBe(true);
    expect(p1Prompt.actorPlayerIds).toEqual(['p1']);
    expect(p1Prompt.actorNames).toEqual(['Alice']);
    expect(p1Prompt.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: true },
    ]);
    expect(p1Prompt.nextUp.trim().length).toBeGreaterThan(0);
    expectUnlocked(p1Prompt.lockReason);
    expect(p1Prompt.loudStyleLabel).toContain(AUCTION_LABELS.DOUBLE.loudTitle);
    expect(p1Prompt.headline.trim().length).toBeGreaterThan(0);

    const p2Waiting = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(p2Waiting.stage).toBe('DOUBLE_PAIRING');
    expect(p2Waiting.canViewerAct).toBe(false);
    expect(p2Waiting.actorPlayerIds).toEqual(['p1']);
    expect(p2Waiting.headline).toMatch(/\[1\] Alice/i);
    expect(p2Waiting.lockReason).toContain('[1] Alice');
    expectLocked(p2Waiting.lockReason);
    expect(p2Waiting.loudStyleLabel).toContain(AUCTION_LABELS.DOUBLE.loudTitle);

    // After p1 declines, offer rotates to p2
    state = mustApply(state, { type: 'DECLINE_DOUBLE_SECOND', playerId: 'p1' });
    const p2Active = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(p2Active.canViewerAct).toBe(true);
    expect(p2Active.actorPlayerIds).toEqual(['p2']);
    expect(p2Active.pendingActors).toEqual([
      { id: 'p2', joinOrder: 2, name: 'Bob', isViewer: true },
    ]);
    expect(p2Active.nextUp.trim().length).toBeGreaterThan(0);
    expectUnlocked(p2Active.lockReason);

    const p1Waiting = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(p1Waiting.canViewerAct).toBe(false);
    expect(p1Waiting.lockReason).toContain('[2] Bob');
    expectLocked(p1Waiting.lockReason);
  });

  it('4. BID_OPEN (AUCTION_OPEN) allows all players initially and locks current highest bidder', () => {
    const room = makeRoomMeta();
    let state = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });

    const initialP1 = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    const initialP2 = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    const initialSpec = deriveActionPrompt(sanitizeStateForViewer(state, null), room, null, false);

    expect(initialP1.stage).toBe('BID_OPEN');
    expect(initialP1.hostOnly).toBe(false);
    expect(initialP1.loudStyleLabel).toContain(AUCTION_LABELS.OPEN.loudTitle);
    expect(initialP1.actorPlayerIds).toEqual(['p1', 'p2', 'p3']);
    expect(initialP1.actorNames).toEqual(['Alice', 'Bob', 'Cara']);
    expect(initialP1.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: true },
      { id: 'p2', joinOrder: 2, name: 'Bob', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'Cara', isViewer: false },
    ]);
    expect(initialP1.nextUp.trim().length).toBeGreaterThan(0);
    expect(initialP1.nextUp).toContain('[2] Bob');
    expect(initialP1.canViewerAct).toBe(true);
    expect(initialP2.canViewerAct).toBe(true);
    expectUnlocked(initialP2.lockReason);
    expect(initialSpec.canViewerAct).toBe(false);
    expectLocked(initialSpec.lockReason);

    // After p2 bids, p2 holds highest bid and cannot outbid self or pass
    state = mustApply(state, { type: 'OPEN_BID', playerId: 'p2', amount: 10 });
    const afterBidP2 = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    const afterBidP3 = deriveActionPrompt(sanitizeStateForViewer(state, 'p3'), room, 'p3', false);
    const afterBidP1 = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);

    expect(afterBidP2.stage).toBe('BID_OPEN');
    expect(afterBidP2.canViewerAct).toBe(false);
    expect(afterBidP2.actorPlayerIds).not.toContain('p2');
    expect(afterBidP2.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'Cara', isViewer: false },
    ]);
    expectLocked(afterBidP2.lockReason);
    expect(afterBidP2.viewerBadge).not.toBe(afterBidP3.viewerBadge);

    expect(afterBidP3.canViewerAct).toBe(true);
    expect(afterBidP3.actorPlayerIds).toEqual(['p1', 'p3']);
    expectUnlocked(afterBidP3.lockReason);
    expect(afterBidP1.canViewerAct).toBe(true);
  });

  it('5. BID_ONCE_AROUND (AUCTION_ONCE_AROUND) tracks turnQueue order', () => {
    const room = makeRoomMeta();
    let state = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'ONCE_AROUND'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });

    const p2Prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(p2Prompt.stage).toBe('BID_ONCE_AROUND');
    expect(p2Prompt.hostOnly).toBe(false);
    expect(p2Prompt.canViewerAct).toBe(true);
    expect(p2Prompt.actorPlayerIds).toEqual(['p2']);
    expect(p2Prompt.actorNames).toEqual(['Bob']);
    expect(p2Prompt.pendingActors).toEqual([
      { id: 'p2', joinOrder: 2, name: 'Bob', isViewer: true },
    ]);
    expect(p2Prompt.nextUp.trim().length).toBeGreaterThan(0);
    expect(p2Prompt.nextUp).toMatch(/\[2\] Bob|\[3\] Cara/);
    expectUnlocked(p2Prompt.lockReason);
    expect(p2Prompt.loudStyleLabel).toContain(AUCTION_LABELS.ONCE_AROUND.loudTitle);
    expect(p2Prompt.headline.trim().length).toBeGreaterThan(0);

    const p1Prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(p1Prompt.stage).toBe('BID_ONCE_AROUND');
    expect(p1Prompt.canViewerAct).toBe(false);
    expect(p1Prompt.actorPlayerIds).toEqual(['p2']);
    expect(p1Prompt.headline).toMatch(/\[2\] Bob/i);
    expect(p1Prompt.lockReason).toContain('[2] Bob');
    expectLocked(p1Prompt.lockReason);
  });

  it('6. BID_BLIND (AUCTION_HIDDEN) unlocks unsubmitted players and locks submitted ones', () => {
    const room = makeRoomMeta();
    let state = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });

    const beforeP2 = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(beforeP2.stage).toBe('BID_BLIND');
    expect(beforeP2.hostOnly).toBe(false);
    expect(beforeP2.canViewerAct).toBe(true);
    expect(beforeP2.actorPlayerIds).toEqual(['p1', 'p2', 'p3']);
    expect(beforeP2.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: false },
      { id: 'p2', joinOrder: 2, name: 'Bob', isViewer: true },
      { id: 'p3', joinOrder: 3, name: 'Cara', isViewer: false },
    ]);
    expect(beforeP2.nextUp.trim().length).toBeGreaterThan(0);
    expect(beforeP2.nextUp).toContain('[2] Bob');
    expectUnlocked(beforeP2.lockReason);
    expect(beforeP2.loudStyleLabel).toContain(AUCTION_LABELS.HIDDEN.loudTitle);

    state = mustApply(state, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 15 });

    const afterP2 = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(afterP2.stage).toBe('BID_BLIND');
    expect(afterP2.canViewerAct).toBe(false);
    expect(afterP2.actorPlayerIds).not.toContain('p2');
    expect(afterP2.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'Cara', isViewer: false },
    ]);
    expect(afterP2.headline).toMatch(/\[1\] Alice/i);
    expect(afterP2.headline).toMatch(/\[3\] Cara/i);
    expectLocked(afterP2.lockReason);
    expect(afterP2.viewerBadge).not.toBe(beforeP2.viewerBadge);

    const afterP3 = deriveActionPrompt(sanitizeStateForViewer(state, 'p3'), room, 'p3', false);
    expect(afterP3.canViewerAct).toBe(true);
    expect(afterP3.actorPlayerIds).toEqual(['p1', 'p3']);
    expectUnlocked(afterP3.lockReason);
  });

  it('7. FIXED_SET_PRICE & 8. FIXED_OFFER (AUCTION_FIXED_PRICE) split auctioneer pricing and buyer offers', () => {
    const room = makeRoomMeta();
    let state = buildControlledGame({
      p1: [makeCard('c1', 'karl_gitter', 'FIXED_PRICE'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });

    // Stage 7: FIXED_SET_PRICE
    const setP1 = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(setP1.stage).toBe('FIXED_SET_PRICE');
    expect(setP1.hostOnly).toBe(false);
    expect(setP1.canViewerAct).toBe(true);
    expect(setP1.actorPlayerIds).toEqual(['p1']);
    expect(setP1.actorNames).toEqual(['Alice']);
    expect(setP1.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Alice', isViewer: true },
    ]);
    expect(setP1.nextUp.trim().length).toBeGreaterThan(0);
    expect(setP1.nextUp).toContain('[2] Bob');
    expectUnlocked(setP1.lockReason);
    expect(setP1.loudStyleLabel).toContain(AUCTION_LABELS.FIXED_PRICE.loudTitle);

    const setP2 = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(setP2.stage).toBe('FIXED_SET_PRICE');
    expect(setP2.canViewerAct).toBe(false);
    expect(setP2.actorPlayerIds).toEqual(['p1']);
    expect(setP2.headline).toMatch(/\[1\] Alice/i);
    expect(setP2.lockReason).toContain('[1] Alice');
    expectLocked(setP2.lockReason);
    expect(setP2.loudStyleLabel).toContain(AUCTION_LABELS.FIXED_PRICE.loudTitle);

    // Stage 8: FIXED_OFFER
    state = mustApply(state, { type: 'FIXED_SET_PRICE', playerId: 'p1', price: 20 });

    const offerP2 = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(offerP2.stage).toBe('FIXED_OFFER');
    expect(offerP2.hostOnly).toBe(false);
    expect(offerP2.canViewerAct).toBe(true);
    expect(offerP2.actorPlayerIds).toEqual(['p2']);
    expect(offerP2.actorNames).toEqual(['Bob']);
    expect(offerP2.pendingActors).toEqual([
      { id: 'p2', joinOrder: 2, name: 'Bob', isViewer: true },
    ]);
    expect(offerP2.nextUp.trim().length).toBeGreaterThan(0);
    expect(offerP2.nextUp).toMatch(/\[2\] Bob|\[3\] Cara/);
    expectUnlocked(offerP2.lockReason);
    expect(offerP2.loudStyleLabel).toContain(AUCTION_LABELS.FIXED_PRICE.loudTitle);

    const offerP1 = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(offerP1.stage).toBe('FIXED_OFFER');
    expect(offerP1.canViewerAct).toBe(false);
    expect(offerP1.actorPlayerIds).toEqual(['p2']);
    expect(offerP1.headline).toMatch(/\[2\] Bob/i);
    expect(offerP1.lockReason).toContain('[2] Bob');
    expectLocked(offerP1.lockReason);

    const offerP3 = deriveActionPrompt(sanitizeStateForViewer(state, 'p3'), room, 'p3', false);
    expect(offerP3.canViewerAct).toBe(false);
    expectLocked(offerP3.lockReason);
  });

  it('9. SEASON_END & 10. GAME_OVER handle Host-only season advance and final game over state', () => {
    const room = makeRoomMeta();
    const extraDeck: Card[] = Array.from({ length: 36 }, (_, i) =>
      makeCard(`deck-${i}`, 'lite_metal', 'OPEN')
    );

    let state = buildControlledGame(
      {
        p1: [makeCard('r1-1', 'lite_metal', 'OPEN'), makeCard('r1-2', 'lite_metal', 'OPEN')],
        p2: [makeCard('r1-3', 'lite_metal', 'OPEN'), makeCard('r1-4', 'lite_metal', 'OPEN')],
        p3: [makeCard('r1-5', 'lite_metal', 'OPEN')],
      },
      extraDeck,
      5
    );

    const playToRoundSummary = (current: GameState): GameState => {
      let s = current;
      while (s.phase === 'AWAITING_CARD_PLAY') {
        const pid = s.currentTurnPlayerId!;
        const card = s.players.find((p) => p.id === pid)!.hand[0];
        s = mustApply(s, { type: 'PLAY_CARD', playerId: pid, cardId: card.id });
        if (s.phase === 'AUCTION_OPEN') {
          s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
          s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
          s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });
        }
      }
      return s;
    };

    // Season 1 -> SEASON_END
    state = playToRoundSummary(state);
    expect(state.phase).toBe('ROUND_SUMMARY');

    const hostEndPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(hostEndPrompt.stage).toBe('SEASON_END');
    expect(hostEndPrompt.season).toBe(1);
    expect(hostEndPrompt.hostOnly).toBe(true);
    expect(hostEndPrompt.canViewerAct).toBe(true);
    expectUnlocked(hostEndPrompt.lockReason);
    expect(hostEndPrompt.viewerBadge.trim().length).toBeGreaterThan(0);
    expect(hostEndPrompt.headline.trim().length).toBeGreaterThan(0);
    expect(hostEndPrompt.pendingActors).toEqual([]);
    expect(hostEndPrompt.nextUp.trim().length).toBeGreaterThan(0);
    expect(hostEndPrompt.nextUp).toMatch(/Season 2|Host/i);

    const guestEndPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(guestEndPrompt.stage).toBe('SEASON_END');
    expect(guestEndPrompt.season).toBe(1);
    expect(guestEndPrompt.hostOnly).toBe(true);
    expect(guestEndPrompt.canViewerAct).toBe(false);
    expectLocked(guestEndPrompt.lockReason);
    expect(guestEndPrompt.viewerBadge).not.toBe(hostEndPrompt.viewerBadge);

    // Advance through Seasons 2, 3, 4 -> GAME_OVER
    for (let season = 2; season <= 4; season += 1) {
      state = mustApply(state, { type: 'ADVANCE_ROUND', playerId: 'p1' });
      expect(state.round).toBe(season);
      state = playToRoundSummary(state);
      expect(state.phase).toBe('ROUND_SUMMARY');
    }
    state = mustApply(state, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(state.phase).toBe('GAME_OVER');

    const guestOverPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(guestOverPrompt.stage).toBe('GAME_OVER');
    expect(guestOverPrompt.season).toBe(4);
    expect(guestOverPrompt.actorPlayerIds).toEqual([]);
    expect(guestOverPrompt.actorNames).toEqual(['Host']);
    expect(guestOverPrompt.canViewerAct).toBe(false);
    expectLocked(guestOverPrompt.lockReason);
    expect(guestOverPrompt.viewerBadge.trim().length).toBeGreaterThan(0);
    expect(guestOverPrompt.headline.trim().length).toBeGreaterThan(0);

    const specOverPrompt = deriveActionPrompt(sanitizeStateForViewer(state, null), room, null, false);
    expect(specOverPrompt.stage).toBe('GAME_OVER');
    expect(specOverPrompt.canViewerAct).toBe(false);
    expectLocked(specOverPrompt.lockReason);

    const hostOverPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(hostOverPrompt.stage).toBe('GAME_OVER');
    expect(hostOverPrompt.season).toBe(4);
    expect(hostOverPrompt.actorPlayerIds).toEqual([]);
    expect(hostOverPrompt.pendingActors).toEqual([]);
    expect(hostOverPrompt.nextUp.trim().length).toBeGreaterThan(0);
    expect(hostOverPrompt.viewerBadge.trim().length).toBeGreaterThan(0);
    expect(hostOverPrompt.headline.trim().length).toBeGreaterThan(0);
  });
});

describe('Non-alphabetical join order in BID_OPEN and BID_BLIND', () => {
  const playerMeta = {
    p1: { name: 'Howard', joinOrder: 1 },
    p2: { name: 'Alex', joinOrder: 2 },
    p3: { name: 'James', joinOrder: 3 },
  };

  function makeNonAlphaRoomMeta(): RoomMeta {
    return makeRoomMeta({
      players: [
        { id: 'p1', joinOrder: 1, name: 'Howard', seatIndex: 0, connected: true, isHost: true, isTestPlayer: false },
        { id: 'p2', joinOrder: 2, name: 'Alex', seatIndex: 1, connected: true, isHost: false, isTestPlayer: false },
        { id: 'p3', joinOrder: 3, name: 'James', seatIndex: 2, connected: true, isHost: false, isTestPlayer: false },
      ],
    });
  }

  it('orders BID_OPEN pendingActors alphabetically and preserves joinOrder after Alex acts', () => {
    const room = makeNonAlphaRoomMeta();
    let state = buildControlledGame(
      {
        p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
        p2: [makeCard('c2', 'yoko', 'OPEN')],
        p3: [makeCard('c3', 'krypto', 'OPEN')],
      },
      [],
      5,
      playerMeta
    );
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });

    const expectedAllForP1: PendingActor[] = [
      { id: 'p2', joinOrder: 2, name: 'Alex', isViewer: false },
      { id: 'p1', joinOrder: 1, name: 'Howard', isViewer: true },
      { id: 'p3', joinOrder: 3, name: 'James', isViewer: false },
    ];

    const howardPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(howardPrompt.stage).toBe('BID_OPEN');
    expect(howardPrompt.pendingActors).toEqual(expectedAllForP1);
    expect(howardPrompt.actorPlayerIds).toEqual(['p2', 'p1', 'p3']);
    expect(howardPrompt.actorNames).toEqual(howardPrompt.pendingActors.map((a) => a.name));
    expect(howardPrompt.nextUp).toContain('[2] Alex');

    const alexPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(alexPrompt.pendingActors).toEqual([
      { id: 'p2', joinOrder: 2, name: 'Alex', isViewer: true },
      { id: 'p1', joinOrder: 1, name: 'Howard', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'James', isViewer: false },
    ]);

    const specPrompt = deriveActionPrompt(sanitizeStateForViewer(state, null), room, null, false);
    expect(specPrompt.pendingActors.every((a) => a.isViewer === false)).toBe(true);

    // Once Alex passes, Howard (#1) and James (#3) remain with original joinOrder preserved
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p2' });
    const afterAlexHoward = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(afterAlexHoward.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Howard', isViewer: true },
      { id: 'p3', joinOrder: 3, name: 'James', isViewer: false },
    ]);
    expect(afterAlexHoward.actorPlayerIds).toEqual(['p1', 'p3']);
    expect(afterAlexHoward.actorNames).toEqual(afterAlexHoward.pendingActors.map((a) => a.name));
  });

  it('orders BID_BLIND pendingActors alphabetically and preserves joinOrder after Alex locks bid', () => {
    const room = makeNonAlphaRoomMeta();
    let state = buildControlledGame(
      {
        p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'yoko', 'OPEN')],
        p2: [makeCard('c2', 'yoko', 'OPEN')],
        p3: [makeCard('c3', 'krypto', 'OPEN')],
      },
      [],
      5,
      playerMeta
    );
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });

    const jamesPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p3'), room, 'p3', false);
    expect(jamesPrompt.stage).toBe('BID_BLIND');
    expect(jamesPrompt.pendingActors).toEqual([
      { id: 'p2', joinOrder: 2, name: 'Alex', isViewer: false },
      { id: 'p1', joinOrder: 1, name: 'Howard', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'James', isViewer: true },
    ]);
    expect(jamesPrompt.actorPlayerIds).toEqual(['p2', 'p1', 'p3']);
    expect(jamesPrompt.actorNames).toEqual(jamesPrompt.pendingActors.map((a) => a.name));
    expect(jamesPrompt.nextUp).toContain('[2] Alex');

    // Once Alex locks blind bid, Howard (#1) and James (#3) remain with original joinOrder preserved
    state = mustApply(state, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 12 });
    const afterAlexJames = deriveActionPrompt(sanitizeStateForViewer(state, 'p3'), room, 'p3', false);
    expect(afterAlexJames.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Howard', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'James', isViewer: true },
    ]);
    expect(afterAlexJames.actorPlayerIds).toEqual(['p1', 'p3']);
    expect(afterAlexJames.actorNames).toEqual(afterAlexJames.pendingActors.map((a) => a.name));

    const afterAlexLocked = deriveActionPrompt(sanitizeStateForViewer(state, 'p2'), room, 'p2', false);
    expect(afterAlexLocked.canViewerAct).toBe(false);
    expect(afterAlexLocked.pendingActors).toEqual([
      { id: 'p1', joinOrder: 1, name: 'Howard', isViewer: false },
      { id: 'p3', joinOrder: 3, name: 'James', isViewer: false },
    ]);
  });

  it('wraps clockwise nextUp card picker from last seat back to joinOrder 1', () => {
    const room = makeNonAlphaRoomMeta();
    let state = buildControlledGame(
      {
        p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c1b', 'yoko', 'OPEN')],
        p2: [makeCard('c2', 'yoko', 'OPEN'), makeCard('c2b', 'krypto', 'OPEN')],
        p3: [makeCard('c3', 'krypto', 'OPEN'), makeCard('c3b', 'yoko', 'OPEN')],
      },
      [],
      5,
      playerMeta
    );
    // Advance turn clockwise: p1 -> p2 -> p3
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p1' });
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p2' });
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p3' });

    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p2', cardId: 'c2' });
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p1' });
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p2' });
    state = mustApply(state, { type: 'OPEN_PASS', playerId: 'p3' });

    // Now p3 (James) plays a card; clockwise next card picker wraps around to p1 ([1] Howard)
    state = mustApply(state, { type: 'PLAY_CARD', playerId: 'p3', cardId: 'c3' });
    const wrapPrompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p3'), room, 'p3', false);
    expect(wrapPrompt.stage).toBe('BID_OPEN');
    expect(wrapPrompt.nextUp).toContain('[1] Howard');
  });

  it('shows paused prompt even when paused during an active BEAT announcement', () => {
    const room = makeRoomMeta();
    const state = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    state.activeTimer = {
      id: 99,
      kind: 'BEAT',
      label: 'Test Beat',
      durationMs: 3000,
      startedAt: 1000,
      endsAt: 4000,
      paused: true,
      pausedRemainingMs: 2000,
    };
    state.announcement = {
      seq: 1,
      kind: 'BID_WINNER',
      season: 1,
      kicker: 'RESULT',
      title: 'SOLD!',
      subtitle: 'Details',
    };
    const prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(prompt.headline).toContain('PAUSED');
    expect(prompt.stage).toBe('ANNOUNCING');
  });

  it('includes current seat in getNextClockwisePlayer fallback when only that seat has cards', () => {
    const room = makeRoomMeta();
    const state = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c2', 'yoko', 'OPEN')],
      p2: [],
      p3: [],
    });
    const prompt = deriveActionPrompt(sanitizeStateForViewer(state, 'p1'), room, 'p1', true);
    expect(prompt.stage).toBe('CHOOSE_CARD');
    expect(prompt.nextUp).toContain('[1] Alice');
  });
});
