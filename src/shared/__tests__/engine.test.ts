import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { generateDeck } from '../deck';
import {
  applyGameAction,
  getDealCountForRound,
  sanitizeStateForViewer,
  startNewGame,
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
    config: { ...DEFAULT_CONFIG_FOR_MODE.STANDARD, fifthCardLimit },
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
      config: DEFAULT_CONFIG_FOR_MODE.STANDARD,
    });
    expect(tooFew.ok).toBe(false);

    const sixStandard = startNewGame({
      players: Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
      config: DEFAULT_CONFIG_FOR_MODE.STANDARD,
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
    // p2 is closer clockwise to p1 than p3 -> p2 wins
    expect(s.lastAuctionResult?.winnerId).toBe('p2');
    expect(s.players[1].cash).toBe(75);
    expect(s.players[0].cash).toBe(125);
  });

  it('gives tie to auctioneer when auctioneer ties for max', () => {
    let s = buildControlledGame({
      p1: [makeCard('c1', 'christin_p', 'HIDDEN'), makeCard('x1', 'krypto', 'OPEN')],
      p2: [makeCard('c2', 'yoko', 'OPEN')],
      p3: [makeCard('c3', 'yoko', 'OPEN')],
    });
    s = mustApply(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1' });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 30 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 30 });
    s = mustApply(s, { type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 30 });
    expect(s.lastAuctionResult?.winnerId).toBe('p1');
    expect(s.players[0].cash).toBe(70); // paid bank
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
      config: DEFAULT_CONFIG_FOR_MODE.STANDARD,
    });
    if (!start.ok) throw new Error(start.error);
    const view = sanitizeStateForViewer(start.state, 'p1');
    expect(view.players[0].hand.length).toBe(10);
    expect(view.players[0].cash).toBe(100);
    expect(view.players[1].hand.length).toBe(0);
    expect(view.players[1].handCount).toBe(10);
    expect(view.players[1].cash).toBeNull();
  });
});
