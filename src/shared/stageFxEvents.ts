import { buildAuctionResultKey } from './sfxCues';
import { ArtistId, AuctionType, SanitizedGameState } from './types';

export interface StageFxSnapshot {
  phase: SanitizedGameState['phase'];
  round: number;
  auctionKind: SanitizedGameState['auction'] extends infer A
    ? A extends { kind: infer K }
      ? K | null
      : null
    : null;
  auctionKey: string | null;
  lotCardIds: string[];
  lotArtistId: ArtistId | null;
  gavelStage: number;
  currentBid: number;
  highestBidderId: string | null;
  lastResultKey: string | null;
  unauctionedCount: number;
  summaryCount: number;
}

export type StageFxEvent =
  | {
      kind: 'AUCTION_STINGER';
      key: string;
      auctionType: AuctionType;
      artistId: ArtistId;
      isDoublePair?: boolean;
    }
  | {
      kind: 'GAVEL_CALL';
      key: string;
      stage: 1 | 2;
    }
  | {
      kind: 'GAVEL_SOLD';
      key: string;
      price: number;
      artistId: ArtistId;
      winnerId: string;
      sellerId: string;
      paidToBank: boolean;
      isNoSale: boolean;
      isViewerWin: boolean;
    }
  | {
      kind: 'FIFTH_CARD_SLAM';
      key: string;
      round: number;
      artistId: ArtistId;
      count: number;
      limit: number;
    }
  | {
      kind: 'SEASON_PAYOUT_COINS';
      key: string;
      round: number;
      totalEarned: number;
    };

export function computeBidHeatLevel(streak: number): 0 | 1 | 2 | 3 {
  if (!Number.isFinite(streak) || streak < 2) return 0;
  if (streak < 4) return 1;
  if (streak < 6) return 2;
  return 3;
}

export function extractStageFxSnapshot(state: SanitizedGameState): StageFxSnapshot {
  const auction = state.auction;
  let auctionKind: StageFxSnapshot['auctionKind'] = null;
  let auctionKey: string | null = null;
  let lotCardIds: string[] = [];
  let lotArtistId: ArtistId | null = null;
  let gavelStage = 0;
  let currentBid = 0;
  let highestBidderId: string | null = null;

  if (auction) {
    auctionKind = auction.kind;
    if (auction.kind === 'DOUBLE_OFFER') {
      lotCardIds = [auction.firstCard.id];
      lotArtistId = auction.firstCard.artist;
      auctionKey = `${state.round}:DOUBLE_OFFER:${lotCardIds.join(',')}`;
    } else {
      lotCardIds = auction.lotCards.map((c) => c.id);
      lotArtistId = auction.lotCards[0]?.artist ?? null;
      auctionKey = `${state.round}:${auction.kind}:${lotCardIds.join(',')}`;
      if (auction.kind === 'OPEN') {
        gavelStage = auction.gavelStage ?? 0;
        currentBid = auction.currentBid;
        highestBidderId = auction.highestBidderId;
      } else if (auction.kind === 'ONCE_AROUND') {
        currentBid = auction.currentBid;
        highestBidderId = auction.highestBidderId;
      } else if (auction.kind === 'HIDDEN' && auction.rebid) {
        currentBid = auction.rebid.currentBid;
        highestBidderId = auction.rebid.highestBidderId;
      }
    }
  }

  return {
    phase: state.phase,
    round: state.round,
    auctionKind,
    auctionKey,
    lotCardIds,
    lotArtistId,
    gavelStage,
    currentBid,
    highestBidderId,
    lastResultKey: state.lastAuctionResult ? buildAuctionResultKey(state.lastAuctionResult) : null,
    unauctionedCount: state.unauctionedRoundEndCards.length,
    summaryCount: state.roundSummaries.length,
  };
}

function auctionKindToAuctionType(
  kind: Exclude<StageFxSnapshot['auctionKind'], null>
): AuctionType {
  return kind === 'DOUBLE_OFFER' ? 'DOUBLE' : kind;
}

