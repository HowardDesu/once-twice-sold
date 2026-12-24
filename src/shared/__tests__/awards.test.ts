import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import {
  applyGameAction,
  createLobbyState,
  sanitizeStateForViewer,
  startNewGame,
} from '../engine';
import { computeGameAwards, formatShareableRecap } from '../gameAwards';
import { ArtistId, AuctionResult, AuctionType, Card, RoundSummary, SanitizedGameState } from '../types';

function makeCard(id: string, artist: ArtistId, auctionType: AuctionType = 'OPEN'): Card {
  return { id, artist, auctionType, title: `${artist}-${id}`, artSeed: 1 };
}

function makeRoundSummary(
  round: number,
  payoutPerCard: Partial<Record<ArtistId, number>>
): RoundSummary {
  const fullPayout: Record<ArtistId, number> = {
    lite_metal: 0,
    yoko: 0,
    christin_p: 0,
    karl_gitter: 0,
    krypto: 0,
    ...payoutPerCard,
  };
  return {
    round,
    endedByPlayerId: 'p1',
    endedReason: 'LIMIT_REACHED',
    artistCounts: { lite_metal: 5, yoko: 3, christin_p: 2, karl_gitter: 0, krypto: 0 },
    rankings: ['lite_metal', 'yoko', 'christin_p'],
    roundTileValues: { lite_metal: 30, yoko: 20, christin_p: 10, karl_gitter: 0, krypto: 0 },
    payoutPerCard: fullPayout,
    playerPayouts: [],
  };
}

function makeBaseState(overrides: Partial<SanitizedGameState> = {}): SanitizedGameState {
  const lobby = createLobbyState();
  const base = sanitizeStateForViewer(lobby, null);
  return {
    ...base,
    phase: 'GAME_OVER',
    round: 4,
    players: [
      {
        id: 'p1',
        name: 'Alice',
        joinOrder: 1,
        seatIndex: 0,
        cash: 340,
        hand: [],
        handCount: 0,
        roundPaintings: [],
        totalPaintingsSold: 5,
        connected: true,
      },
      {
        id: 'p2',
        name: 'Bob',
        joinOrder: 2,
        seatIndex: 1,
        cash: 295,
        hand: [],
        handCount: 0,
        roundPaintings: [],
        totalPaintingsSold: 4,
        connected: true,
      },
      {
        id: 'p3',
        name: 'Cara',
        joinOrder: 3,
        seatIndex: 2,
        cash: 210,
        hand: [],
        handCount: 0,
        roundPaintings: [],
        totalPaintingsSold: 3,
        connected: true,
      },
    ],
    roundSummaries: [
      makeRoundSummary(1, { lite_metal: 30, yoko: 20, christin_p: 10 }),
      makeRoundSummary(2, { lite_metal: 60, yoko: 40, krypto: 10 }),
    ],
    auctionHistory: [],
    ...overrides,
  };
}

