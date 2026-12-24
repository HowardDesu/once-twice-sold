import { describe, expect, it } from 'vitest';
import { chooseBotAction, getPendingBotPlayerId } from '../botAI';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { applyGameAction, createLobbyState, startNewGame } from '../engine';
import { ArtistId, AuctionType, Card, GameAction, GameState } from '../types';

function makeCard(id: string, artist: ArtistId, auctionType: AuctionType): Card {
  return { id, artist, auctionType, title: `${artist}-${id}`, artSeed: 1 };
}

function makeSeqRng(values: number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx += 1;
    return val;
  };
}

function buildControlledGame(
  hands: Record<string, Card[]>,
  options?: { timersEnabled?: boolean; fifthCardLimit?: number }
): GameState {
  const players = Object.keys(hands).map((id, i) => ({ id, name: `Bot${i + 1}`, isTestPlayer: true }));
  const res = startNewGame({
    players,
    config: {
      ...DEFAULT_CONFIG_FOR_MODE.STANDARD,
      fifthCardLimit: options?.fifthCardLimit ?? 5,
      timersEnabled: options?.timersEnabled ?? false,
      pauseOnAuctionResult: false,
    },
    deckOverride: [],
  });
  if (!res.ok) throw new Error(res.error);
  const state = res.state;
  state.players.forEach((p) => {
    p.hand = [...hands[p.id]];
  });
  state.deck = [];
  return state;
}

function mustApply(state: GameState, action: GameAction): GameState {
  const res = applyGameAction(state, action);
  if (!res.ok) throw new Error(`Expected ok for ${action.type}, got error: ${res.error}`);
  return res.state;
}

