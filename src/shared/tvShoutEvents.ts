import { buildAuctionResultKey } from './sfxCues';
import { SanitizedGameState } from './types';

export type TvShoutTone = 'bid' | 'pass' | 'gavel' | 'lock' | 'win' | 'double' | 'ask';

export type TvShoutKind =
  | 'BID'
  | 'PASS'
  | 'GAVEL_ONCE'
  | 'GAVEL_TWICE'
  | 'GAVEL_SOLD'
  | 'BLIND_LOCK'
  | 'BLIND_REVEAL_BID'
  | 'FIXED_ASK'
  | 'FIXED_BUY'
  | 'DOUBLE_OFFER'
  | 'DOUBLE_TAKEOVER'
  | 'WON'
  | 'NO_SALE';

export interface TvShoutEvent {
  id: string;
  playerId: string;
  kind: TvShoutKind;
  amount?: number;
  delta?: number;
  tone: TvShoutTone;
  highlight?: boolean;
  ttlMs: number;
}

export interface TvShoutSnapshot {
  phase: SanitizedGameState['phase'];
  round: number;
  auctionKey: string | null;
  auctionKind: SanitizedGameState['auction'] extends infer A
    ? A extends { kind: infer K }
      ? K | null
      : null
    : null;
  auctioneerId: string | null;
  currentBid: number;
  highestBidderId: string | null;
  gavelStage: number;
  passedPlayerIds: string[];
  onceActions: Record<string, { type: 'BID'; amount: number } | { type: 'PASS' }>;
  submittedPlayerIds: string[];
  fixedSubstep: 'SET_PRICE' | 'OFFER_AROUND' | null;
  fixedPrice: number | null;
  askedPlayerIds: string[];
  offerTurnPlayerId: string | null;
  hasRebid: boolean;
  rebidCurrentBid: number;
  rebidHighestBidderId: string | null;
  rebidPassedPlayerIds: string[];
  rebidRevealedBids: Record<string, number> | null;
  lastResultKey: string | null;
}

/**
 * Extracts strictly public, spectator-safe auction fields for TV shout bubbles.
 * Never reads player.cash or player.hand.
 */
export function extractTvShoutSnapshot(state: SanitizedGameState): TvShoutSnapshot {
  const auction = state.auction;
  let auctionKey: string | null = null;
  let auctionKind: TvShoutSnapshot['auctionKind'] = null;
  let auctioneerId: string | null = null;
  let currentBid = 0;
  let highestBidderId: string | null = null;
  let gavelStage = 0;
  let passedPlayerIds: string[] = [];
  let onceActions: TvShoutSnapshot['onceActions'] = {};
  let submittedPlayerIds: string[] = [];
  let fixedSubstep: TvShoutSnapshot['fixedSubstep'] = null;
  let fixedPrice: number | null = null;
  let askedPlayerIds: string[] = [];
  let offerTurnPlayerId: string | null = null;
  let hasRebid = false;
  let rebidCurrentBid = 0;
  let rebidHighestBidderId: string | null = null;
  let rebidPassedPlayerIds: string[] = [];
  let rebidRevealedBids: Record<string, number> | null = null;

  if (auction) {
    auctionKind = auction.kind;
    if (auction.kind === 'DOUBLE_OFFER') {
      auctioneerId = auction.initiatorId;
      auctionKey = `${state.round}:DOUBLE_OFFER:${auction.firstCard.id}`;
      askedPlayerIds = [...auction.askedPlayerIds];
      offerTurnPlayerId = auction.offerTurnPlayerId;
    } else {
      const lotIds = auction.lotCards.map((c) => c.id).join(',');
      auctioneerId = auction.auctioneerId;
      auctionKey = `${state.round}:${auction.kind}:${lotIds}`;
      if (auction.kind === 'OPEN') {
        currentBid = auction.currentBid;
        highestBidderId = auction.highestBidderId;
        gavelStage = auction.gavelStage ?? 0;
        passedPlayerIds = [...auction.passedPlayerIds];
      } else if (auction.kind === 'ONCE_AROUND') {
        currentBid = auction.currentBid;
        highestBidderId = auction.highestBidderId;
        onceActions = { ...auction.actions };
      } else if (auction.kind === 'HIDDEN') {
        submittedPlayerIds = [...auction.submittedPlayerIds];
        if (auction.rebid) {
          hasRebid = true;
          rebidCurrentBid = auction.rebid.currentBid;
          rebidHighestBidderId = auction.rebid.highestBidderId;
          rebidPassedPlayerIds = [...auction.rebid.passedPlayerIds];
          rebidRevealedBids = auction.revealedBids ? { ...auction.revealedBids } : null;
        }
      } else if (auction.kind === 'FIXED_PRICE') {
        fixedSubstep = auction.substep;
        fixedPrice = auction.price;
        passedPlayerIds = [...auction.passedPlayerIds];
      }
    }
  }

  return {
    phase: state.phase,
    round: state.round,
    auctionKey,
    auctionKind,
    auctioneerId,
    currentBid,
    highestBidderId,
    gavelStage,
    passedPlayerIds,
    onceActions,
    submittedPlayerIds,
    fixedSubstep,
    fixedPrice,
    askedPlayerIds,
    offerTurnPlayerId,
    hasRebid,
    rebidCurrentBid,
    rebidHighestBidderId,
    rebidPassedPlayerIds,
    rebidRevealedBids,
    lastResultKey: state.lastAuctionResult ? buildAuctionResultKey(state.lastAuctionResult) : null,
  };
}

