import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { createLobbyState } from '../engine';
import { buildAuctionResultKey } from '../sfxCues';
import {
  computeBidHeatLevel,
  deriveStageFxEvents,
  extractStageFxSnapshot,
} from '../stageFxEvents';
import {
  ArtistId,
  AuctionResult,
  AuctionType,
  Card,
  RoundSummary,
  SanitizedAuctionState,
  SanitizedGameState,
} from '../types';

function makeCard(
  id: string,
  artist: ArtistId = 'lite_metal',
  auctionType: AuctionType = 'OPEN'
): Card {
  return {
    id,
    artist,
    auctionType,
    title: `Work ${id}`,
    artSeed: 1,
  };
}

function makeState(overrides: Partial<SanitizedGameState> = {}): SanitizedGameState {
  const base = createLobbyState(DEFAULT_CONFIG_FOR_MODE.STANDARD);
  const state: SanitizedGameState = {
    ...base,
    deckCount: base.deck.length,
    beatQueueLength: base.beatQueue.length,
    players: [
      {
        id: 'p1',
        name: 'Alice',
        joinOrder: 1,
        seatIndex: 0,
        cash: 100,
        hand: [],
        handCount: 5,
        roundPaintings: [],
        totalPaintingsSold: 0,
        connected: true,
      },
      {
        id: 'p2',
        name: 'Bob',
        joinOrder: 2,
        seatIndex: 1,
        cash: 100,
        hand: [],
        handCount: 5,
        roundPaintings: [],
        totalPaintingsSold: 0,
        connected: true,
      },
      {
        id: 'p3',
        name: 'Carol',
        joinOrder: 3,
        seatIndex: 2,
        cash: 100,
        hand: [],
        handCount: 5,
        roundPaintings: [],
        totalPaintingsSold: 0,
        connected: true,
      },
    ],
    auction: null,
  };
  return { ...state, ...overrides };
}

function makeResult(overrides: Partial<AuctionResult> = {}): AuctionResult {
  return {
    round: 1,
    auctionType: 'OPEN',
    auctioneerId: 'p1',
    winnerId: 'p2',
    price: 30,
    paidToBank: false,
    lotCards: [makeCard('c1', 'yoko', 'OPEN')],
    ...overrides,
  };
}

function makeSummary(
  round: number,
  earnedValues: number[],
  overrides: Partial<RoundSummary> = {}
): RoundSummary {
  return {
    round,
    endedByPlayerId: 'p1',
    endedReason: 'LIMIT_REACHED',
    artistCounts: { lite_metal: 5, yoko: 2, christin_p: 1, karl_gitter: 0, krypto: 0 },
    rankings: ['lite_metal', 'yoko', 'christin_p'],
    roundTileValues: { lite_metal: 30, yoko: 20, christin_p: 10, karl_gitter: 0, krypto: 0 },
    payoutPerCard: { lite_metal: 30, yoko: 20, christin_p: 10, karl_gitter: 0, krypto: 0 },
    playerPayouts: earnedValues.map((earned, i) => ({
      playerId: `p${i + 1}`,
      playerName: `Player ${i + 1}`,
      paintingsByArtist: { lite_metal: 0, yoko: 0, christin_p: 0, karl_gitter: 0, krypto: 0 },
      earned,
      endingCash: 100 + earned,
    })),
    ...overrides,
  };
}