describe('botAI', () => {
  it('returns null during BEAT timer and in non-playable phases', () => {
    const beatState = buildControlledGame(
      {
        p1: [makeCard('c1', 'yoko', 'OPEN')],
        p2: [makeCard('c2', 'krypto', 'OPEN')],
        p3: [makeCard('c3', 'lite_metal', 'OPEN')],
      },
      { timersEnabled: true }
    );
    expect(beatState.activeTimer?.kind).toBe('BEAT');
    expect(getPendingBotPlayerId(beatState, new Set(['p1', 'p2', 'p3']))).toBeNull();
    expect(chooseBotAction(beatState, 'p1', () => 0.5)).toBeNull();

    const lobby = createLobbyState();
    expect(chooseBotAction(lobby, 'p1', () => 0.5)).toBeNull();
    expect(getPendingBotPlayerId(lobby, new Set(['p1']))).toBeNull();

    const roundEndState = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'krypto', 'OPEN')],
      p3: [makeCard('c3', 'lite_metal', 'OPEN')],
    });
    roundEndState.roundArtistCounts.yoko = 4;
    const summaryState = mustApply(roundEndState, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(summaryState.phase).toBe('ROUND_SUMMARY');
    expect(chooseBotAction(summaryState, 'p1', () => 0.5)).toBeNull();
    expect(getPendingBotPlayerId(summaryState, new Set(['p1', 'p2', 'p3']))).toBeNull();

    summaryState.round = 4;
    const gameOverState = mustApply(summaryState, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(gameOverState.phase).toBe('GAME_OVER');
    expect(chooseBotAction(gameOverState, 'p1', () => 0.5)).toBeNull();
    expect(getPendingBotPlayerId(gameOverState, new Set(['p1', 'p2', 'p3']))).toBeNull();
  });

  it('plays a valid card in AWAITING_CARD_PLAY and returns null for non-turn player', () => {
    const state = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'OPEN'), makeCard('c2', 'krypto', 'FIXED_PRICE')],
      p2: [makeCard('c3', 'lite_metal', 'OPEN')],
      p3: [makeCard('c4', 'karl_gitter', 'HIDDEN')],
    });
    expect(getPendingBotPlayerId(state, new Set(['p2', 'p3']))).toBeNull();
    expect(getPendingBotPlayerId(state, new Set(['p1', 'p2']))).toBe('p1');
    expect(chooseBotAction(state, 'p2', () => 0.2)).toBeNull();

    const action = chooseBotAction(state, 'p1', () => 0.9);
    expect(action).toEqual({ type: 'PLAY_CARD', playerId: 'p1', cardId: 'c2' });
    const next = applyGameAction(state, action!);
    expect(next.ok).toBe(true);
  });

  it('handles AUCTION_DOUBLE_OFFER pairing and declining validly', () => {
    const base = buildControlledGame({
      p1: [makeCard('d1', 'yoko', 'DOUBLE'), makeCard('y1', 'yoko', 'OPEN')],
      p2: [makeCard('y2', 'yoko', 'DOUBLE'), makeCard('k1', 'krypto', 'OPEN')],
      p3: [makeCard('y3', 'yoko', 'FIXED_PRICE')],
    });

    const offerState = mustApply(base, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' });
    expect(offerState.phase).toBe('AUCTION_DOUBLE_OFFER');
    expect(getPendingBotPlayerId(offerState, new Set(['p1', 'p2', 'p3']))).toBe('p1');
    expect(chooseBotAction(offerState, 'p2', () => 0.1)).toBeNull();

    // rng < 0.55 pairs the eligible non-Double card
    const pairAction = chooseBotAction(offerState, 'p1', () => 0.1);
    expect(pairAction).toEqual({ type: 'OFFER_DOUBLE_SECOND', playerId: 'p1', cardId: 'y1' });
    const paired = applyGameAction(offerState, pairAction!);
    expect(paired.ok).toBe(true);
    if (paired.ok) {
      expect(paired.state.phase).toBe('AUCTION_OPEN');
    }

    // rng >= 0.55 declines
    const declineAction = chooseBotAction(offerState, 'p1', () => 0.8);
    expect(declineAction).toEqual({ type: 'DECLINE_DOUBLE_SECOND', playerId: 'p1' });
    const afterDecline = mustApply(offerState, declineAction!);
    // p2 only has a Double Yoko card (ineligible), so p2 must decline even with rng = 0.0
    expect(getPendingBotPlayerId(afterDecline, new Set(['p2']))).toBe('p2');
    const p2Action = chooseBotAction(afterDecline, 'p2', () => 0.0);
    expect(p2Action).toEqual({ type: 'DECLINE_DOUBLE_SECOND', playerId: 'p2' });
    const p2Res = applyGameAction(afterDecline, p2Action!);
    expect(p2Res.ok).toBe(true);
  });

  it('handles AUCTION_OPEN bidding, passing, and zero-cash safety', () => {
    const base = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'krypto', 'OPEN')],
      p3: [makeCard('c3', 'lite_metal', 'OPEN')],
    });
    const openState = mustApply(base, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(openState.phase).toBe('AUCTION_OPEN');

    const botSet = new Set(['p2', 'p3']);
    expect(getPendingBotPlayerId(openState, botSet)).toBe('p2');

    // Bid
    const bidAction = chooseBotAction(openState, 'p2', () => 0.9);
    expect(bidAction?.type).toBe('OPEN_BID');
    const afterBid = mustApply(openState, bidAction!);
    expect(afterBid.auction?.kind === 'OPEN' && afterBid.auction.highestBidderId).toBe('p2');
    // Highest bidder cannot act
    expect(chooseBotAction(afterBid, 'p2', () => 0.5)).toBeNull();
    expect(getPendingBotPlayerId(afterBid, botSet)).toBe('p3');

    // Zero-cash player safely passes
    afterBid.players.find((p) => p.id === 'p3')!.cash = 0;
    const passAction = chooseBotAction(afterBid, 'p3', () => 0.9);
    expect(passAction).toEqual({ type: 'OPEN_PASS', playerId: 'p3' });
    const afterPass = applyGameAction(afterBid, passAction!);
    expect(afterPass.ok).toBe(true);
  });

  it('handles AUCTION_ONCE_AROUND bidding and passing', () => {
    const base = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'ONCE_AROUND')],
      p2: [makeCard('c2', 'krypto', 'OPEN')],
      p3: [makeCard('c3', 'lite_metal', 'OPEN')],
    });
    const onceState = mustApply(base, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(onceState.phase).toBe('AUCTION_ONCE_AROUND');
    expect(getPendingBotPlayerId(onceState, new Set(['p1', 'p2', 'p3']))).toBe('p2');
    expect(chooseBotAction(onceState, 'p1', () => 0.5)).toBeNull();

    const p2Bid = chooseBotAction(onceState, 'p2', () => 0.8);
    expect(p2Bid?.type).toBe('ONCE_BID');
    const afterP2 = mustApply(onceState, p2Bid!);

    afterP2.players.find((p) => p.id === 'p3')!.cash = 0;
    expect(getPendingBotPlayerId(afterP2, new Set(['p1', 'p2', 'p3']))).toBe('p3');
    const p3Pass = chooseBotAction(afterP2, 'p3', () => 0.5);
    expect(p3Pass).toEqual({ type: 'ONCE_PASS', playerId: 'p3' });
    const afterP3 = mustApply(afterP2, p3Pass!);

    expect(getPendingBotPlayerId(afterP3, new Set(['p1', 'p2', 'p3']))).toBe('p1');
    const p1Action = chooseBotAction(afterP3, 'p1', () => 0.4);
    expect(p1Action).not.toBeNull();
    const res = applyGameAction(afterP3, p1Action!);
    expect(res.ok).toBe(true);
  });

  it('handles AUCTION_HIDDEN secret bids and tie rebid', () => {
    const base = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'HIDDEN')],
      p2: [makeCard('c2', 'krypto', 'OPEN')],
      p3: [makeCard('c3', 'lite_metal', 'OPEN')],
    });
    const hiddenState = mustApply(base, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(hiddenState.phase).toBe('AUCTION_HIDDEN');

    const bots = new Set(['p1', 'p2', 'p3']);
    const p1Id = getPendingBotPlayerId(hiddenState, bots);
    expect(p1Id).toBe('p1');
    const p1Bid = chooseBotAction(hiddenState, 'p1', () => 0.5);
    expect(p1Bid?.type).toBe('HIDDEN_SUBMIT_BID');
    const afterP1 = mustApply(hiddenState, p1Bid!);
    // Already submitted -> null
    expect(chooseBotAction(afterP1, 'p1', () => 0.5)).toBeNull();
    expect(getPendingBotPlayerId(afterP1, bots)).toBe('p2');

    // Force a tie between p2 and p3 at $10 to test rebid
    let tieState = mustApply(hiddenState, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 1 });
    tieState = mustApply(tieState, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 10 });
    tieState = mustApply(tieState, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 10 });
    expect(tieState.phase).toBe('AUCTION_HIDDEN');
    expect(tieState.auction?.kind === 'HIDDEN' && Boolean(tieState.auction.rebid)).toBe(true);

    // Non-tied player p1 cannot act
    expect(chooseBotAction(tieState, 'p1', () => 0.9)).toBeNull();
    expect(getPendingBotPlayerId(tieState, new Set(['p1']))).toBeNull();
    expect(getPendingBotPlayerId(tieState, bots)).toBe('p2');

    // Tied player p2 rebids when valuation covers next bid
    tieState.marketValues.yoko = [30, 0, 0, 0];
    const rebidAction = chooseBotAction(tieState, 'p2', makeSeqRng([0.5, 0.9, 0.1]));
    expect(rebidAction?.type).toBe('HIDDEN_REBID');
    const afterRebid = mustApply(tieState, rebidAction!);
    expect(chooseBotAction(afterRebid, 'p2', () => 0.5)).toBeNull();
    expect(getPendingBotPlayerId(afterRebid, bots)).toBe('p3');

    // Tied player p3 passes when broke
    afterRebid.players.find((p) => p.id === 'p3')!.cash = 0;
    const rebidPass = chooseBotAction(afterRebid, 'p3', () => 0.5);
    expect(rebidPass).toEqual({ type: 'HIDDEN_REBID_PASS', playerId: 'p3' });
    const settled = applyGameAction(afterRebid, rebidPass!);
    expect(settled.ok).toBe(true);
    if (settled.ok) {
      expect(settled.state.lastAuctionResult?.winnerId).toBe('p2');
    }
  });

  it('handles AUCTION_FIXED_PRICE SET_PRICE (including $0 cash) and OFFER_AROUND', () => {
    const base = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'FIXED_PRICE')],
      p2: [makeCard('c2', 'krypto', 'OPEN')],
      p3: [makeCard('c3', 'lite_metal', 'OPEN')],
    });
    const fixedState = mustApply(base, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(fixedState.phase).toBe('AUCTION_FIXED_PRICE');
    expect(getPendingBotPlayerId(fixedState, new Set(['p1', 'p2', 'p3']))).toBe('p1');
    expect(chooseBotAction(fixedState, 'p2', () => 0.5)).toBeNull();

    // $0 cash auctioneer sets price $0 validly
    const brokeFixed = structuredClone(fixedState);
    brokeFixed.players.find((p) => p.id === 'p1')!.cash = 0;
    const zeroPriceAction = chooseBotAction(brokeFixed, 'p1', () => 0.5);
    expect(zeroPriceAction).toEqual({ type: 'FIXED_SET_PRICE', playerId: 'p1', price: 0 });
    expect(applyGameAction(brokeFixed, zeroPriceAction!).ok).toBe(true);

    // Normal auctioneer sets positive price
    const setPrice = chooseBotAction(fixedState, 'p1', () => 0.5);
    expect(setPrice?.type).toBe('FIXED_SET_PRICE');
    const offerAround = mustApply(fixedState, setPrice!);
    expect(getPendingBotPlayerId(offerAround, new Set(['p1', 'p2', 'p3']))).toBe('p2');

    // Offer affordable -> BUY
    offerAround.marketValues.yoko = [30, 0, 0, 0];
    const buyAction = chooseBotAction(offerAround, 'p2', () => 0.9);
    expect(buyAction).toEqual({ type: 'FIXED_BUY', playerId: 'p2' });
    expect(applyGameAction(offerAround, buyAction!).ok).toBe(true);

    // Offer too expensive -> PASS
    offerAround.players.find((p) => p.id === 'p2')!.cash = 0;
    const passAction = chooseBotAction(offerAround, 'p2', () => 0.5);
    expect(passAction).toEqual({ type: 'FIXED_PASS', playerId: 'p2' });
    expect(applyGameAction(offerAround, passAction!).ok).toBe(true);
  });

  it('plays a full game loop with all bots using engine-accepted actions', () => {
    const startRes = startNewGame({
      players: [
        { id: 'b1', name: 'Bot 1', isTestPlayer: true },
        { id: 'b2', name: 'Bot 2', isTestPlayer: true },
        { id: 'b3', name: 'Bot 3', isTestPlayer: true },
      ],
      config: {
        ...DEFAULT_CONFIG_FOR_MODE.STANDARD,
        timersEnabled: false,
        pauseOnAuctionResult: false,
      },
      rng: makeSeqRng([0.13, 0.71, 0.37, 0.89, 0.53, 0.29]),
    });
    if (!startRes.ok) throw new Error(startRes.error);

    let state = startRes.state;
    const botIds = new Set(['b1', 'b2', 'b3']);
    const rng = makeSeqRng([0.17, 0.43, 0.67, 0.91, 0.05, 0.58, 0.31, 0.79]);

    for (let step = 0; step < 500 && state.phase !== 'GAME_OVER'; step++) {
      if (state.phase === 'ROUND_SUMMARY') {
        state = mustApply(state, { type: 'ADVANCE_ROUND', playerId: 'b1' });
        continue;
      }
      const actorId = getPendingBotPlayerId(state, botIds);
      expect(actorId).not.toBeNull();
      const action = chooseBotAction(state, actorId!, rng);
      expect(action).not.toBeNull();
      state = mustApply(state, action!);
    }

    expect(state.phase).toBe('GAME_OVER');
    expect(state.roundSummaries.length).toBe(4);
  });

  it('prefers non-DOUBLE cards over unpaired solo DOUBLE cards', () => {
    const state = buildControlledGame({
      p1: [makeCard('d1', 'yoko', 'DOUBLE'), makeCard('o1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'lite_metal', 'OPEN')],
      p3: [makeCard('c3', 'karl_gitter', 'OPEN')],
    });
    // Even with rng=0 pointing at index 0 (the solo DOUBLE), bot picks o1
    const action = chooseBotAction(state, 'p1', () => 0.0);
    expect(action).toEqual({ type: 'PLAY_CARD', playerId: 'p1', cardId: 'o1' });
  });

  it('heavily discounts unplayed 0-card artists late in Season 4', () => {
    const state = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'krypto', 'OPEN')],
      p3: [makeCard('c3', 'lite_metal', 'OPEN')],
    });
    state.round = 4;
    state.marketValues.yoko = [30, 30, 30, 0];
    state.roundArtistCounts = {
      lite_metal: 3,
      yoko: 0,
      christin_p: 2,
      karl_gitter: 2,
      krypto: 0,
    };
    const openState = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    // Now yoko count is 1; revert to 0 in a synthetic state to verify dead unplayed valuation
    if (openState.auction?.kind === 'OPEN') {
      openState.roundArtistCounts.yoko = 0;
      openState.auction.currentBid = 25;
    }
    const action = chooseBotAction(openState, 'p2', () => 0.5);
    expect(action).toEqual({ type: 'OPEN_PASS', playerId: 'p2' });
  });

  it('allows +$1 step when right below cash cap in OPEN auction', () => {
    const state = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    state.players[1].cash = 11;
    const openState = mustApply(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    if (openState.auction?.kind === 'OPEN') {
      openState.auction.currentBid = 10;
    }
    const action = chooseBotAction(openState, 'p2', () => 0.9);
    expect(action).toEqual({ type: 'OPEN_BID', playerId: 'p2', amount: 11 });
  });
});