/**
 * Pure state-diff function producing transient TV comic shout bubble events.
 * Returns [] when prev is null (mount/reconnect seed) or while in LOBBY.
 */
export function deriveTvShoutEvents(
  prev: TvShoutSnapshot | null,
  next: TvShoutSnapshot,
  state: SanitizedGameState
): TvShoutEvent[] {
  if (!prev || next.phase === 'LOBBY') {
    return [];
  }

  const events: TvShoutEvent[] = [];
  const sameAuction = Boolean(prev.auctionKey && prev.auctionKey === next.auctionKey);

  // 1. Entering a Double Offer OR pairing into a 2nd card takeover
  if (
    next.auctionKind === 'DOUBLE_OFFER' &&
    next.auctionKey !== prev.auctionKey &&
    next.auctioneerId
  ) {
    events.push({
      id: `double-offer:${next.auctionKey}`,
      playerId: next.auctioneerId,
      kind: 'DOUBLE_OFFER',
      tone: 'double',
      ttlMs: 2200,
    });
  } else if (
    prev.auctionKind === 'DOUBLE_OFFER' &&
    next.auctionKind &&
    next.auctionKind !== 'DOUBLE_OFFER' &&
    next.auctioneerId
  ) {
    events.push({
      id: `double-takeover:${next.auctionKey}`,
      playerId: next.auctioneerId,
      kind: 'DOUBLE_TAKEOVER',
      tone: 'double',
      highlight: true,
      ttlMs: 2400,
    });
  }

  // 2. Same-auction live bids, passes, locks, gavel warnings, and asks
  if (sameAuction) {
    switch (next.auctionKind) {
      case 'OPEN': {
        if (next.currentBid > prev.currentBid && next.highestBidderId) {
          events.push({
            id: `open-bid:${next.auctionKey}:${next.currentBid}:${next.highestBidderId}`,
            playerId: next.highestBidderId,
            kind: 'BID',
            amount: next.currentBid,
            delta: next.currentBid - prev.currentBid,
            tone: 'bid',
            highlight: true,
            ttlMs: 2400,
          });
        }
        const prevPassed = new Set(prev.passedPlayerIds);
        for (const pid of next.passedPlayerIds) {
          if (!prevPassed.has(pid)) {
            events.push({
              id: `open-pass:${next.auctionKey}:${next.currentBid}:${pid}`,
              playerId: pid,
              kind: 'PASS',
              tone: 'pass',
              ttlMs: 1800,
            });
          }
        }
        if (next.gavelStage > prev.gavelStage && next.auctioneerId) {
          if (next.gavelStage === 1) {
            events.push({
              id: `gavel-once:${next.auctionKey}:${next.currentBid}`,
              playerId: next.auctioneerId,
              kind: 'GAVEL_ONCE',
              tone: 'gavel',
              ttlMs: 2000,
            });
          } else if (next.gavelStage === 2) {
            events.push({
              id: `gavel-twice:${next.auctionKey}:${next.currentBid}`,
              playerId: next.auctioneerId,
              kind: 'GAVEL_TWICE',
              tone: 'gavel',
              highlight: true,
              ttlMs: 2000,
            });
          }
        }
        break;
      }

      case 'ONCE_AROUND': {
        for (const [pid, action] of Object.entries(next.onceActions)) {
          if (pid in prev.onceActions) continue;
          if (action.type === 'BID') {
            events.push({
              id: `once-bid:${next.auctionKey}:${pid}:${action.amount}`,
              playerId: pid,
              kind: 'BID',
              amount: action.amount,
              delta: Math.max(0, action.amount - prev.currentBid),
              tone: 'bid',
              highlight: true,
              ttlMs: 2400,
            });
          } else {
            events.push({
              id: `once-pass:${next.auctionKey}:${pid}`,
              playerId: pid,
              kind: 'PASS',
              tone: 'pass',
              ttlMs: 1800,
            });
          }
        }
        break;
      }

      case 'HIDDEN': {
        if (!next.hasRebid) {
          const prevSub = new Set(prev.submittedPlayerIds);
          for (const pid of next.submittedPlayerIds) {
            if (!prevSub.has(pid)) {
              events.push({
                id: `blind-lock:${next.auctionKey}:${pid}`,
                playerId: pid,
                kind: 'BLIND_LOCK',
                tone: 'lock',
                ttlMs: 1800,
              });
            }
          }
        } else if (!prev.hasRebid) {
          const revealed =
            next.rebidRevealedBids ??
            (state.auction?.kind === 'HIDDEN' ? state.auction.revealedBids : undefined);
          const tiedSet = new Set(
            state.auction?.kind === 'HIDDEN' && state.auction.rebid
              ? state.auction.rebid.tiedPlayerIds
              : []
          );
          if (revealed) {
            for (const p of state.players) {
              events.push({
                id: `blind-tie-reveal:${next.auctionKey}:${p.id}`,
                playerId: p.id,
                kind: 'BLIND_REVEAL_BID',
                amount: revealed[p.id] ?? 0,
                tone: tiedSet.has(p.id) ? 'win' : 'bid',
                highlight: tiedSet.has(p.id),
                ttlMs: 4200,
              });
            }
          }
        } else {
          if (
            next.rebidCurrentBid > prev.rebidCurrentBid &&
            next.rebidHighestBidderId
          ) {
            events.push({
              id: `rebid:${next.auctionKey}:${next.rebidCurrentBid}:${next.rebidHighestBidderId}`,
              playerId: next.rebidHighestBidderId,
              kind: 'BID',
              amount: next.rebidCurrentBid,
              delta: next.rebidCurrentBid - prev.rebidCurrentBid,
              tone: 'bid',
              highlight: true,
              ttlMs: 2400,
            });
          }
          const prevPassed = new Set(prev.rebidPassedPlayerIds);
          for (const pid of next.rebidPassedPlayerIds) {
            if (!prevPassed.has(pid)) {
              events.push({
                id: `rebid-pass:${next.auctionKey}:${next.rebidCurrentBid}:${pid}`,
                playerId: pid,
                kind: 'PASS',
                tone: 'pass',
                ttlMs: 1800,
              });
            }
          }
        }
        break;
      }

      case 'FIXED_PRICE': {
        if (
          prev.fixedSubstep === 'SET_PRICE' &&
          next.fixedSubstep === 'OFFER_AROUND' &&
          next.fixedPrice !== null &&
          next.auctioneerId
        ) {
          events.push({
            id: `fixed-ask:${next.auctionKey}:${next.fixedPrice}`,
            playerId: next.auctioneerId,
            kind: 'FIXED_ASK',
            amount: next.fixedPrice,
            tone: 'ask',
            highlight: true,
            ttlMs: 2600,
          });
        }
        const prevPassed = new Set(prev.passedPlayerIds);
        for (const pid of next.passedPlayerIds) {
          if (!prevPassed.has(pid)) {
            events.push({
              id: `fixed-pass:${next.auctionKey}:${pid}`,
              playerId: pid,
              kind: 'PASS',
              tone: 'pass',
              ttlMs: 1800,
            });
          }
        }
        break;
      }

      case 'DOUBLE_OFFER': {
        if (next.askedPlayerIds.length > prev.askedPlayerIds.length && prev.offerTurnPlayerId) {
          events.push({
            id: `double-pass:${next.auctionKey}:${next.askedPlayerIds.length}:${prev.offerTurnPlayerId}`,
            playerId: prev.offerTurnPlayerId,
            kind: 'PASS',
            tone: 'pass',
            ttlMs: 1800,
          });
        }
        break;
      }
    }
  }

  // 3. Sale settlement shout bubbles
  if (
    state.lastAuctionResult &&
    next.lastResultKey !== null &&
    next.lastResultKey !== prev.lastResultKey
  ) {
    const res = state.lastAuctionResult;
    const isNoSale = res.price === 0 && res.winnerId === res.auctioneerId;

    if (res.hiddenBidsRevealed && !res.wasTieRebid) {
      for (const p of state.players) {
        if (!Object.prototype.hasOwnProperty.call(res.hiddenBidsRevealed, p.id)) continue;
        const isWinner = p.id === res.winnerId && !isNoSale;
        events.push({
          id: `blind-reveal:${next.lastResultKey}:${p.id}`,
          playerId: p.id,
          kind: 'BLIND_REVEAL_BID',
          amount: res.hiddenBidsRevealed[p.id] ?? 0,
          tone: isWinner ? 'win' : 'bid',
          highlight: isWinner,
          ttlMs: 4200,
        });
      }
    } else if (res.auctionType === 'FIXED_PRICE' && !res.paidToBank && res.price > 0) {
      events.push({
        id: `fixed-buy:${next.lastResultKey}`,
        playerId: res.winnerId,
        kind: 'FIXED_BUY',
        amount: res.price,
        tone: 'win',
        highlight: true,
        ttlMs: 2800,
      });
    } else if (isNoSale) {
      events.push({
        id: `no-sale:${next.lastResultKey}`,
        playerId: res.winnerId,
        kind: 'NO_SALE',
        tone: 'pass',
        ttlMs: 2400,
      });
    } else {
      events.push({
        id: `won:${next.lastResultKey}`,
        playerId: res.winnerId,
        kind: 'WON',
        amount: res.price,
        tone: 'win',
        highlight: true,
        ttlMs: 2800,
      });
      if (
        res.auctionType === 'OPEN' &&
        prev.gavelStage === 2 &&
        res.auctioneerId !== res.winnerId
      ) {
        events.push({
          id: `gavel-sold:${next.lastResultKey}`,
          playerId: res.auctioneerId,
          kind: 'GAVEL_SOLD',
          tone: 'gavel',
          highlight: true,
          ttlMs: 2400,
        });
      }
    }
  }

  return events;
}
