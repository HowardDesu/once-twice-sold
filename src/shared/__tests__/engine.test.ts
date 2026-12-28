import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { generateDeck } from '../deck';
import {
  OPEN_GAVEL_COOLDOWN_MS,
  applyGameAction,
  getCurrentArtistPayout,
  getDealCountForRound,
  sanitizeStateForViewer,
  sortPlayersByRevealedBid,
  startNewGame,
  togglePauseTimer,
} from '../engine';
import { ArtistId, AuctionType, Card, GameState } from '../types';

function makeCard(id: string, artist: ArtistId, auctionType: AuctionType): Card {
  return { id, artist, auctionType, title: `${artist}-${id}`, artSeed: 1 };
}

function makeThreePlayers() {
  return [
    { id: 'p1', name: 'Alice' },
    { id: 'p2', name: 'Bob' },
    { id: 'p3', name: 'Cara' },
  ];
}

function buildControlledGame(
  hands: Record<string, Card[]>,
  extraDeck: Card[] = [],
  fifthCardLimit = 5
): GameState {
  const players = Object.keys(hands).map((id, i) => ({ id, name: `P${i + 1}` }));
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

describe('Deck & Deal Schedule', () => {
  it('generates exact 70 cards with 12/13/14/15/16 per artist', () => {
    const deck = generateDeck({ shuffle: false });
    expect(deck.length).toBe(70);
    const counts: Record<string, number> = {};
    for (const c of deck) {
      counts[c.artist] = (counts[c.artist] ?? 0) + 1;
    }
    expect(counts).toEqual({
      lite_metal: 12,
      yoko: 13,
      christin_p: 14,
      karl_gitter: 15,
      krypto: 16,
    });
  });

  it('generates 140 cards with deckMultiplier=2', () => {
    expect(generateDeck({ deckMultiplier: 2, shuffle: false }).length).toBe(140);
  });

  it('follows exact Standard 3-5 player deal schedules', () => {
    expect([1, 2, 3, 4].map((r) => getDealCountForRound(3, r, 1))).toEqual([10, 6, 6, 0]);
    expect([1, 2, 3, 4].map((r) => getDealCountForRound(4, r, 1))).toEqual([9, 4, 4, 0]);
    expect([1, 2, 3, 4].map((r) => getDealCountForRound(5, r, 1))).toEqual([8, 3, 3, 0]);
  });

  it('enforces player count bounds per mode', () => {
    const tooFew = startNewGame({
      players: [
        { id: 'p1', name: 'A' },
        { id: 'p2', name: 'B' },
      ],
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: false },
    });
    expect(tooFew.ok).toBe(false);

    const sixStandard = startNewGame({
      players: Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: false },
    });
    expect(sixStandard.ok).toBe(false);

    const sixExpansion = startNewGame({
      players: Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
      config: DEFAULT_CONFIG_FOR_MODE.EXPANSION,
    });
    expect(sixExpansion.ok).toBe(true);
    if (sixExpansion.ok) {
      expect(sixExpansion.state.deck.length).toBe(140 - 60);
    }
  });
});

describe('Open Auction', () => {
  it('allows outbidding, passing reset, and pays auctioneer', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c1b', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(s.phase).toBe('AUCTION_OPEN');

    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p2', amount: 15 });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });
    // p3 can re-enter after p1 outbids
    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p1', amount: 20 });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p3', amount: 25 });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });

    expect(s.phase).toBe('AWAITING_CARD_PLAY');
    expect(s.currentTurnPlayerId).toBe('p2');
    expect(s.players[0].cash).toBe(125); // auctioneer paid
    expect(s.players[2].cash).toBe(75); // winner paid
    expect(s.players[2].roundPaintings.map((c) => c.id)).toEqual(['c1']);
  });

  it('rejects bid exceeding cash', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c1b', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    const bad = applyGameAction(s, { type: 'OPEN_BID', playerId: 'p2', amount: 101 });
    expect(bad.ok).toBe(false);
  });

  it('awards free card to auctioneer when all pass at $0', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c1b', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });
    expect(s.players[0].roundPaintings.map((c) => c.id)).toEqual(['c1']);
    expect(s.players[0].cash).toBe(100);
  });
});

describe('Once Around Auction', () => {
  it('proceeds clockwise ending with auctioneer paying bank if self-winning', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'yoko', 'ONCE_AROUND'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(applyGameAction(s, { type: 'ONCE_BID', playerId: 'p1', amount: 5 }).ok).toBe(false);
    s = mustApply(s, { type: 'ONCE_BID', playerId: 'p2', amount: 10 });
    s = mustApply(s, { type: 'ONCE_PASS', playerId: 'p3' });
    s = mustApply(s, { type: 'ONCE_BID', playerId: 'p1', amount: 12 });

    expect(s.players[0].cash).toBe(88); // paid to bank
    expect(s.players[0].roundPaintings.map((c) => c.id)).toEqual(['c1']);
    expect(s.currentTurnPlayerId).toBe('p2');
  });
});

