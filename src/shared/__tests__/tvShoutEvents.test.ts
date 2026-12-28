import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { applyGameAction, createLobbyState, startNewGame } from '../engine';
import { deriveTvShoutEvents, extractTvShoutSnapshot } from '../tvShoutEvents';
import { Card, GameState, SanitizedAuctionState, SanitizedGameState } from '../types';

function makeCard(id: string, auctionType: Card['auctionType'] = 'OPEN'): Card {
  return {
    id,
    artist: 'lite_metal',
    auctionType,
    title: `Work ${id}`,
    artSeed: 1,
  };
}

function makeBaseState(
  phase: SanitizedGameState['phase'],
  auction: SanitizedAuctionState | null,
  lastAuctionResult?: SanitizedGameState['lastAuctionResult']
): SanitizedGameState {
  const base = createLobbyState(DEFAULT_CONFIG_FOR_MODE.STANDARD);
  return {
    ...base,
    phase,
    round: 1,
    deckCount: base.deck.length,
    beatQueueLength: base.beatQueue.length,
    players: [
      {
        id: 'p1',
        name: 'Alice',
        joinOrder: 1,
        seatIndex: 0,
        cash: null,
        hand: [],
        handCount: 8,
        roundPaintings: [],
        totalPaintingsSold: 0,
        connected: true,
      },
      {
        id: 'p2',
        name: 'Bob',
        joinOrder: 2,
        seatIndex: 1,
        cash: null,
        hand: [],
        handCount: 8,
        roundPaintings: [],
        totalPaintingsSold: 0,
        connected: true,
      },
      {
        id: 'p3',
        name: 'Carol',
        joinOrder: 3,
        seatIndex: 2,
        cash: null,
        hand: [],
        handCount: 8,
        roundPaintings: [],
        totalPaintingsSold: 0,
        connected: true,
      },
    ],
    auction,
    lastAuctionResult: lastAuctionResult ?? null,
  };
}