export function deriveStageFxEvents(
  prev: StageFxSnapshot | null,
  next: StageFxSnapshot,
  state: SanitizedGameState,
  viewerPlayerId: string | null
): StageFxEvent[] {
  if (!prev || next.phase === 'LOBBY') {
    return [];
  }

  const events: StageFxEvent[] = [];

  // 1. Fifth-card / limit-reached cliffhanger slam
  const unauctionedIncreased = next.unauctionedCount > prev.unauctionedCount;
  const enteredLimitSummary =
    prev.phase !== 'ROUND_SUMMARY' &&
    next.phase === 'ROUND_SUMMARY' &&
    state.unauctionedRoundEndCards.length > 0;
  if (unauctionedIncreased || enteredLimitSummary) {
    const triggerCard =
      state.unauctionedRoundEndCards[state.unauctionedRoundEndCards.length - 1];
    if (triggerCard) {
      const limit = state.config.fifthCardLimit;
      const count = Math.max(limit, state.roundArtistCounts[triggerCard.artist] ?? limit);
      events.push({
        kind: 'FIFTH_CARD_SLAM',
        key: `fifth:${next.round}:${triggerCard.id}`,
        round: next.round,
        artistId: triggerCard.artist,
        count,
        limit,
      });
    }
  }

  // 2. Auction settlement gavel slam + SOLD! stamp + coin arc
  if (
    state.lastAuctionResult &&
    next.lastResultKey !== null &&
    next.lastResultKey !== prev.lastResultKey
  ) {
    const res = state.lastAuctionResult;
    const isNoSale = res.price === 0 && res.winnerId === res.auctioneerId;
    const isViewerWin = Boolean(viewerPlayerId && res.winnerId === viewerPlayerId && !isNoSale);
    const artistId = res.lotCards[0]?.artist ?? 'lite_metal';
    events.push({
      kind: 'GAVEL_SOLD',
      key: `sold:${next.lastResultKey}`,
      price: res.price,
      artistId,
      winnerId: res.winnerId,
      sellerId: res.auctioneerId,
      paidToBank: res.paidToBank,
      isNoSale,
      isViewerWin,
    });
  }

  // 3. Auction-style splash stinger on new auction (or Double pairing into 2nd card style)
  if (
    next.auctionKey &&
    next.auctionKey !== prev.auctionKey &&
    next.auctionKind &&
    next.lotArtistId
  ) {
    const isDoublePair =
      prev.auctionKind === 'DOUBLE_OFFER' &&
      next.auctionKind !== 'DOUBLE_OFFER' &&
      next.lotCardIds.length >= 2;
    events.push({
      kind: 'AUCTION_STINGER',
      key: `stinger:${next.auctionKey}`,
      auctionType: auctionKindToAuctionType(next.auctionKind),
      artistId: next.lotArtistId,
      ...(isDoublePair ? { isDoublePair: true } : {}),
    });
  }

  // 4. Open Bid gavel warning calls (Going Once / Going Twice)
  if (
    prev.auctionKey === next.auctionKey &&
    next.auctionKind === 'OPEN' &&
    next.gavelStage > prev.gavelStage &&
    (next.gavelStage === 1 || next.gavelStage === 2)
  ) {
    events.push({
      kind: 'GAVEL_CALL',
      key: `gavel:${next.auctionKey}:${next.gavelStage}`,
      stage: next.gavelStage,
    });
  }

  // 5. Season End coin shower for positive total payouts
  if (next.summaryCount > prev.summaryCount) {
    const summary = state.roundSummaries[state.roundSummaries.length - 1];
    if (summary) {
      const totalEarned = summary.playerPayouts.reduce((sum, p) => sum + Math.max(0, p.earned), 0);
      if (totalEarned > 0) {
        events.push({
          kind: 'SEASON_PAYOUT_COINS',
          key: `payout:${summary.round}:${next.summaryCount}`,
          round: summary.round,
          totalEarned,
        });
      }
    }
  }

  return events;
}