describe('Sealed Bid (Hidden) Auction', () => {
  it('breaks ties in favor of auctioneer or closest clockwise and sanitizes bids', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 25 });
    const p3View = sanitizeStateForViewer(s, 'p3');
    expect(p3View.auction?.kind).toBe('HIDDEN');
    if (p3View.auction?.kind === 'HIDDEN') {
      expect(p3View.auction.mySubmittedBid).toBeNull();
      expect(p3View.auction.submittedPlayerIds).toEqual(['p2']);
    }

    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 25 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 10 });
    // Triggers Blind Bid tie rebid starting at $26 between p2 and p3
    expect(s.phase).toBe('AUCTION_HIDDEN');
    expect(s.auction?.kind).toBe('HIDDEN');
    if (s.auction?.kind === 'HIDDEN') {
      expect(s.auction.rebid?.minBid).toBe(26);
      expect(s.auction.rebid?.tiedPlayerIds).toEqual(['p2', 'p3']);
    }
    // Non-tied p1 cannot rebid
    expect(applyGameAction(s, { type: 'HIDDEN_REBID', playerId: 'p1', amount: 26 }).ok).toBe(false);
    // Must bid at least $26
    expect(applyGameAction(s, { type: 'HIDDEN_REBID', playerId: 'p2', amount: 25 }).ok).toBe(false);

    s.config.pauseOnAuctionResult = true;
    s = mustApply(s, { type: 'HIDDEN_REBID', playerId: 'p2', amount: 28 });
    s = mustApply(s, { type: 'HIDDEN_REBID', playerId: 'p3', amount: 32 });
    s = mustApply(s, { type: 'HIDDEN_REBID_PASS', playerId: 'p2' });
    expect(s.lastAuctionResult?.winnerId).toBe('p3');
    expect(s.lastAuctionResult?.price).toBe(32);
    expect(s.lastAuctionResult?.wasTieRebid).toBe(true);
    expect(s.lastAuctionResult?.hiddenBidsRevealed).toEqual({ p3: 32, p2: 28 });
    expect(s.announcement?.kind).toBe('BID_WINNER');
    const bidList = s.announcement?.subtitle?.match(/\s\[(\[\d+\].+)\]$/)?.[1];
    expect(bidList).toBe('[3] P3: $32, [2] P2: $28');
    expect(s.players[2].cash).toBe(68);
    expect(s.players[0].cash).toBe(132);
  });

  it('awards Blind Bid tie to seller first under official rules (and closest clockwise if seller not tied)', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 30 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 10 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 30 });

    // Official Modern Art rules: seller p1 wins ties first
    expect(s.auction?.kind).toBe('HIDDEN');
    if (s.auction?.kind === 'HIDDEN') {
      expect(s.auction.rebid?.tiedPlayerIds).toEqual(['p1', 'p2']);
    }

    s = mustApply(s, { type: 'HIDDEN_REBID_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'HIDDEN_REBID_PASS', playerId: 'p2' });
    expect(s.lastAuctionResult?.winnerId).toBe('p1');
    expect(s.lastAuctionResult?.price).toBe(30);
    expect(s.lastAuctionResult?.paidToBank).toBe(true);
    expect(s.players[0].cash).toBe(70); // seller p1 pays $30 to Bank
    expect(s.players[1].cash).toBe(100);
  });

  it('awards non-seller Blind Bid tie to closest clockwise left of seller when all tied players pass', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 25 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 25 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 10 });

    expect(s.auction?.kind === 'HIDDEN' && s.auction.rebid?.tiedPlayerIds).toEqual(['p2', 'p3']);
    s = mustApply(s, { type: 'HIDDEN_REBID_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'HIDDEN_REBID_PASS', playerId: 'p3' });
    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.lastAuctionResult?.price).toBe(25);
    expect(s.lastAuctionResult?.wasTieRebid).toBe(true);
    expect(s.lastAuctionResult?.hiddenBidsRevealed).toEqual({ p2: 25, p3: 25 });
    expect(s.players[1].cash).toBe(75);
    expect(s.players[0].cash).toBe(125);
  });

  it('skips rebid when all tied players are already all-in at max cash', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s.players[1].cash = 20;
    s.players[2].cash = 20;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 20 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 20 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 5 });
    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.lastAuctionResult?.price).toBe(20);
  });
});

describe('Fixed Price Auction', () => {
  it('forces auctioneer to buy from bank if everyone passes', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'karl_gitter', 'FIXED_PRICE'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'FIXED_SET_PRICE', playerId: 'p1', price: 18 });
    s = mustApply(s, { type: 'FIXED_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'FIXED_PASS', playerId: 'p3' });
    expect(s.players[0].cash).toBe(82);
    expect(s.players[0].roundPaintings.map((c) => c.id)).toEqual(['c1']);
    expect(s.currentTurnPlayerId).toBe('p2');
  });

  it('first buyer clockwise pays auctioneer immediately', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'karl_gitter', 'FIXED_PRICE'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'FIXED_SET_PRICE', playerId: 'p1', price: 22 });
    s = mustApply(s, { type: 'FIXED_BUY', playerId: 'p2' });
    expect(s.players[0].cash).toBe(122);
    expect(s.players[1].cash).toBe(78);
    expect(s.players[1].roundPaintings.map((c) => c.id)).toEqual(['c1']);
  });
});

