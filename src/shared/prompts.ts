import { ARTIST_MAP, AUCTION_LABELS } from './constants';
import { RoomMeta, SanitizedGameState } from './types';

export type PromptStage =
  | 'HOST_SETUP'
  | 'CHOOSE_CARD'
  | 'DOUBLE_PAIRING'
  | 'BID_OPEN'
  | 'BID_ONCE_AROUND'
  | 'BID_BLIND'
  | 'FIXED_SET_PRICE'
  | 'FIXED_OFFER'
  | 'SEASON_END'
  | 'GAME_OVER';

export interface ActionPrompt {
  stage: PromptStage;
  season: number;
  kicker: string;
  headline: string;
  detail: string;
  actorPlayerIds: string[];
  actorNames: string[];
  hostOnly: boolean;
  canViewerAct: boolean;
  viewerBadge: 'YOUR ACTION' | 'HOST ACTION' | 'WAITING';
  lockReason: string | null;
  loudStyleLabel: string | null;
  accentColor?: string;
}

/**
 * Derives a clear, role-aware prompt describing who is currently expected to act
 * and whether the current viewer's controls are unlocked.
 */
export function deriveActionPrompt(
  state: SanitizedGameState,
  room: RoomMeta,
  viewerPlayerId: string | null,
  isHost: boolean
): ActionPrompt {
  switch (state.phase) {
    case 'LOBBY': {
      const needsMore = room.players.length < room.minPlayers;
      const detail = needsMore
        ? `Need at least ${room.minPlayers} collectors to open Season 1 (${room.players.length}/${room.minPlayers} seated).`
        : `${room.players.length} collectors seated — ready to open Season 1.`;
      return {
        stage: 'HOST_SETUP',
        season: state.round,
        kicker: 'LOBBY // WAITING ROOM',
        headline: 'WAITING FOR HOST TO SETUP',
        detail,
        actorPlayerIds: [],
        actorNames: ['Host'],
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : 'Only the Host can configure and start the game.',
        loudStyleLabel: null,
      };
    }

    case 'AWAITING_CARD_PLAY': {
      const actor = state.players.find((p) => p.id === state.currentTurnPlayerId);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      return {
        stage: 'CHOOSE_CARD',
        season: state.round,
        kicker: `SEASON ${state.round} OF 4 // CHOOSE CARD`,
        headline: canViewerAct
          ? 'YOUR TURN — CHOOSE A CARD TO AUCTION'
          : `${actor?.name.toUpperCase() ?? 'COLLECTOR'} TO CHOOSE A CARD`,
        detail: canViewerAct
          ? 'Tap any painting from your hand below to open bidding.'
          : `Waiting for ${actor?.name ?? 'the active player'} to put a painting on the easel.`,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Controls locked — waiting for ${actor?.name ?? 'active player'} to choose a card.`,
        loudStyleLabel: null,
      };
    }

    case 'AUCTION_DOUBLE_OFFER': {
      const auction = state.auction?.kind === 'DOUBLE_OFFER' ? state.auction : null;
      const actor = auction
        ? state.players.find((p) => p.id === auction.offerTurnPlayerId)
        : undefined;
      const artist = auction ? ARTIST_MAP[auction.firstCard.artist] : undefined;
      const artistName = artist?.name ?? 'Artist';
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      return {
        stage: 'DOUBLE_PAIRING',
        season: state.round,
        kicker: `SEASON ${state.round} // DOUBLE AUCTION`,
        headline: canViewerAct
          ? `YOUR RESPONSE — PAIR ${artistName.toUpperCase()} OR PASS`
          : `${actor?.name.toUpperCase() ?? 'COLLECTOR'} TO PAIR DOUBLE AUCTION OR PASS`,
        detail: `Play a non-Double ${artistName} card to become Auctioneer, or pass.`,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Waiting for ${actor?.name ?? 'active player'} to pair or pass.`,
        loudStyleLabel: 'DOUBLE AUCTION',
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_OPEN': {
      const auction = state.auction?.kind === 'OPEN' ? state.auction : null;
      const pending = auction
        ? state.players.filter(
            (p) => p.id !== auction.highestBidderId && !auction.passedPlayerIds.includes(p.id)
          )
        : [];
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const isLeader = Boolean(viewerPlayerId && auction && viewerPlayerId === auction.highestBidderId);
      const hasPassed = Boolean(
        viewerPlayerId && auction && auction.passedPlayerIds.includes(viewerPlayerId)
      );
      const canViewerAct = Boolean(
        viewerPlayerId && pending.some((p) => p.id === viewerPlayerId)
      );

      let detail = 'Bid higher than the current offer or pass.';
      if (isLeader) {
        detail = 'You hold the highest bid! Waiting for other collectors to outbid or pass.';
      } else if (hasPassed) {
        detail = 'You passed at this price. You may still jump back in if outbid.';
      }

      let lockReason: string | null = null;
      if (isLeader) {
        lockReason = 'You already lead this Open Bid.';
      } else if (!canViewerAct) {
        lockReason = 'Waiting for remaining collectors to bid or pass.';
      }

      return {
        stage: 'BID_OPEN',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}OPEN BID`,
        headline: `OPEN BID — ${auction && auction.currentBid > 0 ? `HIGH $${auction.currentBid}` : 'NO BIDS YET'}`,
        detail,
        actorPlayerIds: pending.map((p) => p.id),
        actorNames: pending.map((p) => p.name),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason,
        loudStyleLabel: isDouble ? 'DOUBLE · OPEN BID' : 'OPEN BID',
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_ONCE_AROUND': {
      const auction = state.auction?.kind === 'ONCE_AROUND' ? state.auction : null;
      const actor = auction
        ? state.players.find((p) => p.id === auction.turnQueue[auction.queueIndex])
        : undefined;
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      return {
        stage: 'BID_ONCE_AROUND',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}ONCE AROUND`,
        headline: canViewerAct
          ? 'YOUR TURN — ONCE AROUND BID OR PASS'
          : `${actor?.name.toUpperCase() ?? 'COLLECTOR'} TO BID OR PASS (ONCE AROUND)`,
        detail: AUCTION_LABELS.ONCE_AROUND.hint,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Waiting for ${actor?.name ?? 'active player'} to bid or pass.`,
        loudStyleLabel: isDouble ? 'DOUBLE · ONCE AROUND' : 'ONCE AROUND',
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_HIDDEN': {
      const auction = state.auction?.kind === 'HIDDEN' ? state.auction : null;
      const pending = auction
        ? state.players.filter((p) => !auction.submittedPlayerIds.includes(p.id))
        : [];
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const canViewerAct = Boolean(
        viewerPlayerId && pending.some((p) => p.id === viewerPlayerId)
      );
      return {
        stage: 'BID_BLIND',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}BLIND BID`,
        headline: canViewerAct
          ? 'BLIND BID — LOCK YOUR SECRET BID'
          : `BLIND BID — WAITING ON ${pending.map((p) => p.name.toUpperCase()).join(', ')}`,
        detail: AUCTION_LABELS.HIDDEN.hint,
        actorPlayerIds: pending.map((p) => p.id),
        actorNames: pending.map((p) => p.name),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : 'Your blind bid is locked. Waiting for other collectors.',
        loudStyleLabel: isDouble ? 'DOUBLE · BLIND BID' : 'BLIND BID',
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_FIXED_PRICE': {
      const auction = state.auction?.kind === 'FIXED_PRICE' ? state.auction : null;
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const loudStyleLabel = isDouble ? 'DOUBLE · FIXED PRICE' : 'FIXED PRICE';

      if (!auction || auction.substep === 'SET_PRICE') {
        const actor = auction
          ? state.players.find((p) => p.id === auction.auctioneerId)
          : undefined;
        const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
        return {
          stage: 'FIXED_SET_PRICE',
          season: state.round,
          kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}FIXED PRICE`,
          headline: canViewerAct
            ? 'FIXED PRICE — SET YOUR ASKING PRICE'
            : `${actor?.name.toUpperCase() ?? 'AUCTIONEER'} TO SET FIXED PRICE`,
          detail: 'Choose a price within your cash limit. If everyone passes, you buy from the Bank.',
          actorPlayerIds: actor ? [actor.id] : [],
          actorNames: actor ? [actor.name] : [],
          hostOnly: false,
          canViewerAct,
          viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
          lockReason: canViewerAct
            ? null
            : `Waiting for ${actor?.name ?? 'auctioneer'} to set the price.`,
          loudStyleLabel,
          accentColor: artist?.accentColor,
        };
      }

      const actor = state.players.find((p) => p.id === auction.turnQueue[auction.queueIndex]);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const priceLabel = auction.price ?? 0;
      return {
        stage: 'FIXED_OFFER',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}FIXED PRICE`,
        headline: canViewerAct
          ? `FIXED PRICE ($${priceLabel}) — BUY OR PASS`
          : `${actor?.name.toUpperCase() ?? 'COLLECTOR'} TO BUY ($${priceLabel}) OR PASS`,
        detail: `First collector to buy pays $${priceLabel} to the Auctioneer.`,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Waiting for ${actor?.name ?? 'active player'} to buy or pass.`,
        loudStyleLabel,
        accentColor: artist?.accentColor,
      };
    }

    case 'ROUND_SUMMARY': {
      return {
        stage: 'SEASON_END',
        season: state.round,
        kicker: `SEASON ${state.round} OF 4 // SEASON COMPLETE`,
        headline: `END OF SEASON ${state.round}!`,
        detail:
          state.round < 4
            ? `All Season ${state.round} paintings paid out. Waiting for Host to start Season ${state.round + 1}.`
            : 'Final Season complete! Waiting for Host to reveal final standings.',
        actorPlayerIds: [],
        actorNames: ['Host'],
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : 'Waiting for Host to advance to the next season.',
        loudStyleLabel: null,
      };
    }

    case 'GAME_OVER': {
      const topCash = state.players.reduce((max, p) => Math.max(max, p.cash ?? 0), 0);
      const winners = state.players
        .filter((p) => (p.cash ?? 0) === topCash)
        .map((p) => p.name);
      const winnerLabel = winners.length > 0 ? winners.join(' & ').toUpperCase() : 'NOBODY';
      return {
        stage: 'GAME_OVER',
        season: state.round,
        kicker: 'ALL 4 SEASONS COMPLETE',
        headline: `GAME OVER — ${winnerLabel} WINS!`,
        detail: `Winning wealth: $${topCash}.`,
        actorPlayerIds: [],
        actorNames: ['Host'],
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : 'Waiting for Host to reset the gallery.',
        loudStyleLabel: null,
      };
    }
  }
}