describe('computeGameAwards', () => {
  it('returns empty array when auctionHistory is missing or empty', () => {
    const withEmpty = makeBaseState({ auctionHistory: [] });
    expect(computeGameAwards(withEmpty)).toEqual([]);

    const withMissing = makeBaseState();
    delete withMissing.auctionHistory;
    expect(computeGameAwards(withMissing)).toEqual([]);
  });

  it('computes all 4 awards accurately including self-buy and Double lots', () => {
    const history: AuctionResult[] = [
      // Alice buys own Crimson Vale Double lot for $40 (counts for Biggest Spender & Bargain Hunter, NOT Top Seller)
      {
        round: 2,
        auctionType: 'OPEN',
        auctioneerId: 'p1',
        winnerId: 'p1',
        price: 40,
        paidToBank: true,
        lotCards: [makeCard('c1', 'lite_metal', 'DOUBLE'), makeCard('c2', 'lite_metal', 'OPEN')],
      },
      // Bob buys Sora Ren from Alice for $15 (worth $40 in S2 -> +$25 profit)
      {
        round: 2,
        auctionType: 'ONCE_AROUND',
        auctioneerId: 'p1',
        winnerId: 'p2',
        price: 15,
        paidToBank: false,
        lotCards: [makeCard('c3', 'yoko', 'ONCE_AROUND')],
      },
      // Cara wins Hidden bid with $38 vs runner-up $18 -> overpay = 38 - 19 = 19
      {
        round: 1,
        auctionType: 'HIDDEN',
        auctioneerId: 'p2',
        winnerId: 'p3',
        price: 38,
        paidToBank: false,
        lotCards: [makeCard('c4', 'christin_p', 'HIDDEN')],
        hiddenBidsRevealed: { p1: 18, p2: 10, p3: 38 },
      },
      // Alice buys another card from Bob for $20 (Alice total spent = 60; Bob total rival sales = 38 + 20 = 58)
      {
        round: 1,
        auctionType: 'FIXED_PRICE',
        auctioneerId: 'p2',
        winnerId: 'p1',
        price: 20,
        paidToBank: false,
        lotCards: [makeCard('c5', 'yoko', 'FIXED_PRICE')],
      },
    ];

    const awards = computeGameAwards(makeBaseState({ auctionHistory: history }));
    expect(awards).toHaveLength(4);

    const byId = Object.fromEntries(awards.map((a) => [a.id, a]));

    expect(byId.biggest_spender).toMatchObject({
      icon: '💸',
      title: 'Biggest Spender',
      playerId: 'p1',
      playerName: 'Alice',
      joinOrder: 1,
      stat: '$60',
    });

    // Double lot: 2 * $60 - $40 = +$80 beats Bob's +$25
    expect(byId.bargain_hunter).toMatchObject({
      icon: '🏷️',
      title: 'Bargain Hunter',
      playerId: 'p1',
      stat: '+$80',
    });
    expect(byId.bargain_hunter.detail).toContain('2× Crimson Vale');

    expect(byId.most_overpaid_blind).toMatchObject({
      icon: '🫣',
      title: 'Most Overpaid Blind Bid',
      playerId: 'p3',
      playerName: 'Cara',
      joinOrder: 3,
      stat: '$19 over',
    });
    expect(byId.most_overpaid_blind.detail).toContain('$38 vs $18');

    // Bob earned $38 + $20 = $58 from rivals; Alice only earned $15 (self-buy excluded)
    expect(byId.top_seller).toMatchObject({
      icon: '🏛️',
      title: 'Top Seller',
      playerId: 'p2',
      playerName: 'Bob',
      joinOrder: 2,
      stat: '$58',
    });
  });

  it('suppresses most_overpaid_blind when overpay <= 0 (exact +1 or tie)', () => {
    const history: AuctionResult[] = [
      // Exact optimal win: price === runnerUp + 1 -> overpay = 0
      {
        round: 1,
        auctionType: 'HIDDEN',
        auctioneerId: 'p1',
        winnerId: 'p2',
        price: 21,
        paidToBank: false,
        lotCards: [makeCard('c1', 'lite_metal', 'HIDDEN')],
        hiddenBidsRevealed: { p1: 12, p2: 21, p3: 20 },
      },
      // Tie resolved at same price -> overpay = -1
      {
        round: 1,
        auctionType: 'HIDDEN',
        auctioneerId: 'p2',
        winnerId: 'p3',
        price: 15,
        paidToBank: false,
        lotCards: [makeCard('c2', 'yoko', 'HIDDEN')],
        hiddenBidsRevealed: { p1: 15, p2: 5, p3: 15 },
      },
    ];

    const awards = computeGameAwards(makeBaseState({ auctionHistory: history }));
    expect(awards.find((a) => a.id === 'most_overpaid_blind')).toBeUndefined();
  });

  it('suppresses bargain_hunter when no lot yielded positive profit', () => {
    const history: AuctionResult[] = [
      // Unranked artist in S1 -> payout $0, price $10 -> profit -$10
      {
        round: 1,
        auctionType: 'OPEN',
        auctioneerId: 'p1',
        winnerId: 'p2',
        price: 10,
        paidToBank: false,
        lotCards: [makeCard('c1', 'krypto', 'OPEN')],
      },
      // Break-even lot: worth $30, paid $30 -> profit $0
      {
        round: 1,
        auctionType: 'OPEN',
        auctioneerId: 'p2',
        winnerId: 'p3',
        price: 30,
        paidToBank: false,
        lotCards: [makeCard('c2', 'lite_metal', 'OPEN')],
      },
    ];

    const awards = computeGameAwards(makeBaseState({ auctionHistory: history }));
    expect(awards.find((a) => a.id === 'bargain_hunter')).toBeUndefined();
  });

  it('suppresses top_seller when all sales were self-buys or free ($0)', () => {
    const history: AuctionResult[] = [
      {
        round: 1,
        auctionType: 'OPEN',
        auctioneerId: 'p1',
        winnerId: 'p1',
        price: 25,
        paidToBank: true,
        lotCards: [makeCard('c1', 'lite_metal', 'OPEN')],
      },
      {
        round: 1,
        auctionType: 'ONCE_AROUND',
        auctioneerId: 'p2',
        winnerId: 'p2',
        price: 0,
        paidToBank: true,
        lotCards: [makeCard('c2', 'yoko', 'ONCE_AROUND')],
      },
    ];

    const awards = computeGameAwards(makeBaseState({ auctionHistory: history }));
    expect(awards.find((a) => a.id === 'top_seller')).toBeUndefined();
    expect(awards.find((a) => a.id === 'biggest_spender')?.playerId).toBe('p1');
  });
});