describe('Double Auction', () => {
  it('allows another player to hijack auctioneer role, keep proceeds, and advance turn from new auctioneer', () => {
    let s = buildControlledGame({
      p1: [makeCard('d1', 'krypto', 'DOUBLE'), makeCard('d1b', 'krypto', 'DOUBLE'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('p2c', 'krypto', 'OPEN'), makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' });
    expect(s.phase).toBe('AUCTION_DOUBLE_OFFER');

    // Cannot pair with another Double card
    expect(applyGameAction(s, { type: 'OFFER_DOUBLE_SECOND', playerId: 'p1', cardId: 'd1b' }).ok).toBe(false);
    s = mustApply(s, { type: 'DECLINE_DOUBLE_SECOND', playerId: 'p1' });
    s = mustApply(s, { type: 'OFFER_DOUBLE_SECOND', playerId: 'p2', cardId: 'p2c' });

    expect(s.phase).toBe('AUCTION_OPEN');
    expect(s.auction?.kind).toBe('OPEN');
    if (s.auction?.kind === 'OPEN') {
      expect(s.auction.auctioneerId).toBe('p2');
      expect(s.auction.lotCards.length).toBe(2);
    }

    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p3', amount: 30 });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });

    expect(s.players[1].cash).toBe(130); // p2 keeps ALL proceeds
    expect(s.players[2].cash).toBe(70);
    expect(s.players[2].roundPaintings.length).toBe(2);
    expect(s.currentTurnPlayerId).toBe('p3'); // left of NEW auctioneer p2
  });

  it('gives first card for free if nobody pairs it', () => {
    let s = buildControlledGame({
      p1: [makeCard('d1', 'krypto', 'DOUBLE'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' });
    s = mustApply(s, { type: 'DECLINE_DOUBLE_SECOND', playerId: 'p1' });
    s = mustApply(s, { type: 'DECLINE_DOUBLE_SECOND', playerId: 'p2' });
    s = mustApply(s, { type: 'DECLINE_DOUBLE_SECOND', playerId: 'p3' });
    expect(s.players[0].roundPaintings.map((c) => c.id)).toEqual(['d1']);
    expect(s.players[0].cash).toBe(100);
    expect(s.currentTurnPlayerId).toBe('p2');
  });

  it('ends round immediately with NEITHER card sold if 2nd card is the 5th card', () => {
    let s = buildControlledGame({
      p1: [makeCard('d1', 'lite_metal', 'DOUBLE'), makeCard('m2', 'lite_metal', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'yoko', 'OPEN')],
    });
    s.roundArtistCounts.lite_metal = 3;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' }); // 4th card
    s = mustApply(s, { type: 'OFFER_DOUBLE_SECOND', playerId: 'p1', cardId: 'm2' }); // 5th card!

    expect(s.phase).toBe('ROUND_SUMMARY');
    expect(s.unauctionedRoundEndCards.map((c) => c.id)).toEqual(['d1', 'm2']);
    expect(s.players[0].roundPaintings.length).toBe(0);
    // Artist with 0 cards does NOT rank!
    const summary = s.roundSummaries[0];
    expect(summary.rankings).toEqual(['lite_metal']);
    expect(summary.roundTileValues.lite_metal).toBe(30);
    expect(summary.roundTileValues.yoko).toBe(0);
  });
});

describe('End-of-Round Tiebreakers, Cumulative Values & Sanitization', () => {
  it('breaks ties left-to-right and pays cumulative value only for Top 3 artists', () => {
    let s = buildControlledGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    // Set up Round 2 where krypto had $30 in Round 1
    s.round = 2;
    s.marketValues.krypto = [30, 0, 0, 0];
    s.marketValues.lite_metal = [20, 0, 0, 0];
    s.roundArtistCounts = {
      lite_metal: 4, // will become 5
      yoko: 2,
      christin_p: 2,
      karl_gitter: 2,
      krypto: 2,
    };
    s.players[1].roundPaintings = [
      makeCard('own1', 'lite_metal', 'OPEN'),
      makeCard('own2', 'krypto', 'OPEN'), // krypto misses top 3 in R2 -> worth $0!
      makeCard('own3', 'yoko', 'OPEN'), // tied at 2 -> beats christin_p/karl_gitter/krypto
    ];

    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' });
    expect(s.phase).toBe('ROUND_SUMMARY');
    const summary = s.roundSummaries[0];
    expect(summary.rankings).toEqual(['lite_metal', 'yoko', 'christin_p']);
    // lite_metal cumulative = 20 + 30 = 50; yoko = 20; krypto = 0
    expect(summary.payoutPerCard.lite_metal).toBe(50);
    expect(summary.payoutPerCard.yoko).toBe(20);
    expect(summary.payoutPerCard.krypto).toBe(0);
    expect(s.players[1].cash).toBe(100 + 50 + 20);
  });

  it('hides other players hands and cash when publicCash is false', () => {
    const start = startNewGame({
      players: makeThreePlayers(),
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: false },
    });
    if (!start.ok) throw new Error(start.error);
    const view = sanitizeStateForViewer(start.state, 'p1');
    expect(view.players[0].hand.length).toBe(10);
    expect(view.players[0].cash).toBe(100);
    expect(view.players[1].hand.length).toBe(0);
    expect(view.players[1].handCount).toBe(10);
    expect(view.players[1].cash).toBeNull();
  });

  it('reveals test player hands/cash while hiding real humans hands, cash, and Blind Bids when revealTestPlayersOnly is true', () => {
    const start = startNewGame({
      players: [
        { id: 'p1', name: 'Host', joinOrder: 1, isTestPlayer: false },
        { id: 'p2', name: 'Friend', joinOrder: 2, isTestPlayer: false },
        { id: 'p3', name: 'Bot', joinOrder: 3, isTestPlayer: true },
      ],
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: false },
    });
    if (!start.ok) throw new Error(start.error);

    let s = start.state;
    s.players[0].hand = [makeCard('h1', 'yoko', 'HIDDEN'), makeCard('p1-c2', 'krypto', 'OPEN')];
    s.players[1].hand = [makeCard('p2-secret', 'lite_metal', 'OPEN')];
    s.players[2].hand = [makeCard('p3-bot', 'karl_gitter', 'OPEN')];
    s.players[0].cash = 100;
    s.players[1].cash = 85;
    s.players[2].cash = 60;

    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'h1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 11 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 27 });

    const view = sanitizeStateForViewer(s, 'p1', { revealTestPlayersOnly: true });

    // Host (self): full visibility
    expect(view.players[0].hand.map((c) => c.id)).toEqual(['p1-c2']);
    expect(view.players[0].cash).toBe(100);

    // Real human friend: hand and cash stay hidden
    expect(view.players[1].hand).toEqual([]);
    expect(view.players[1].handCount).toBe(1);
    expect(view.players[1].cash).toBeNull();

    // Bot (isTestPlayer: true): hand and cash revealed for host inspection
    expect(view.players[2].hand.map((c) => c.id)).toEqual(['p3-bot']);
    expect(view.players[2].handCount).toBe(1);
    expect(view.players[2].cash).toBe(60);

    // Blind Bid secret amounts of real human friends must NOT leak
    expect(view.auction?.kind).toBe('HIDDEN');
    if (view.auction?.kind === 'HIDDEN') {
      expect(view.auction.submittedPlayerIds.sort()).toEqual(['p1', 'p2']);
      expect(view.auction.mySubmittedBid).toBe(11);
      expect(view.auction.revealedBids).toBeUndefined();
      expect(JSON.stringify(view.auction)).not.toContain('27');
    }
  });
});

describe('Open Auction Self-Outbid Guard', () => {
  it('rejects OPEN_BID when the current highest bidder attempts to outbid themselves', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c1b', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p2', amount: 10 });

    const selfOutbid = applyGameAction(s, { type: 'OPEN_BID', playerId: 'p2', amount: 15 });
    expect(selfOutbid.ok).toBe(false);
    expect(s.auction?.kind).toBe('OPEN');
    if (s.auction?.kind === 'OPEN') {
      expect(s.auction.currentBid).toBe(10);
      expect(s.auction.highestBidderId).toBe('p2');
    }

    // Another player can outbid p2, after which p3 is locked from self-outbid and p2 may re-bid
    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p3', amount: 15 });
    const p3SelfOutbid = applyGameAction(s, { type: 'OPEN_BID', playerId: 'p3', amount: 20 });
    expect(p3SelfOutbid.ok).toBe(false);

    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p2', amount: 20 });
    if (s.auction?.kind === 'OPEN') {
      expect(s.auction.currentBid).toBe(20);
      expect(s.auction.highestBidderId).toBe('p2');
    }
  });
});

describe('Loud Announcements', () => {
  it('emits monotonically increasing announcements across start, auctions, double pairing, seasons, and game over', () => {
    const extraDeck: Card[] = Array.from({ length: 36 }, (_, i) =>
      makeCard(`extra-${i}`, 'lite_metal', 'OPEN')
    );

    let s = buildControlledGame(
      {
        p1: [
          makeCard('c1', 'yoko', 'OPEN'),
          makeCard('c4', 'lite_metal', 'FIXED_PRICE'),
          makeCard('c8', 'lite_metal', 'OPEN'),
        ],
        p2: [
          makeCard('c2', 'christin_p', 'HIDDEN'),
          makeCard('c5', 'lite_metal', 'DOUBLE'),
          makeCard('c6', 'lite_metal', 'OPEN'),
        ],
        p3: [
          makeCard('c3', 'karl_gitter', 'ONCE_AROUND'),
          makeCard('c7', 'lite_metal', 'OPEN'),
        ],
      },
      extraDeck,
      5
    );

    // 1. startNewGame -> SEASON_START (Season 1)
    expect(s.announcement).not.toBeNull();
    expect(s.announcement?.kind).toBe('SEASON_START');
    expect(s.announcement?.season).toBe(1);
    expect(s.announcement?.title).toBe('SEASON 1 BEGINS!');
    expect(s.announcement?.seq).toBeGreaterThanOrEqual(1);
    expect(sanitizeStateForViewer(s, 'p1').announcement).toEqual(s.announcement);
    let prevSeq = s.announcement!.seq;

    // 2. PLAY_CARD (OPEN) -> OPEN BID!
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('OPEN BID!');
    expect(s.announcement?.auctionType).toBe('OPEN');
    expect(s.announcement?.artistId).toBe('yoko');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });

    // 3. PLAY_CARD (HIDDEN) -> BLIND BID!
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p2', cardId: 'c2' });
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('BLIND BID!');
    expect(s.announcement?.auctionType).toBe('HIDDEN');
    expect(s.announcement?.artistId).toBe('christin_p');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 0 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 0 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 0 });

    // 4. PLAY_CARD (ONCE_AROUND) -> ONCE AROUND!
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p3', cardId: 'c3' });
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('ONCE AROUND!');
    expect(s.announcement?.auctionType).toBe('ONCE_AROUND');
    expect(s.announcement?.artistId).toBe('karl_gitter');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    s = mustApply(s, { type: 'ONCE_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'ONCE_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'ONCE_PASS', playerId: 'p3' });

    // 5. PLAY_CARD (FIXED_PRICE) -> FIXED PRICE!
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c4' });
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('FIXED PRICE!');
    expect(s.announcement?.auctionType).toBe('FIXED_PRICE');
    expect(s.announcement?.artistId).toBe('lite_metal');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    s = mustApply(s, { type: 'FIXED_SET_PRICE', playerId: 'p1', price: 1 });
    s = mustApply(s, { type: 'FIXED_BUY', playerId: 'p2' });

    // 6. PLAY_CARD (DOUBLE) -> DOUBLE AUCTION!
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p2', cardId: 'c5' });
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('DOUBLE AUCTION!');
    expect(s.announcement?.auctionType).toBe('DOUBLE');
    expect(s.announcement?.artistId).toBe('lite_metal');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    // 7. OFFER_DOUBLE_SECOND (OPEN) -> DOUBLE · OPEN BID!
    s = mustApply(s, { type: 'OFFER_DOUBLE_SECOND', playerId: 'p2', cardId: 'c6' });
    expect(s.announcement?.kind).toBe('AUCTION_STYLE');
    expect(s.announcement?.title).toBe('DOUBLE · OPEN BID!');
    expect(s.announcement?.auctionType).toBe('OPEN');
    expect(s.announcement?.artistId).toBe('lite_metal');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });

    // 4th lite_metal card
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p3', cardId: 'c7' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });

    // 8. 5th lite_metal card -> Season End (END OF SEASON 1!)
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c8' });
    expect(s.phase).toBe('ROUND_SUMMARY');
    expect(s.announcement?.kind).toBe('SEASON_END');
    expect(s.announcement?.season).toBe(1);
    expect(s.announcement?.title).toBe('END OF SEASON 1!');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    // 9. ADVANCE_ROUND -> SEASON 2 BEGINS!
    s = mustApply(s, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(s.phase).toBe('AWAITING_CARD_PLAY');
    expect(s.round).toBe(2);
    expect(s.announcement?.kind).toBe('SEASON_START');
    expect(s.announcement?.season).toBe(2);
    expect(s.announcement?.title).toBe('SEASON 2 BEGINS!');
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    prevSeq = s.announcement!.seq;

    const playOpenSeasonToEnd = (current: GameState): GameState => {
      let next = current;
      while (next.phase === 'AWAITING_CARD_PLAY') {
        const pid = next.currentTurnPlayerId!;
        const card = next.players.find((p) => p.id === pid)!.hand[0];
        next = mustApply(next, { type: 'PLAY_CARD', playerId: pid, cardId: card.id });
        if (next.phase === 'AUCTION_OPEN') {
          next = mustApply(next, { type: 'OPEN_PASS', playerId: 'p1' });
          next = mustApply(next, { type: 'OPEN_PASS', playerId: 'p2' });
          next = mustApply(next, { type: 'OPEN_PASS', playerId: 'p3' });
        }
      }
      return next;
    };

    // Seasons 2 -> 3 -> 4 -> GAME_OVER
    for (const season of [2, 3, 4]) {
      s = playOpenSeasonToEnd(s);
      expect(s.phase).toBe('ROUND_SUMMARY');
      expect(s.announcement?.kind).toBe('SEASON_END');
      expect(s.announcement?.season).toBe(season);
      expect(s.announcement?.title).toBe(`END OF SEASON ${season}!`);
      expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
      prevSeq = s.announcement!.seq;

      s = mustApply(s, { type: 'ADVANCE_ROUND', playerId: 'p1' });
      if (season < 4) {
        expect(s.phase).toBe('AWAITING_CARD_PLAY');
        expect(s.round).toBe(season + 1);
        expect(s.announcement?.kind).toBe('SEASON_START');
        expect(s.announcement?.season).toBe(season + 1);
        expect(s.announcement?.title).toBe(`SEASON ${season + 1} BEGINS!`);
        expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
        prevSeq = s.announcement!.seq;
      }
    }

    // 10. Game Over after Season 4
    expect(s.phase).toBe('GAME_OVER');
    expect(s.announcement?.kind).toBe('GAME_OVER');
    expect(s.announcement?.season).toBe(4);
    expect(s.announcement?.seq).toBeGreaterThan(prevSeq);
    expect((s.announcement?.title ?? '').trim().length).toBeGreaterThan(0);
  });
});