describe('computeBidHeatLevel', () => {
  it('maps streaks to expected heat levels and handles invalid values', () => {
    expect(computeBidHeatLevel(-1)).toBe(0);
    expect(computeBidHeatLevel(0)).toBe(0);
    expect(computeBidHeatLevel(1)).toBe(0);
    expect(computeBidHeatLevel(2)).toBe(1);
    expect(computeBidHeatLevel(3)).toBe(1);
    expect(computeBidHeatLevel(4)).toBe(2);
    expect(computeBidHeatLevel(5)).toBe(2);
    expect(computeBidHeatLevel(6)).toBe(3);
    expect(computeBidHeatLevel(10)).toBe(3);
    expect(computeBidHeatLevel(Number.NaN)).toBe(0);
    expect(computeBidHeatLevel(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('extractStageFxSnapshot', () => {
  it('extracts LOBBY state with no auction', () => {
    const snap = extractStageFxSnapshot(makeState({ phase: 'LOBBY', round: 0 }));
    expect(snap).toEqual({
      phase: 'LOBBY',
      round: 0,
      auctionKind: null,
      auctionKey: null,
      lotCardIds: [],
      lotArtistId: null,
      gavelStage: 0,
      currentBid: 0,
      highestBidderId: null,
      lastResultKey: null,
      unauctionedCount: 0,
      summaryCount: 0,
    });
  });

  it('extracts OPEN auction with gavelStage, currentBid, and highestBidderId', () => {
    const auction: SanitizedAuctionState = {
      kind: 'OPEN',
      auctioneerId: 'p1',
      lotCards: [makeCard('c1', 'christin_p', 'OPEN')],
      currentBid: 25,
      highestBidderId: 'p2',
      passedPlayerIds: ['p3'],
      gavelStage: 2,
    };
    const snap = extractStageFxSnapshot(makeState({ phase: 'AUCTION_OPEN', round: 2, auction }));
    expect(snap.auctionKind).toBe('OPEN');
    expect(snap.auctionKey).toBe('2:OPEN:c1');
    expect(snap.lotCardIds).toEqual(['c1']);
    expect(snap.lotArtistId).toBe('christin_p');
    expect(snap.gavelStage).toBe(2);
    expect(snap.currentBid).toBe(25);
    expect(snap.highestBidderId).toBe('p2');
  });

  it('extracts ONCE_AROUND auction', () => {
    const auction: SanitizedAuctionState = {
      kind: 'ONCE_AROUND',
      auctioneerId: 'p1',
      lotCards: [makeCard('c2', 'yoko', 'ONCE_AROUND')],
      turnQueue: ['p2', 'p3', 'p1'],
      queueIndex: 1,
      currentBid: 18,
      highestBidderId: 'p2',
      actions: { p2: { type: 'BID', amount: 18 } },
    };
    const snap = extractStageFxSnapshot(
      makeState({ phase: 'AUCTION_ONCE_AROUND', round: 1, auction })
    );
    expect(snap.auctionKind).toBe('ONCE_AROUND');
    expect(snap.auctionKey).toBe('1:ONCE_AROUND:c2');
    expect(snap.lotArtistId).toBe('yoko');
    expect(snap.gavelStage).toBe(0);
    expect(snap.currentBid).toBe(18);
    expect(snap.highestBidderId).toBe('p2');
  });

  it('extracts HIDDEN auction without and with rebid', () => {
    const baseHidden: SanitizedAuctionState = {
      kind: 'HIDDEN',
      auctioneerId: 'p1',
      lotCards: [makeCard('c3', 'karl_gitter', 'HIDDEN')],
      submittedPlayerIds: ['p1', 'p2'],
      mySubmittedBid: 15,
    };
    const snapNoRebid = extractStageFxSnapshot(
      makeState({ phase: 'AUCTION_HIDDEN', round: 3, auction: baseHidden })
    );
    expect(snapNoRebid.auctionKind).toBe('HIDDEN');
    expect(snapNoRebid.auctionKey).toBe('3:HIDDEN:c3');
    expect(snapNoRebid.lotArtistId).toBe('karl_gitter');
    expect(snapNoRebid.currentBid).toBe(0);
    expect(snapNoRebid.highestBidderId).toBeNull();

    const hiddenWithRebid: SanitizedAuctionState = {
      ...baseHidden,
      rebid: {
        tiedPlayerIds: ['p1', 'p2'],
        baseBid: 20,
        minBid: 21,
        currentBid: 24,
        highestBidderId: 'p2',
        passedPlayerIds: [],
      },
    };
    const snapRebid = extractStageFxSnapshot(
      makeState({ phase: 'AUCTION_HIDDEN', round: 3, auction: hiddenWithRebid })
    );
    expect(snapRebid.currentBid).toBe(24);
    expect(snapRebid.highestBidderId).toBe('p2');
  });

  it('extracts FIXED_PRICE auction', () => {
    const auction: SanitizedAuctionState = {
      kind: 'FIXED_PRICE',
      auctioneerId: 'p1',
      lotCards: [makeCard('c4', 'krypto', 'FIXED_PRICE')],
      substep: 'OFFER_AROUND',
      price: 22,
      turnQueue: ['p2', 'p3'],
      queueIndex: 0,
      passedPlayerIds: [],
    };
    const snap = extractStageFxSnapshot(
      makeState({ phase: 'AUCTION_FIXED_PRICE', round: 2, auction })
    );
    expect(snap.auctionKind).toBe('FIXED_PRICE');
    expect(snap.auctionKey).toBe('2:FIXED_PRICE:c4');
    expect(snap.lotCardIds).toEqual(['c4']);
    expect(snap.lotArtistId).toBe('krypto');
    expect(snap.currentBid).toBe(0);
    expect(snap.highestBidderId).toBeNull();
  });

  it('extracts DOUBLE_OFFER auction', () => {
    const auction: SanitizedAuctionState = {
      kind: 'DOUBLE_OFFER',
      initiatorId: 'p1',
      offerTurnPlayerId: 'p2',
      firstCard: makeCard('d1', 'lite_metal', 'DOUBLE'),
      askedPlayerIds: ['p1'],
    };
    const snap = extractStageFxSnapshot(
      makeState({ phase: 'AUCTION_DOUBLE_OFFER', round: 1, auction })
    );
    expect(snap.auctionKind).toBe('DOUBLE_OFFER');
    expect(snap.auctionKey).toBe('1:DOUBLE_OFFER:d1');
    expect(snap.lotCardIds).toEqual(['d1']);
    expect(snap.lotArtistId).toBe('lite_metal');
  });

  it('extracts lastAuctionResult, unauctionedRoundEndCards, and roundSummaries counts', () => {
    const lastAuctionResult = makeResult();
    const state = makeState({
      phase: 'ROUND_SUMMARY',
      round: 2,
      lastAuctionResult,
      unauctionedRoundEndCards: [makeCard('u1', 'lite_metal', 'OPEN')],
      roundSummaries: [makeSummary(1, [20, 0, 10]), makeSummary(2, [30, 10, 0])],
    });
    const snap = extractStageFxSnapshot(state);
    expect(snap.lastResultKey).toBe(buildAuctionResultKey(lastAuctionResult));
    expect(snap.unauctionedCount).toBe(1);
    expect(snap.summaryCount).toBe(2);
  });
});

describe('deriveStageFxEvents', () => {
  it('returns [] on silent mount seed (prev === null) or when next phase is LOBBY', () => {
    const activeState = makeState({
      phase: 'AUCTION_OPEN',
      round: 1,
      auction: {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [makeCard('c1', 'lite_metal', 'OPEN')],
        currentBid: 10,
        highestBidderId: 'p2',
        passedPlayerIds: [],
        gavelStage: 1,
      },
      lastAuctionResult: makeResult(),
      unauctionedRoundEndCards: [makeCard('u1')],
      roundSummaries: [makeSummary(1, [30, 0, 0])],
    });
    const activeSnap = extractStageFxSnapshot(activeState);
    expect(deriveStageFxEvents(null, activeSnap, activeState, 'p1')).toEqual([]);

    const lobbyState = makeState({ phase: 'LOBBY', round: 0 });
    const lobbySnap = extractStageFxSnapshot(lobbyState);
    expect(deriveStageFxEvents(activeSnap, lobbySnap, lobbyState, 'p1')).toEqual([]);
  });

  it('emits AUCTION_STINGER for all 5 styles and DOUBLE_OFFER pairing, without re-emitting on bids', () => {
    const idleState = makeState({ phase: 'AWAITING_CARD_PLAY', round: 1, auction: null });
    const idleSnap = extractStageFxSnapshot(idleState);

    const cases: Array<{
      auction: SanitizedAuctionState;
      phase: SanitizedGameState['phase'];
      expectedType: AuctionType;
      expectedArtist: ArtistId;
      expectedKey: string;
    }> = [
      {
        auction: {
          kind: 'OPEN',
          auctioneerId: 'p1',
          lotCards: [makeCard('o1', 'lite_metal', 'OPEN')],
          currentBid: 0,
          highestBidderId: null,
          passedPlayerIds: [],
        },
        phase: 'AUCTION_OPEN',
        expectedType: 'OPEN',
        expectedArtist: 'lite_metal',
        expectedKey: 'stinger:1:OPEN:o1',
      },
      {
        auction: {
          kind: 'ONCE_AROUND',
          auctioneerId: 'p1',
          lotCards: [makeCard('oa1', 'yoko', 'ONCE_AROUND')],
          turnQueue: ['p2', 'p3', 'p1'],
          queueIndex: 0,
          currentBid: 0,
          highestBidderId: null,
          actions: {},
        },
        phase: 'AUCTION_ONCE_AROUND',
        expectedType: 'ONCE_AROUND',
        expectedArtist: 'yoko',
        expectedKey: 'stinger:1:ONCE_AROUND:oa1',
      },
      {
        auction: {
          kind: 'HIDDEN',
          auctioneerId: 'p1',
          lotCards: [makeCard('h1', 'christin_p', 'HIDDEN')],
          submittedPlayerIds: [],
          mySubmittedBid: null,
        },
        phase: 'AUCTION_HIDDEN',
        expectedType: 'HIDDEN',
        expectedArtist: 'christin_p',
        expectedKey: 'stinger:1:HIDDEN:h1',
      },
      {
        auction: {
          kind: 'FIXED_PRICE',
          auctioneerId: 'p1',
          lotCards: [makeCard('f1', 'karl_gitter', 'FIXED_PRICE')],
          substep: 'SET_PRICE',
          price: null,
          turnQueue: ['p2', 'p3'],
          queueIndex: 0,
          passedPlayerIds: [],
        },
        phase: 'AUCTION_FIXED_PRICE',
        expectedType: 'FIXED_PRICE',
        expectedArtist: 'karl_gitter',
        expectedKey: 'stinger:1:FIXED_PRICE:f1',
      },
      {
        auction: {
          kind: 'DOUBLE_OFFER',
          initiatorId: 'p1',
          offerTurnPlayerId: 'p2',
          firstCard: makeCard('d1', 'krypto', 'DOUBLE'),
          askedPlayerIds: ['p1'],
        },
        phase: 'AUCTION_DOUBLE_OFFER',
        expectedType: 'DOUBLE',
        expectedArtist: 'krypto',
        expectedKey: 'stinger:1:DOUBLE_OFFER:d1',
      },
    ];

    for (const c of cases) {
      const nextState = makeState({ phase: c.phase, round: 1, auction: c.auction });
      const nextSnap = extractStageFxSnapshot(nextState);
      const events = deriveStageFxEvents(idleSnap, nextSnap, nextState, 'p1');
      expect(events).toEqual([
        {
          kind: 'AUCTION_STINGER',
          key: c.expectedKey,
          auctionType: c.expectedType,
          artistId: c.expectedArtist,
        },
      ]);
    }

    // Pairing DOUBLE_OFFER into a 2-card auction sets isDoublePair: true
    const doubleOfferState = makeState({
      phase: 'AUCTION_DOUBLE_OFFER',
      round: 1,
      auction: {
        kind: 'DOUBLE_OFFER',
        initiatorId: 'p1',
        offerTurnPlayerId: 'p2',
        firstCard: makeCard('d1', 'krypto', 'DOUBLE'),
        askedPlayerIds: ['p1'],
      },
    });
    const doubleOfferSnap = extractStageFxSnapshot(doubleOfferState);
    const pairedState = makeState({
      phase: 'AUCTION_OPEN',
      round: 1,
      auction: {
        kind: 'OPEN',
        auctioneerId: 'p2',
        lotCards: [makeCard('d1', 'krypto', 'DOUBLE'), makeCard('o2', 'krypto', 'OPEN')],
        currentBid: 0,
        highestBidderId: null,
        passedPlayerIds: [],
      },
    });
    const pairedSnap = extractStageFxSnapshot(pairedState);
    expect(deriveStageFxEvents(doubleOfferSnap, pairedSnap, pairedState, 'p1')).toEqual([
      {
        kind: 'AUCTION_STINGER',
        key: 'stinger:1:OPEN:d1,o2',
        auctionType: 'OPEN',
        artistId: 'krypto',
        isDoublePair: true,
      },
    ]);

    // Bid updates within the same auction must NOT re-emit AUCTION_STINGER
    const bidState = makeState({
      phase: 'AUCTION_OPEN',
      round: 1,
      auction: {
        kind: 'OPEN',
        auctioneerId: 'p2',
        lotCards: [makeCard('d1', 'krypto', 'DOUBLE'), makeCard('o2', 'krypto', 'OPEN')],
        currentBid: 15,
        highestBidderId: 'p3',
        passedPlayerIds: [],
        gavelStage: 0,
      },
    });
    const bidSnap = extractStageFxSnapshot(bidState);
    expect(deriveStageFxEvents(pairedSnap, bidSnap, bidState, 'p1')).toEqual([]);
  });

  it('emits GAVEL_CALL for 0 -> 1 and 1 -> 2 only when advancing in the same OPEN auction', () => {
    const baseAuction = (gavelStage: 0 | 1 | 2, cardId = 'c1'): SanitizedAuctionState => ({
      kind: 'OPEN',
      auctioneerId: 'p1',
      lotCards: [makeCard(cardId, 'lite_metal', 'OPEN')],
      currentBid: 20,
      highestBidderId: 'p2',
      passedPlayerIds: [],
      gavelStage,
    });

    const s0 = makeState({ phase: 'AUCTION_OPEN', round: 1, auction: baseAuction(0) });
    const s1 = makeState({ phase: 'AUCTION_OPEN', round: 1, auction: baseAuction(1) });
    const s2 = makeState({ phase: 'AUCTION_OPEN', round: 1, auction: baseAuction(2) });

    const snap0 = extractStageFxSnapshot(s0);
    const snap1 = extractStageFxSnapshot(s1);
    const snap2 = extractStageFxSnapshot(s2);

    expect(deriveStageFxEvents(snap0, snap1, s1, 'p1')).toEqual([
      { kind: 'GAVEL_CALL', key: 'gavel:1:OPEN:c1:1', stage: 1 },
    ]);
    expect(deriveStageFxEvents(snap1, snap2, s2, 'p1')).toEqual([
      { kind: 'GAVEL_CALL', key: 'gavel:1:OPEN:c1:2', stage: 2 },
    ]);
    // Same stage does not re-emit
    expect(deriveStageFxEvents(snap1, snap1, s1, 'p1')).toEqual([]);
    // Resetting gavelStage downward does not emit
    expect(deriveStageFxEvents(snap2, snap0, s0, 'p1')).toEqual([]);

    // Different auction key starting already at gavelStage 1 emits stinger, NOT GAVEL_CALL
    const otherStage1 = makeState({
      phase: 'AUCTION_OPEN',
      round: 1,
      auction: baseAuction(1, 'c2'),
    });
    const otherEvents = deriveStageFxEvents(
      snap0,
      extractStageFxSnapshot(otherStage1),
      otherStage1,
      'p1'
    );
    expect(otherEvents.some((e) => e.kind === 'GAVEL_CALL')).toBe(false);
    expect(otherEvents.some((e) => e.kind === 'AUCTION_STINGER')).toBe(true);
  });

  it('emits GAVEL_SOLD once per unique result key for sales, self-buys, viewer wins, and no-sales', () => {
    const prevState = makeState({ phase: 'AUCTION_OPEN', round: 1 });
    const prevSnap = extractStageFxSnapshot(prevState);

    const viewerWinRes = makeResult({
      winnerId: 'p2',
      auctioneerId: 'p1',
      price: 40,
      paidToBank: false,
      lotCards: [makeCard('c1', 'yoko', 'OPEN')],
    });
    const winState = makeState({
      phase: 'AWAITING_CARD_PLAY',
      round: 1,
      lastAuctionResult: viewerWinRes,
    });
    const winSnap = extractStageFxSnapshot(winState);
    const winKey = buildAuctionResultKey(viewerWinRes);

    expect(deriveStageFxEvents(prevSnap, winSnap, winState, 'p2')).toEqual([
      {
        kind: 'GAVEL_SOLD',
        key: `sold:${winKey}`,
        price: 40,
        artistId: 'yoko',
        winnerId: 'p2',
        sellerId: 'p1',
        paidToBank: false,
        isNoSale: false,
        isViewerWin: true,
      },
    ]);
    // Another viewer sees isViewerWin: false
    expect(deriveStageFxEvents(prevSnap, winSnap, winState, 'p3')[0]).toMatchObject({
      kind: 'GAVEL_SOLD',
      isViewerWin: false,
    });
    // Same result key does NOT re-emit
    expect(deriveStageFxEvents(winSnap, winSnap, winState, 'p2')).toEqual([]);

    // Self-buy pays bank
    const selfBuyRes = makeResult({
      winnerId: 'p1',
      auctioneerId: 'p1',
      price: 15,
      paidToBank: true,
      lotCards: [makeCard('c2', 'krypto', 'OPEN')],
    });
    const selfBuyState = makeState({
      phase: 'AWAITING_CARD_PLAY',
      round: 1,
      lastAuctionResult: selfBuyRes,
    });
    const selfBuyEvents = deriveStageFxEvents(
      winSnap,
      extractStageFxSnapshot(selfBuyState),
      selfBuyState,
      'p1'
    );
    expect(selfBuyEvents).toEqual([
      {
        kind: 'GAVEL_SOLD',
        key: `sold:${buildAuctionResultKey(selfBuyRes)}`,
        price: 15,
        artistId: 'krypto',
        winnerId: 'p1',
        sellerId: 'p1',
        paidToBank: true,
        isNoSale: false,
        isViewerWin: true,
      },
    ]);

    // No-sale (price 0, winner === auctioneer) sets isNoSale: true and isViewerWin: false
    const noSaleRes = makeResult({
      winnerId: 'p1',
      auctioneerId: 'p1',
      price: 0,
      paidToBank: false,
      lotCards: [makeCard('c3', 'christin_p', 'OPEN')],
    });
    const noSaleState = makeState({
      phase: 'AWAITING_CARD_PLAY',
      round: 1,
      lastAuctionResult: noSaleRes,
    });
    const noSaleEvents = deriveStageFxEvents(
      extractStageFxSnapshot(selfBuyState),
      extractStageFxSnapshot(noSaleState),
      noSaleState,
      'p1'
    );
    expect(noSaleEvents).toEqual([
      {
        kind: 'GAVEL_SOLD',
        key: `sold:${buildAuctionResultKey(noSaleRes)}`,
        price: 0,
        artistId: 'christin_p',
        winnerId: 'p1',
        sellerId: 'p1',
        paidToBank: false,
        isNoSale: true,
        isViewerWin: false,
      },
    ]);
  });

  it('emits FIFTH_CARD_SLAM when unauctionedRoundEndCards increases or entering ROUND_SUMMARY via limit', () => {
    const prevState = makeState({ phase: 'AWAITING_CARD_PLAY', round: 2 });
    const prevSnap = extractStageFxSnapshot(prevState);

    const limitCard = makeCard('lim1', 'lite_metal', 'OPEN');
    const summaryState = makeState({
      phase: 'ROUND_SUMMARY',
      round: 2,
      unauctionedRoundEndCards: [limitCard],
      roundArtistCounts: {
        lite_metal: 5,
        yoko: 2,
        christin_p: 1,
        karl_gitter: 0,
        krypto: 0,
      },
    });
    const summarySnap = extractStageFxSnapshot(summaryState);

    expect(deriveStageFxEvents(prevSnap, summarySnap, summaryState, 'p1')).toEqual([
      {
        kind: 'FIFTH_CARD_SLAM',
        key: 'fifth:2:lim1',
        round: 2,
        artistId: 'lite_metal',
        count: 5,
        limit: 5,
      },
    ]);

    // Also fires when entering ROUND_SUMMARY even if prev already had the unauctioned card
    const preLimitState = makeState({
      phase: 'AWAITING_CARD_PLAY',
      round: 2,
      unauctionedRoundEndCards: [limitCard],
      roundArtistCounts: {
        lite_metal: 6,
        yoko: 2,
        christin_p: 1,
        karl_gitter: 0,
        krypto: 0,
      },
    });
    const eventsOnEnter = deriveStageFxEvents(
      extractStageFxSnapshot(preLimitState),
      summarySnap,
      {
        ...summaryState,
        roundArtistCounts: {
          lite_metal: 6,
          yoko: 2,
          christin_p: 1,
          karl_gitter: 0,
          krypto: 0,
        },
      },
      'p1'
    );
    expect(eventsOnEnter).toEqual([
      {
        kind: 'FIFTH_CARD_SLAM',
        key: 'fifth:2:lim1',
        round: 2,
        artistId: 'lite_metal',
        count: 6,
        limit: 5,
      },
    ]);
  });

  it('emits SEASON_PAYOUT_COINS only when a new summary has positive total earned', () => {
    const prevState = makeState({ phase: 'AWAITING_CARD_PLAY', round: 1, roundSummaries: [] });
    const prevSnap = extractStageFxSnapshot(prevState);

    const paidState = makeState({
      phase: 'ROUND_SUMMARY',
      round: 1,
      roundSummaries: [makeSummary(1, [60, 0, 20])],
    });
    const paidSnap = extractStageFxSnapshot(paidState);
    expect(deriveStageFxEvents(prevSnap, paidSnap, paidState, 'p1')).toEqual([
      {
        kind: 'SEASON_PAYOUT_COINS',
        key: 'payout:1:1',
        round: 1,
        totalEarned: 80,
      },
    ]);

    // Does not re-emit when summary count is unchanged
    expect(deriveStageFxEvents(paidSnap, paidSnap, paidState, 'p1')).toEqual([]);

    // Skips when total earned is 0
    const zeroState = makeState({
      phase: 'ROUND_SUMMARY',
      round: 2,
      roundSummaries: [makeSummary(1, [60, 0, 20]), makeSummary(2, [0, 0, 0])],
    });
    expect(
      deriveStageFxEvents(paidSnap, extractStageFxSnapshot(zeroState), zeroState, 'p1')
    ).toEqual([]);
  });
});