describe('tvShoutEvents', () => {
  it('stays silent on initial mount (prev === null) and in LOBBY', () => {
    const openState = makeBaseState('AUCTION_OPEN', {
      kind: 'OPEN',
      auctioneerId: 'p1',
      lotCards: [makeCard('c1', 'OPEN')],
      currentBid: 20,
      highestBidderId: 'p2',
      passedPlayerIds: [],
      gavelStage: 0,
    });
    const openSnap = extractTvShoutSnapshot(openState);
    expect(deriveTvShoutEvents(null, openSnap, openState)).toEqual([]);

    const lobbyState = makeBaseState('LOBBY', null);
    const lobbySnap = extractTvShoutSnapshot(lobbyState);
    expect(deriveTvShoutEvents(openSnap, lobbySnap, lobbyState)).toEqual([]);
  });

  describe('OPEN auction', () => {
    it('emits BID with amount & delta, PASS only for newly passed, and gavel warnings', () => {
      const card = makeCard('open-1', 'OPEN');
      const s0 = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [card],
        currentBid: 0,
        highestBidderId: null,
        passedPlayerIds: [],
        gavelStage: 0,
      });
      const snap0 = extractTvShoutSnapshot(s0);

      // First bid: 0 -> 15
      const s1 = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [card],
        currentBid: 15,
        highestBidderId: 'p2',
        passedPlayerIds: [],
        gavelStage: 0,
      });
      const snap1 = extractTvShoutSnapshot(s1);
      expect(deriveTvShoutEvents(snap0, snap1, s1)).toMatchObject([
        { playerId: 'p2', kind: 'BID', amount: 15, delta: 15, tone: 'bid', highlight: true },
      ]);

      // Outbid 15 -> 25 + new pass by p3 + gavel once
      const s2 = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [card],
        currentBid: 25,
        highestBidderId: 'p2',
        passedPlayerIds: ['p3'],
        gavelStage: 1,
      });
      const snap2 = extractTvShoutSnapshot(s2);
      expect(deriveTvShoutEvents(snap1, snap2, s2)).toMatchObject([
        { playerId: 'p2', kind: 'BID', amount: 25, delta: 10, tone: 'bid', highlight: true },
        { playerId: 'p3', kind: 'PASS', tone: 'pass' },
        { playerId: 'p1', kind: 'GAVEL_ONCE', tone: 'gavel' },
      ]);

      // Existing pass by p3 does not re-emit; gavel twice emits on auctioneer
      const s3 = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [card],
        currentBid: 25,
        highestBidderId: 'p2',
        passedPlayerIds: ['p3'],
        gavelStage: 2,
      });
      const snap3 = extractTvShoutSnapshot(s3);
      expect(deriveTvShoutEvents(snap2, snap3, s3)).toMatchObject([
        { playerId: 'p1', kind: 'GAVEL_TWICE', tone: 'gavel', highlight: true },
      ]);
    });

    it('emits WON and GAVEL_SOLD when settling from gavelStage 2 with seller !== winner', () => {
      const card = makeCard('open-2', 'OPEN');
      const sGavel2 = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [card],
        currentBid: 30,
        highestBidderId: 'p2',
        passedPlayerIds: ['p3'],
        gavelStage: 2,
      });
      const snapGavel2 = extractTvShoutSnapshot(sGavel2);

      const sSold = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'OPEN',
        auctioneerId: 'p1',
        winnerId: 'p2',
        price: 30,
        paidToBank: false,
        lotCards: [card],
      });
      const snapSold = extractTvShoutSnapshot(sSold);
      expect(deriveTvShoutEvents(snapGavel2, snapSold, sSold)).toMatchObject([
        { playerId: 'p2', kind: 'WON', amount: 30, tone: 'win', highlight: true },
        { playerId: 'p1', kind: 'GAVEL_SOLD', tone: 'gavel', highlight: true },
      ]);

      // Duplicate lastResultKey does not re-emit
      expect(deriveTvShoutEvents(snapSold, snapSold, sSold)).toEqual([]);

      // When seller wins their own lot, GAVEL_SOLD is omitted
      const sSelfWin = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'OPEN',
        auctioneerId: 'p1',
        winnerId: 'p1',
        price: 30,
        paidToBank: true,
        lotCards: [card],
      });
      const snapSelfWin = extractTvShoutSnapshot(sSelfWin);
      expect(deriveTvShoutEvents(snapGavel2, snapSelfWin, sSelfWin)).toMatchObject([
        { playerId: 'p1', kind: 'WON', amount: 30, tone: 'win', highlight: true },
      ]);

      // When settling before gavelStage 2, GAVEL_SOLD is omitted
      const sGavel1 = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p1',
        lotCards: [card],
        currentBid: 30,
        highestBidderId: 'p2',
        passedPlayerIds: [],
        gavelStage: 1,
      });
      expect(deriveTvShoutEvents(extractTvShoutSnapshot(sGavel1), snapSold, sSold)).toMatchObject([
        { playerId: 'p2', kind: 'WON', amount: 30, tone: 'win', highlight: true },
      ]);
    });
  });

  describe('ONCE_AROUND auction', () => {
    it('emits BID (with delta) and PASS for newly added actions only', () => {
      const card = makeCard('once-1', 'ONCE_AROUND');
      const s0 = makeBaseState('AUCTION_ONCE_AROUND', {
        kind: 'ONCE_AROUND',
        auctioneerId: 'p1',
        lotCards: [card],
        turnQueue: ['p2', 'p3', 'p1'],
        queueIndex: 0,
        currentBid: 0,
        highestBidderId: null,
        actions: {},
      });
      const snap0 = extractTvShoutSnapshot(s0);

      const s1 = makeBaseState('AUCTION_ONCE_AROUND', {
        kind: 'ONCE_AROUND',
        auctioneerId: 'p1',
        lotCards: [card],
        turnQueue: ['p2', 'p3', 'p1'],
        queueIndex: 1,
        currentBid: 12,
        highestBidderId: 'p2',
        actions: { p2: { type: 'BID', amount: 12 } },
      });
      const snap1 = extractTvShoutSnapshot(s1);
      expect(deriveTvShoutEvents(snap0, snap1, s1)).toMatchObject([
        { playerId: 'p2', kind: 'BID', amount: 12, delta: 12, tone: 'bid', highlight: true },
      ]);

      // Existing p2 bid must not re-emit; p3 pass and p1 higher bid emit with delta against prev currentBid (12)
      const s2 = makeBaseState('AUCTION_ONCE_AROUND', {
        kind: 'ONCE_AROUND',
        auctioneerId: 'p1',
        lotCards: [card],
        turnQueue: ['p2', 'p3', 'p1'],
        queueIndex: 3,
        currentBid: 20,
        highestBidderId: 'p1',
        actions: {
          p2: { type: 'BID', amount: 12 },
          p3: { type: 'PASS' },
          p1: { type: 'BID', amount: 20 },
        },
      });
      const snap2 = extractTvShoutSnapshot(s2);
      const events2 = deriveTvShoutEvents(snap1, snap2, s2);
      expect(events2).toHaveLength(2);
      expect(events2).toMatchObject([
        { playerId: 'p3', kind: 'PASS', tone: 'pass' },
        { playerId: 'p1', kind: 'BID', amount: 20, delta: 8, tone: 'bid', highlight: true },
      ]);
    });
  });

  describe('HIDDEN (blind bid) auction', () => {
    it('emits BLIND_LOCK without revealing amounts', () => {
      const card = makeCard('blind-1', 'HIDDEN');
      const s0 = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1'],
        mySubmittedBid: null,
      });
      const s1 = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1', 'p2'],
        mySubmittedBid: 42,
      });
      const events = deriveTvShoutEvents(
        extractTvShoutSnapshot(s0),
        extractTvShoutSnapshot(s1),
        s1
      );
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ playerId: 'p2', kind: 'BLIND_LOCK', tone: 'lock' });
      expect(events[0].amount).toBeUndefined();
      expect(events[0].delta).toBeUndefined();
    });

    it('emits simultaneous BLIND_REVEAL_BID on entering tie rebid with highlight on tied players, then rebid BID/PASS', () => {
      const card = makeCard('blind-tie', 'HIDDEN');
      const sLocked = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1', 'p2'],
        mySubmittedBid: null,
      });
      const snapLocked = extractTvShoutSnapshot(sLocked);

      const sTie = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1', 'p2', 'p3'],
        mySubmittedBid: null,
        revealedBids: { p1: 20, p2: 20, p3: 5 },
        rebid: {
          tiedPlayerIds: ['p1', 'p2'],
          baseBid: 20,
          minBid: 21,
          currentBid: 20,
          highestBidderId: null,
          passedPlayerIds: [],
        },
      });
      const snapTie = extractTvShoutSnapshot(sTie);
      expect(deriveTvShoutEvents(snapLocked, snapTie, sTie)).toMatchObject([
        { playerId: 'p1', kind: 'BLIND_REVEAL_BID', amount: 20, tone: 'win', highlight: true },
        { playerId: 'p2', kind: 'BLIND_REVEAL_BID', amount: 20, tone: 'win', highlight: true },
        { playerId: 'p3', kind: 'BLIND_REVEAL_BID', amount: 5, tone: 'bid', highlight: false },
      ]);

      // Tie-rebid raise & pass
      const sRebid = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1', 'p2', 'p3'],
        mySubmittedBid: null,
        revealedBids: { p1: 20, p2: 20, p3: 5 },
        rebid: {
          tiedPlayerIds: ['p1', 'p2'],
          baseBid: 20,
          minBid: 21,
          currentBid: 25,
          highestBidderId: 'p2',
          passedPlayerIds: ['p1'],
        },
      });
      const snapRebid = extractTvShoutSnapshot(sRebid);
      expect(deriveTvShoutEvents(snapTie, snapRebid, sRebid)).toMatchObject([
        { playerId: 'p2', kind: 'BID', amount: 25, delta: 5, tone: 'bid', highlight: true },
        { playerId: 'p1', kind: 'PASS', tone: 'pass' },
      ]);
    });

    it('emits simultaneous BLIND_REVEAL_BID on final settlement with highlight on winner only', () => {
      const card = makeCard('blind-win', 'HIDDEN');
      const sLocked = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1', 'p2', 'p3'],
        mySubmittedBid: null,
      });
      const sSettled = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'HIDDEN',
        auctioneerId: 'p1',
        winnerId: 'p3',
        price: 35,
        paidToBank: false,
        lotCards: [card],
        hiddenBidsRevealed: { p1: 10, p2: 20, p3: 35 },
      });
      expect(
        deriveTvShoutEvents(
          extractTvShoutSnapshot(sLocked),
          extractTvShoutSnapshot(sSettled),
          sSettled
        )
      ).toMatchObject([
        { playerId: 'p1', kind: 'BLIND_REVEAL_BID', amount: 10, tone: 'bid', highlight: false },
        { playerId: 'p2', kind: 'BLIND_REVEAL_BID', amount: 20, tone: 'bid', highlight: false },
        { playerId: 'p3', kind: 'BLIND_REVEAL_BID', amount: 35, tone: 'win', highlight: true },
      ]);

      // All-$0 blind no-sale highlights no winner
      const sNoSale = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'HIDDEN',
        auctioneerId: 'p1',
        winnerId: 'p1',
        price: 0,
        paidToBank: false,
        lotCards: [card],
        hiddenBidsRevealed: { p1: 0, p2: 0, p3: 0 },
      });
      expect(
        deriveTvShoutEvents(
          extractTvShoutSnapshot(sLocked),
          extractTvShoutSnapshot(sNoSale),
          sNoSale
        )
      ).toMatchObject([
        { playerId: 'p1', kind: 'BLIND_REVEAL_BID', amount: 0, tone: 'bid', highlight: false },
        { playerId: 'p2', kind: 'BLIND_REVEAL_BID', amount: 0, tone: 'bid', highlight: false },
        { playerId: 'p3', kind: 'BLIND_REVEAL_BID', amount: 0, tone: 'bid', highlight: false },
      ]);
    });
  });

  describe('FIXED_PRICE auction', () => {
    it('emits FIXED_ASK, PASS, and FIXED_BUY when a non-seller buys', () => {
      const card = makeCard('fixed-1', 'FIXED_PRICE');
      const sSet = makeBaseState('AUCTION_FIXED_PRICE', {
        kind: 'FIXED_PRICE',
        auctioneerId: 'p1',
        lotCards: [card],
        substep: 'SET_PRICE',
        price: null,
        turnQueue: ['p2', 'p3'],
        queueIndex: 0,
        passedPlayerIds: [],
      });
      const snapSet = extractTvShoutSnapshot(sSet);

      const sOffer = makeBaseState('AUCTION_FIXED_PRICE', {
        kind: 'FIXED_PRICE',
        auctioneerId: 'p1',
        lotCards: [card],
        substep: 'OFFER_AROUND',
        price: 28,
        turnQueue: ['p2', 'p3'],
        queueIndex: 0,
        passedPlayerIds: [],
      });
      const snapOffer = extractTvShoutSnapshot(sOffer);
      expect(deriveTvShoutEvents(snapSet, snapOffer, sOffer)).toMatchObject([
        { playerId: 'p1', kind: 'FIXED_ASK', amount: 28, tone: 'ask', highlight: true },
      ]);

      const sPass = makeBaseState('AUCTION_FIXED_PRICE', {
        kind: 'FIXED_PRICE',
        auctioneerId: 'p1',
        lotCards: [card],
        substep: 'OFFER_AROUND',
        price: 28,
        turnQueue: ['p2', 'p3'],
        queueIndex: 1,
        passedPlayerIds: ['p2'],
      });
      const snapPass = extractTvShoutSnapshot(sPass);
      expect(deriveTvShoutEvents(snapOffer, snapPass, sPass)).toMatchObject([
        { playerId: 'p2', kind: 'PASS', tone: 'pass' },
      ]);

      const sBuy = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'FIXED_PRICE',
        auctioneerId: 'p1',
        winnerId: 'p3',
        price: 28,
        paidToBank: false,
        lotCards: [card],
      });
      expect(deriveTvShoutEvents(snapPass, extractTvShoutSnapshot(sBuy), sBuy)).toMatchObject([
        { playerId: 'p3', kind: 'FIXED_BUY', amount: 28, tone: 'win', highlight: true },
      ]);

      // Seller forced self-buy pays bank and emits WON (not FIXED_BUY)
      const sForcedBuy = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'FIXED_PRICE',
        auctioneerId: 'p1',
        winnerId: 'p1',
        price: 28,
        paidToBank: true,
        lotCards: [card],
      });
      expect(
        deriveTvShoutEvents(snapPass, extractTvShoutSnapshot(sForcedBuy), sForcedBuy)
      ).toMatchObject([{ playerId: 'p1', kind: 'WON', amount: 28, tone: 'win', highlight: true }]);
    });
  });

  describe('DOUBLE_OFFER auction', () => {
    it('emits DOUBLE_OFFER, PASS on decline, DOUBLE_TAKEOVER on pairing, and NO_SALE', () => {
      const first = makeCard('dbl-1', 'DOUBLE');
      const second = makeCard('open-pair', 'OPEN');
      const sBefore = makeBaseState('AWAITING_CARD_PLAY', null);
      const snapBefore = extractTvShoutSnapshot(sBefore);

      const sOffer0 = makeBaseState('AUCTION_DOUBLE_OFFER', {
        kind: 'DOUBLE_OFFER',
        initiatorId: 'p1',
        offerTurnPlayerId: 'p2',
        firstCard: first,
        askedPlayerIds: [],
      });
      const snapOffer0 = extractTvShoutSnapshot(sOffer0);
      expect(deriveTvShoutEvents(snapBefore, snapOffer0, sOffer0)).toMatchObject([
        { playerId: 'p1', kind: 'DOUBLE_OFFER', tone: 'double' },
      ]);

      // p2 declines pairing -> PASS on p2
      const sOffer1 = makeBaseState('AUCTION_DOUBLE_OFFER', {
        kind: 'DOUBLE_OFFER',
        initiatorId: 'p1',
        offerTurnPlayerId: 'p3',
        firstCard: first,
        askedPlayerIds: ['p2'],
      });
      const snapOffer1 = extractTvShoutSnapshot(sOffer1);
      expect(deriveTvShoutEvents(snapOffer0, snapOffer1, sOffer1)).toMatchObject([
        { playerId: 'p2', kind: 'PASS', tone: 'pass' },
      ]);

      // p3 pairs -> DOUBLE_TAKEOVER on p3
      const sPaired = makeBaseState('AUCTION_OPEN', {
        kind: 'OPEN',
        auctioneerId: 'p3',
        lotCards: [first, second],
        currentBid: 0,
        highestBidderId: null,
        passedPlayerIds: [],
        gavelStage: 0,
      });
      expect(
        deriveTvShoutEvents(snapOffer1, extractTvShoutSnapshot(sPaired), sPaired)
      ).toMatchObject([
        { playerId: 'p3', kind: 'DOUBLE_TAKEOVER', tone: 'double', highlight: true },
      ]);

      // All decline -> initiator takes free (NO_SALE)
      const sNoSale = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'DOUBLE',
        auctioneerId: 'p1',
        winnerId: 'p1',
        price: 0,
        paidToBank: false,
        lotCards: [first],
      });
      expect(
        deriveTvShoutEvents(snapOffer1, extractTvShoutSnapshot(sNoSale), sNoSale)
      ).toMatchObject([{ playerId: 'p1', kind: 'NO_SALE', tone: 'pass' }]);
    });
  });

  describe('engine blind bid settlement announcement', () => {
    it('sorts revealed bids descending in announcement.subtitle', () => {
      const hiddenCard = makeCard('hidden-sort', 'HIDDEN');
      const spareCard = makeCard('spare-open', 'OPEN');
      const startRes = startNewGame({
        players: [
          { id: 'p1', name: 'Alice' },
          { id: 'p2', name: 'Bob' },
          { id: 'p3', name: 'Carol' },
          { id: 'p4', name: 'Dave' },
        ],
        config: {
          ...DEFAULT_CONFIG_FOR_MODE.STANDARD,
          timersEnabled: false,
          pauseOnAuctionResult: true,
        },
      });
      if (!startRes.ok) throw new Error(startRes.error);

      let state: GameState = startRes.state;
      state.players[0].hand = [hiddenCard, spareCard];

      const mustApply = (action: Parameters<typeof applyGameAction>[1]): GameState => {
        const res = applyGameAction(state, action);
        if (!res.ok) throw new Error(`Expected ok, got error: ${res.error}`);
        return res.state;
      };

      state = mustApply({ type: 'PLAY_CARD', playerId: 'p1', cardId: hiddenCard.id });
      state = mustApply({ type: 'HIDDEN_SUBMIT_BID', playerId: 'p1', amount: 10 });
      state = mustApply({ type: 'HIDDEN_SUBMIT_BID', playerId: 'p2', amount: 40 });
      state = mustApply({ type: 'HIDDEN_SUBMIT_BID', playerId: 'p3', amount: 5 });
      state = mustApply({ type: 'HIDDEN_SUBMIT_BID', playerId: 'p4', amount: 25 });

      const subtitle = state.announcement?.subtitle ?? '';
      const listMatch = subtitle.match(/\s\[(\[\d+\].+)\]$/);
      expect(listMatch, `expected bid list [...] in subtitle: ${subtitle}`).not.toBeNull();
      const bidList = listMatch![1];
      const amounts = Array.from(bidList.matchAll(/\$(\d+)/g)).map((m) => Number(m[1]));

      expect(amounts).toEqual([40, 25, 10, 5]);
      expect(bidList).toBe('[2] Bob: $40, [4] Dave: $25, [1] Alice: $10, [3] Carol: $5');
    });

    it('emits WON (not stale BLIND_REVEAL_BID shouts) when settling a tie rebid', () => {
      const card = makeCard('hidden-rebid-shout', 'HIDDEN');
      const sRebid = makeBaseState('AUCTION_HIDDEN', {
        kind: 'HIDDEN',
        auctioneerId: 'p1',
        lotCards: [card],
        submittedPlayerIds: ['p1', 'p2', 'p3'],
        mySubmittedBid: null,
        revealedBids: { p1: 10, p2: 22, p3: 22 },
        rebid: {
          tiedPlayerIds: ['p2', 'p3'],
          baseBid: 22,
          minBid: 23,
          currentBid: 26,
          highestBidderId: 'p3',
          passedPlayerIds: [],
          rebidBids: { p2: 24, p3: 26 },
        },
      });
      const snapRebid = extractTvShoutSnapshot(sRebid);

      const sSettled = makeBaseState('AWAITING_CARD_PLAY', null, {
        round: 1,
        auctionType: 'HIDDEN',
        auctioneerId: 'p1',
        winnerId: 'p3',
        price: 26,
        paidToBank: false,
        lotCards: [card],
        hiddenBidsRevealed: { p2: 24, p3: 26 },
        wasTieRebid: true,
        note: 'Won tie rebid',
      });
      const events = deriveTvShoutEvents(snapRebid, extractTvShoutSnapshot(sSettled), sSettled);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        playerId: 'p3',
        kind: 'WON',
        amount: 26,
        tone: 'win',
        highlight: true,
      });
    });
  });
});