describe('Permanent Join Order & Tagged Announcements/Logs', () => {
  it('defaults joinOrder to 1-based idx + 1 when omitted in startNewGame', () => {
    const start = startNewGame({
      players: makeThreePlayers(),
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: false },
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    expect(start.state.players.map((p) => p.joinOrder)).toEqual([1, 2, 3]);
    const view = sanitizeStateForViewer(start.state, 'p2');
    expect(view.players.map((p) => p.joinOrder)).toEqual([1, 2, 3]);
  });

  it('preserves non-contiguous joinOrder (1, 3, 5) through startNewGame, sanitizeStateForViewer, announcements, and logs', () => {
    const start = startNewGame({
      players: [
        { id: 'p1', name: 'Howard', joinOrder: 1 },
        { id: 'p3', name: 'Alex', joinOrder: 3 },
        { id: 'p5', name: 'James', joinOrder: 5 },
      ],
      config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, timersEnabled: false },
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    let s = start.state;
    s.players[0].hand = [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('c1b', 'yoko', 'OPEN')];
    s.players[1].hand = [makeCard('c3', 'yoko', 'OPEN')];
    s.players[2].hand = [makeCard('c5', 'krypto', 'OPEN')];

    expect(s.players.map((p) => ({ id: p.id, joinOrder: p.joinOrder }))).toEqual([
      { id: 'p1', joinOrder: 1 },
      { id: 'p3', joinOrder: 3 },
      { id: 'p5', joinOrder: 5 },
    ]);

    const initialView = sanitizeStateForViewer(s, 'p3');
    expect(initialView.players.map((p) => ({ id: p.id, joinOrder: p.joinOrder }))).toEqual([
      { id: 'p1', joinOrder: 1 },
      { id: 'p3', joinOrder: 3 },
      { id: 'p5', joinOrder: 5 },
    ]);
    expect(s.announcement?.subtitle).toContain('[1] Howard');
    expect(s.log.some((entry) => entry.text.includes('[1] Howard'))).toBe(true);

    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    expect(s.announcement?.kicker).toContain('[1] Howard');
    expect(s.log.some((entry) => entry.kind === 'PLAY' && entry.text.includes('[1] Howard'))).toBe(true);

    s = mustApply(s, { type: 'OPEN_BID', playerId: 'p3', amount: 15 });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p5' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });

    const afterView = sanitizeStateForViewer(s, 'p5');
    expect(afterView.players.map((p) => ({ id: p.id, joinOrder: p.joinOrder }))).toEqual([
      { id: 'p1', joinOrder: 1 },
      { id: 'p3', joinOrder: 3 },
      { id: 'p5', joinOrder: 5 },
    ]);

    const logTexts = s.log.map((entry) => entry.text);
    expect(logTexts.some((text) => text.includes('[3] Alex') && text.includes('$15'))).toBe(true);
    expect(logTexts.some((text) => text.includes('[5] James'))).toBe(true);
    expect(
      s.log.some(
        (entry) =>
          entry.kind === 'WIN' &&
          entry.text.includes('[3] Alex') &&
          entry.text.includes('[1] Howard')
      )
    ).toBe(true);
    expect(logTexts.some((text) => text.includes('[2] '))).toBe(false);
    expect(logTexts.some((text) => text.includes('[4] '))).toBe(false);
  });
});

describe('Batch A Rules & Privacy Fixes', () => {
  it('awards an all-$0 Blind Bid back to the Auctioneer (not left neighbor)', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 0 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 0 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 0 });

    expect(s.lastAuctionResult?.winnerId).toBe('p1');
    expect(s.lastAuctionResult?.price).toBe(0);
    expect(s.lastAuctionResult?.paidToBank).toBe(true);
    expect(s.players[0].roundPaintings.map((c) => c.id)).toEqual(['c1']);
    expect(s.players[1].roundPaintings).toEqual([]);
  });

  it('masks all players endingCash in roundSummaries until GAME_OVER (only $ received shown mid-game)', () => {
    let s = buildControlledGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s.round = 4;
    s.roundArtistCounts.lite_metal = 4;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' });
    expect(s.phase).toBe('ROUND_SUMMARY');

    const p2View = sanitizeStateForViewer(s, 'p2');
    const summary = p2View.roundSummaries[0];
    expect(summary.playerPayouts.find((pp) => pp.playerId === 'p1')?.endingCash).toBeNull();
    expect(summary.playerPayouts.find((pp) => pp.playerId === 'p2')?.endingCash).toBeNull();
    expect(summary.playerPayouts.find((pp) => pp.playerId === 'p3')?.endingCash).toBeNull();

    // After GAME_OVER, all endingCash values are revealed
    s = mustApply(s, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(s.phase).toBe('GAME_OVER');
    const gameOverView = sanitizeStateForViewer(s, 'p2');
    expect(gameOverView.roundSummaries[0].playerPayouts.every((pp) => typeof pp.endingCash === 'number')).toBe(true);
  });
});