describe('formatShareableRecap', () => {
  it('formats standings, awards, and live URL for group chat', () => {
    const state = makeBaseState({
      auctionHistory: [
        {
          round: 1,
          auctionType: 'OPEN',
          auctioneerId: 'p1',
          winnerId: 'p2',
          price: 10,
          paidToBank: false,
          lotCards: [makeCard('c1', 'lite_metal', 'OPEN')],
        },
      ],
    });
    const awards = computeGameAwards(state);
    const recap = formatShareableRecap(state, awards);

    expect(recap).toContain('Once, Twice, Sold! — Final Standings');
    expect(recap).toContain('🥇 Alice [P1] — $340 (5 sold)');
    expect(recap).toContain('🥈 Bob [P2] — $295 (4 sold)');
    expect(recap).toContain('🥉 Cara [P3] — $210 (3 sold)');
    expect(recap).toContain('🏆 Table Awards');
    expect(recap).toContain('💸 Biggest Spender: Bob [P2] ($10)');
    expect(recap).toContain('🏷️ Bargain Hunter: Bob [P2] (+$20)');
    expect(recap).toContain('🏛️ Top Seller: Alice [P1] ($10)');
    expect(recap).toContain('https://once-twice-sold.howardata-py.workers.dev/');
  });

  it('omits Table Awards section when awards list is empty', () => {
    const state = makeBaseState({ auctionHistory: [] });
    const recap = formatShareableRecap(state, []);

    expect(recap).toContain('Final Standings');
    expect(recap).not.toContain('Table Awards');
    expect(recap).toContain('https://once-twice-sold.howardata-py.workers.dev/');
  });
});

describe('engine auctionHistory integration', () => {
  it('initializes auctionHistory, records settled auctions, and exposes it in sanitized state', () => {
    const lobby = createLobbyState();
    expect(lobby.auctionHistory).toEqual([]);

    const started = startNewGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
        { id: 'p3', name: 'Cara' },
      ],
      config: {
        ...DEFAULT_CONFIG_FOR_MODE.STANDARD,
        timersEnabled: false,
        pauseOnAuctionResult: false,
      },
      deckOverride: [
        makeCard('c1', 'lite_metal', 'HIDDEN'),
        makeCard('c2', 'yoko', 'OPEN'),
        makeCard('c3', 'christin_p', 'ONCE_AROUND'),
      ],
    });
    if (!started.ok) throw new Error(started.error);

    let s = started.state;
    expect(s.auctionHistory).toEqual([]);

    // p1 plays HIDDEN card
    const play = applyGameAction(s, { type: 'PLAY_CARD', playerId: 'p1', cardId: s.players[0].hand[0].id });
    if (!play.ok) throw new Error(play.error);
    s = play.state;

    // All submit blind bids
    for (const [playerId, amount] of [
      ['p1', 5],
      ['p2', 30],
      ['p3', 12],
    ] as const) {
      const bid = applyGameAction(s, { type: 'HIDDEN_SUBMIT_BID', playerId, amount });
      if (!bid.ok) throw new Error(bid.error);
      s = bid.state;
    }

    expect(s.auctionHistory).toHaveLength(1);
    expect(s.auctionHistory![0]).toMatchObject({
      round: 1,
      auctionType: 'HIDDEN',
      auctioneerId: 'p1',
      winnerId: 'p2',
      price: 30,
      paidToBank: false,
      hiddenBidsRevealed: { p1: 5, p2: 30, p3: 12 },
    });

    const sanitized = sanitizeStateForViewer(s, 'p1');
    expect(sanitized.auctionHistory).toHaveLength(1);
    const awards = computeGameAwards(sanitized);
    expect(awards.find((a) => a.id === 'most_overpaid_blind')?.stat).toBe('$17 over');
  });
});