describe('Batch C Open Bid Gavel Flow', () => {
  it('advances gavelStage 0 -> 1 -> 2 -> settles, enforces 3s cooldown, resets on new bid, and rejects non-auctioneer', () => {
    let t = 1_000_000;
    const step = (state: GameState, action: Parameters<typeof applyGameAction>[1], now = t) => {
      const res = applyGameAction(state, action, { now });
      if (!res.ok) throw new Error(`Expected ok, got error: ${res.error}`);
      return res.state;
    };

    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = step(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' }, t);

    // Non-auctioneer cannot call gavel
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p2' }, { now: t + OPEN_GAVEL_COOLDOWN_MS }).ok).toBe(false);

    // Reject gavel call before 3s cooldown expires after opening
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, { now: t + 500 }).ok).toBe(false);
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, { now: t + OPEN_GAVEL_COOLDOWN_MS - 1 }).ok).toBe(false);

    // Auctioneer calls Going Once at >= 3s
    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, t);
    expect(s.auction?.kind === 'OPEN' && s.auction.gavelStage).toBe(1);
    expect(s.auction?.kind === 'OPEN' && s.auction.gavelLockedUntil).toBe(t + OPEN_GAVEL_COOLDOWN_MS);

    // Immediate second call rejected by cooldown
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, { now: t + 1000 }).ok).toBe(false);

    // New bid resets gavelStage back to 0 AND resets 3s gavel cooldown
    t += 500;
    s = step(s, { type: 'OPEN_BID', playerId: 'p2', amount: 12 }, t);
    expect(s.auction?.kind === 'OPEN' && s.auction.gavelStage).toBe(0);
    expect(s.auction?.kind === 'OPEN' && s.auction.gavelLockedUntil).toBe(t + OPEN_GAVEL_COOLDOWN_MS);
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, { now: t + 2999 }).ok).toBe(false);

    // Going Once -> Going Twice -> SOLD! (each gated by 3s cooldown)
    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, t);
    expect(s.auction?.kind === 'OPEN' && s.auction.gavelStage).toBe(1);
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, { now: t + 1500 }).ok).toBe(false);

    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, t);
    expect(s.auction?.kind === 'OPEN' && s.auction.gavelStage).toBe(2);
    expect(applyGameAction(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, { now: t + 2999 }).ok).toBe(false);

    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' }, t);

    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.lastAuctionResult?.price).toBe(12);
    expect(s.players[1].cash).toBe(88);
    expect(s.players[0].cash).toBe(112);
  });

  it('awards painting to Auctioneer for $0 when gavel closes with no bids', () => {
    let t = 2_000_000;
    const step = (state: GameState, action: Parameters<typeof applyGameAction>[1]) => {
      const res = applyGameAction(state, action, { now: t });
      if (!res.ok) throw new Error(`Expected ok, got error: ${res.error}`);
      return res.state;
    };

    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s = step(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' });
    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' });
    t += OPEN_GAVEL_COOLDOWN_MS;
    s = step(s, { type: 'OPEN_CALL_GAVEL', playerId: 'p1' });

    expect(s.lastAuctionResult?.winnerId).toBe('p1');
    expect(s.lastAuctionResult?.price).toBe(0);
    expect(s.lastAuctionResult?.note).toBe('Gavel called — no bids');
  });

  it('sorts revealed Blind Bids descending with winnerId, Seller-first, and clockwise tiebreaks', () => {
    const players = [
      { id: 'p0', seatIndex: 0 },
      { id: 'p1', seatIndex: 1 }, // Seller
      { id: 'p2', seatIndex: 2 }, // Left of Seller
      { id: 'p3', seatIndex: 3 },
    ];

    const bids = { p0: 10, p1: 15, p2: 15, p3: 25 };
    expect(sortPlayersByRevealedBid(players, bids, 'p1').map((p) => p.id)).toEqual([
      'p3', // $25
      'p1', // $15 (Seller beats p2 on tie)
      'p2', // $15 (clockwise after Seller)
      'p0', // $10
    ]);

    // When Seller didn't tie, tie breaks clockwise left of Seller (p2 -> p3 -> p0)
    const tieBids = { p0: 20, p1: 5, p2: 20, p3: 20 };
    expect(sortPlayersByRevealedBid(players, tieBids, 'p1').map((p) => p.id)).toEqual([
      'p2',
      'p3',
      'p0',
      'p1',
    ]);

    // Explicit winnerId (e.g., settled via tie rebid) stays first among tied values
    expect(sortPlayersByRevealedBid(players, tieBids, 'p1', 'p3').map((p) => p.id)).toEqual([
      'p3',
      'p2',
      'p0',
      'p1',
    ]);

    // Subset bids map (e.g., Round-2 tie rebid) returns only participating players sorted descending
    expect(sortPlayersByRevealedBid(players, { p2: 28, p3: 32 }, 'p1', 'p3').map((p) => p.id)).toEqual([
      'p3',
      'p2',
    ]);
  });

  it('masks endingCash in roundSummaries mid-game (even for self) and reveals it on GAME_OVER', () => {
    let s = buildControlledGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    s.roundArtistCounts.lite_metal = 4;
    s.players[1].roundPaintings = [makeCard('b1', 'lite_metal', 'OPEN')];
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' });

    expect(s.phase).toBe('ROUND_SUMMARY');
    const midView = sanitizeStateForViewer(s, 'p2', { revealAllForHotSeat: true });
    expect(midView.roundSummaries[0].playerPayouts.every((pp) => pp.endingCash === null)).toBe(true);
    expect(midView.roundSummaries[0].playerPayouts.find((pp) => pp.playerId === 'p2')?.earned).toBe(30);

    s.phase = 'GAME_OVER';
    const endView = sanitizeStateForViewer(s, 'p2');
    expect(endView.roundSummaries[0].playerPayouts.every((pp) => pp.endingCash !== null)).toBe(true);
  });
});

describe('Game Loop Audit P0/P1 Fixes', () => {
  it('guards generateDeck against NaN deckMultiplier and enforces 2x deck for 6-10P Expansion', () => {
    const nanDeck = generateDeck({ deckMultiplier: Number.NaN, shuffle: false });
    expect(nanDeck.length).toBe(70);

    const sixPlayers = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      name: `P${i + 1}`,
    }));
    const startRes = startNewGame({
      players: sixPlayers,
      config: {
        ...DEFAULT_CONFIG_FOR_MODE.EXPANSION,
        deckMultiplier: 1, // deliberately under-specified for 6P
        timersEnabled: false,
        pauseOnAuctionResult: false,
      },
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    expect(startRes.state.config.deckMultiplier).toBe(2);
    expect(startRes.state.players.every((p) => p.hand.length > 0)).toBe(true);
    expect(startRes.state.deck.length).toBeGreaterThan(0);
  });

  it('refuses to pause manualOnly timers and allows ADVANCE_ROUND while ROUND_SUMMARY timer is paused', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s.config.timersEnabled = false;
    s.config.pauseOnAuctionResult = true;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });
    expect(s.activeTimer?.manualOnly).toBe(true);

    const pausedRes = togglePauseTimer(s, Date.now());
    expect(pausedRes.ok).toBe(true);
    if (pausedRes.ok) {
      expect(pausedRes.state.activeTimer?.paused).toBeFalsy();
    }

    // ADVANCE_ROUND works even if ROUND_SUMMARY timer is paused
    let r = buildControlledGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    r.config.timersEnabled = true;
    r.roundArtistCounts.lite_metal = 4;
    r = mustApply(r, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' });
    r.beatQueue = [];
    r.activeTimer = {
      id: r.nextTimerId++,
      kind: 'SEASON_SUMMARY',
      label: 'Season Summary',
      durationMs: 10000,
      startedAt: Date.now(),
      endsAt: Date.now() + 10000,
      paused: true,
      pausedRemainingMs: 5000,
    };
    const adv = applyGameAction(r, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(adv.ok).toBe(true);
    if (adv.ok) {
      expect(adv.state.round).toBe(2);
      expect(adv.state.phase).toBe('AWAITING_CARD_PLAY');
    }
  });

  it('clears auction timer when timersEnabled and pauseOnAuctionResult are both false', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s.config.timersEnabled = false;
    s.config.pauseOnAuctionResult = false;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s.activeTimer = {
      id: s.nextTimerId++,
      kind: 'OPEN_BID',
      label: 'Open Clock',
      durationMs: 10000,
      startedAt: Date.now(),
      endsAt: Date.now() + 10000,
    };
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p1' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p2' });
    s = mustApply(s, { type: 'OPEN_PASS', playerId: 'p3' });
    expect(s.activeTimer).toBeNull();
  });

  it('marks rival $0 Fixed Price purchase as sold (isNoSale=false) and keeps auctioneer $0 as no sale', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'karl_gitter', 'FIXED_PRICE'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s.config.pauseOnAuctionResult = true;
    s.players[0].cash = 0;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'FIXED_SET_PRICE', playerId: 'p1', price: 0 });
    s = mustApply(s, { type: 'FIXED_BUY', playerId: 'p2' });
    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.lastAuctionResult?.price).toBe(0);
    expect(s.announcement?.isNoSale).toBe(false);
    expect(s.announcement?.title).toContain('SOLD!');

    let s2 = buildControlledGame({
      p1: [makeCard('c1', 'karl_gitter', 'FIXED_PRICE'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'krypto', 'OPEN')],
    });
    s2.config.pauseOnAuctionResult = true;
    s2.players[0].cash = 0;
    s2 = mustApply(s2, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s2 = mustApply(s2, { type: 'FIXED_SET_PRICE', playerId: 'p1', price: 0 });
    s2 = mustApply(s2, { type: 'FIXED_PASS', playerId: 'p2' });
    s2 = mustApply(s2, { type: 'FIXED_PASS', playerId: 'p3' });
    expect(s2.lastAuctionResult?.winnerId).toBe('p1');
    expect(s2.announcement?.isNoSale).toBe(true);
    expect(s2.announcement?.title).toContain('NO SALE');
  });

  it('uses DECK EXHAUSTED (not FINAL SEASON) kicker when deck runs out before Season 4', () => {
    let s = buildControlledGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    s.roundArtistCounts.lite_metal = 4;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' });
    s = mustApply(s, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(s.round).toBe(2);
    expect(s.announcement?.kicker).toBe('DECK EXHAUSTED — NO NEW CARDS');
  });

  it('keeps DOUBLE AUCTION BEAT timer intact when initiator plays DOUBLE as their last card', () => {
    let s = buildControlledGame({
      p1: [makeCard('d1', 'krypto', 'DOUBLE')],
      p2: [makeCard('k2', 'krypto', 'OPEN')],
      p3: [makeCard('x3', 'yoko', 'OPEN')],
    });
    s.config.timersEnabled = true;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'd1' });
    expect(s.phase).toBe('AUCTION_DOUBLE_OFFER');
    expect(s.auction?.kind === 'DOUBLE_OFFER' && s.auction.offerTurnPlayerId).toBe('p2');
    expect(s.activeTimer?.kind).toBe('BEAT');
    expect(s.announcement?.title).toBe('DOUBLE AUCTION!');
  });

  it('sorts tied GAME_OVER co-winners by joinOrder and uses plural grammar', () => {
    let s = buildControlledGame({
      p1: [makeCard('end1', 'lite_metal', 'OPEN'), makeCard('x1', 'yoko', 'OPEN')],
      p2: [makeCard('x2', 'yoko', 'OPEN')],
      p3: [makeCard('x3', 'krypto', 'OPEN')],
    });
    s.players[0].joinOrder = 5;
    s.players[0].name = 'Zoe';
    s.players[1].joinOrder = 2;
    s.players[1].name = 'Amy';
    s.players[0].cash = 200;
    s.players[1].cash = 200;
    s.players[2].cash = 100;
    s.round = 4;
    s.roundArtistCounts.lite_metal = 4;
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'end1' });
    s = mustApply(s, { type: 'ADVANCE_ROUND', playerId: 'p1' });
    expect(s.phase).toBe('GAME_OVER');
    expect(s.announcement?.title).toBe('AMY & ZOE WIN!');
    expect(s.log.some((e) => e.text.includes('Winners: [2] Amy & [5] Zoe ($200).'))).toBe(true);
  });

  it('stacks non-contiguous multi-season market values (S1 + S3 without S2)', () => {
    const mv = {
      lite_metal: [30, 0, 20, 0] as [number, number, number, number],
      yoko: [20, 30, 10, 0] as [number, number, number, number],
      christin_p: [10, 20, 0, 0] as [number, number, number, number],
      karl_gitter: [0, 10, 30, 0] as [number, number, number, number],
      krypto: [0, 0, 0, 0] as [number, number, number, number],
    };
    expect(getCurrentArtistPayout(mv, 'lite_metal', 1)).toBe(30);
    expect(getCurrentArtistPayout(mv, 'lite_metal', 2)).toBe(0);
    expect(getCurrentArtistPayout(mv, 'lite_metal', 3)).toBe(50);
  });

  it('deduplicates 70 custom photos on generated cards via customArtId (no embedded base64)', () => {
    const fakePhoto = `data:image/jpeg;base64,${'A'.repeat(40_000)}`;
    const customArt = Array.from({ length: 70 }, (_, i) => ({
      id: `photo_${i + 1}`,
      title: `Photo ${i + 1}`,
      dataUrl: fakePhoto,
    }));
    const deck = generateDeck({ customArt, shuffle: false });
    expect(deck).toHaveLength(70);
    expect(deck.every((c) => Boolean(c.customArtId) && !c.customImageUrl)).toBe(true);
    // Serialized 70-card deck stays tiny (< 20 KB instead of ~2.8 MB per snapshot)
    expect(JSON.stringify(deck).length).toBeLessThan(20_000);
  });

  it('strictly assigns all 70 per-artist photos to their dedicated artists with zero cross-artist leakage', () => {
    const counts = {
      lite_metal: 12,
      yoko: 13,
      christin_p: 14,
      karl_gitter: 15,
      krypto: 16,
    } as const;
    const customArt = (Object.entries(counts) as Array<[keyof typeof counts, number]>).flatMap(
      ([artistId, count]) =>
        Array.from({ length: count }, (_, idx) => ({
          id: `${artistId}_img_${idx + 1}`,
          title: `${artistId} ${idx + 1}`,
          artistId,
          dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        }))
    );

    const deck = generateDeck({ customArt, shuffle: false });
    expect(deck).toHaveLength(70);
    const seenIds = new Set<string>();
    for (const card of deck) {
      expect(card.customArtId).toBeDefined();
      expect(card.customArtId!.startsWith(`${card.artist}_img_`)).toBe(true);
      seenIds.add(card.customArtId!);
    }
    expect(seenIds.size).toBe(70);
  });

  it('cycles only dedicated photos for matched artists while auto-pool fills only unmatched artists', () => {
    const customArt = [
      {
        id: 'vale_1',
        title: 'Vale 1',
        artistId: 'lite_metal' as const,
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      },
      {
        id: 'vale_2',
        title: 'Vale 2',
        artistId: 'lite_metal' as const,
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      },
      {
        id: 'vale_3',
        title: 'Vale 3',
        artistId: 'lite_metal' as const,
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      },
      {
        id: 'pool_1',
        title: 'Pool 1',
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      },
    ];

    const deckWithPool = generateDeck({ customArt, shuffle: false });
    const valeCards = deckWithPool.filter((c) => c.artist === 'lite_metal');
    const yokoCards = deckWithPool.filter((c) => c.artist === 'yoko');
    expect(valeCards.every((c) => c.customArtId?.startsWith('vale_'))).toBe(true);
    expect(yokoCards.every((c) => c.customArtId === 'pool_1')).toBe(true);

    const deckWithoutPool = generateDeck({
      customArt: customArt.filter((i) => i.artistId),
      shuffle: false,
    });
    expect(
      deckWithoutPool
        .filter((c) => c.artist === 'lite_metal')
        .every((c) => c.customArtId?.startsWith('vale_'))
    ).toBe(true);
    expect(
      deckWithoutPool
        .filter((c) => c.artist !== 'lite_metal')
        .every((c) => c.customArtId === undefined && c.customImageUrl === undefined)
    ).toBe(true);
  });
});
