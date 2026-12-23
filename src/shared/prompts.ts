import { ARTIST_MAP, AUCTION_LABELS } from './constants';
import { RoomMeta, SanitizedGameState, SanitizedPlayerState } from './types';

export type PromptStage =
  | 'HOST_SETUP'
  | 'ANNOUNCING'
  | 'CHOOSE_CARD'
  | 'DOUBLE_PAIRING'
  | 'BID_OPEN'
  | 'BID_ONCE_AROUND'
  | 'BID_BLIND'
  | 'FIXED_SET_PRICE'
  | 'FIXED_OFFER'
  | 'SEASON_END'
  | 'GAME_OVER';

export interface PendingActor {
  id: string;
  joinOrder: number;
  name: string;
  isViewer: boolean;
}

export function formatPlayerTag(player: { joinOrder: number; name: string }): string {
  return `[${player.joinOrder}] ${player.name}`;
}

export function sortPlayersAlphabetically<T extends { name: string; joinOrder: number }>(
  players: readonly T[]
): T[] {
  return [...players].sort((a, b) => {
    const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    return cmp !== 0 ? cmp : a.joinOrder - b.joinOrder;
  });
}

function toPendingActor(
  player: { id: string; joinOrder: number; name: string },
  viewerPlayerId: string | null
): PendingActor {
  return {
    id: player.id,
    joinOrder: player.joinOrder,
    name: player.name,
    isViewer: player.id === viewerPlayerId,
  };
}

function getNextClockwisePlayer(
  players: readonly SanitizedPlayerState[],
  afterId: string | null | undefined,
  requireCards = false
): SanitizedPlayerState | undefined {
  if (players.length <= 1 || !afterId) return undefined;
  const idx = players.findIndex((p) => p.id === afterId);
  if (idx < 0) return undefined;

  const clockwise: SanitizedPlayerState[] = [];
  for (let offset = 1; offset < players.length; offset++) {
    clockwise.push(players[(idx + offset) % players.length]);
  }
  if (!requireCards) {
    return clockwise[0];
  }
  return clockwise.find((p) => p.handCount > 0) ?? clockwise[0];
}

export interface ActionPrompt {
  stage: PromptStage;
  season: number;
  kicker: string;
  headline: string;
  detail: string;
  actorPlayerIds: string[];
  actorNames: string[];
  pendingActors: PendingActor[];
  nextUp: string;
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
  if (state.activeTimer?.kind === 'BEAT' && state.announcement) {
    const ann = state.announcement;
    let nextUp = 'Next → Action opens when timer ends.';
    if (state.beatQueueLength > 0) {
      nextUp = `Next → ${state.beatQueueLength} more announcement${state.beatQueueLength === 1 ? '' : 's'} queued before play resumes.`;
    } else if (state.phase === 'AWAITING_CARD_PLAY') {
      const picker = state.players.find((p) => p.id === state.currentTurnPlayerId);
      nextUp = picker
        ? `Next → ${formatPlayerTag(picker)} gets 30s to choose a painting.`
        : 'Next → Card selection begins.';
    } else if (state.phase === 'ROUND_SUMMARY') {
      nextUp = state.round < 4
        ? `Next → Season ${state.round} payouts summary (auto-advances to Season ${state.round + 1}).`
        : 'Next → Final Season 4 payouts & standings.';
    } else if (state.phase === 'GAME_OVER') {
      nextUp = 'Next → Final winner standings remain on screen.';
    }

    return {
      stage: 'ANNOUNCING',
      season: state.round,
      kicker: `SEASON ${state.round}`,
      headline: ann.title,
      detail: ann.kind === 'PLAYER_SEQUENCE' ? ann.subtitle : '',
      actorPlayerIds: [],
      actorNames: [],
      pendingActors: [],
      nextUp,
      hostOnly: false,
      canViewerAct: false,
      viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
      lockReason: null,
      loudStyleLabel: ann.kind === 'AUCTION_STYLE' ? ann.title.replace(/!$/, '') : null,
      accentColor: ann.accentColor,
    };
  }

  if (
    state.activeTimer?.paused &&
    state.phase !== 'LOBBY' &&
    state.phase !== 'GAME_OVER'
  ) {
    return {
      stage: state.phase === 'ROUND_SUMMARY' ? 'SEASON_END' : 'ANNOUNCING',
      season: state.round,
      kicker: `SEASON ${state.round} OF 4 // PAUSED`,
      headline: 'GAME PAUSED BY HOST',
      detail: isHost
        ? 'Tap Resume to continue the table clock.'
        : 'Waiting for the Host to resume play.',
      actorPlayerIds: [],
      actorNames: [],
      pendingActors: [],
      nextUp: '',
      hostOnly: false,
      canViewerAct: false,
      viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
      lockReason: 'Game is paused by Host.',
      loudStyleLabel: null,
    };
  }

  switch (state.phase) {
    case 'LOBBY': {
      const needsMore = room.players.length < room.minPlayers;
      const detail = needsMore
        ? `Need at least ${room.minPlayers} collectors to open Season 1 (${room.players.length}/${room.minPlayers} seated).`
        : `${room.players.length} collectors seated — ready to open Season 1.`;
      const nextUp = needsMore
        ? `Next → Need ${room.minPlayers - room.players.length} more collector(s) before Host can start Season 1.`
        : `Next → Host starts Season 1 · ${formatPlayerTag(room.players[0])} picks the 1st painting.`;
      return {
        stage: 'HOST_SETUP',
        season: state.round,
        kicker: 'LOBBY // WAITING ROOM',
        headline: 'WAITING FOR HOST TO SETUP',
        detail,
        actorPlayerIds: [],
        actorNames: ['Host'],
        pendingActors: [],
        nextUp,
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : 'Only the Host can configure and start the game.',
        loudStyleLabel: null,
      };
    }

    case 'AWAITING_CARD_PLAY': {
      const actor = state.players.find((p) => p.id === state.currentTurnPlayerId);
      const nextTurnPlayer = getNextClockwisePlayer(state.players, actor?.id, true);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const actorTag = actor ? formatPlayerTag(actor) : null;
      return {
        stage: 'CHOOSE_CARD',
        season: state.round,
        kicker: `SEASON ${state.round} OF 4 // CHOOSE CARD`,
        headline: canViewerAct
          ? 'YOUR TURN — CHOOSE A CARD TO AUCTION'
          : `${actorTag ? actorTag.toUpperCase() : 'COLLECTOR'} TO CHOOSE A CARD`,
        detail: canViewerAct
          ? 'Tap any painting from your hand below to open bidding.'
          : `Waiting for ${actorTag ?? 'the active player'} to put a painting on the easel.`,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: `Next → Bidding opens on ${actorTag ?? 'active player'}'s card${
          nextTurnPlayer ? ` · Turn after: ${formatPlayerTag(nextTurnPlayer)}` : ''
        }.`,
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Controls locked — waiting for ${actorTag ?? 'active player'} to choose a card.`,
        loudStyleLabel: null,
      };
    }

    case 'AUCTION_DOUBLE_OFFER': {
      const auction = state.auction?.kind === 'DOUBLE_OFFER' ? state.auction : null;
      const actor = auction
        ? state.players.find((p) => p.id === auction.offerTurnPlayerId)
        : undefined;
      const initiator = auction
        ? state.players.find((p) => p.id === auction.initiatorId)
        : undefined;
      const artist = auction ? ARTIST_MAP[auction.firstCard.artist] : undefined;
      const artistName = artist?.name ?? 'Artist';
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const actorTag = actor ? formatPlayerTag(actor) : null;
      return {
        stage: 'DOUBLE_PAIRING',
        season: state.round,
        kicker: `SEASON ${state.round} // DOUBLE AUCTION`,
        headline: canViewerAct
          ? `YOUR RESPONSE — PAIR ${artistName.toUpperCase()} OR PASS`
          : `${actorTag ? actorTag.toUpperCase() : 'COLLECTOR'} TO PAIR DOUBLE AUCTION OR PASS`,
        detail: `Play a non-Double ${artistName} card to become Auctioneer, or pass.`,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: `Next → Pair a 2nd ${artistName} card to auction both, or if all pass ${
          initiator ? formatPlayerTag(initiator) : 'initiator'
        } gets it free.`,
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Waiting for ${actorTag ?? 'active player'} to pair or pass.`,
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
      const pendingSorted = sortPlayersAlphabetically(pending);
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId, true);
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const isLeader = Boolean(viewerPlayerId && auction && viewerPlayerId === auction.highestBidderId);
      const hasPassed = Boolean(
        viewerPlayerId && auction && auction.passedPlayerIds.includes(viewerPlayerId)
      );
      const canViewerAct = Boolean(
        viewerPlayerId && pendingSorted.some((p) => p.id === viewerPlayerId)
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
        actorPlayerIds: pendingSorted.map((p) => p.id),
        actorNames: pendingSorted.map((p) => p.name),
        pendingActors: pendingSorted.map((p) => toPendingActor(p, viewerPlayerId)),
        nextUp: `Next → Winner takes lot · Next card pick: ${
          nextPickPlayer ? formatPlayerTag(nextPickPlayer) : 'next collector'
        }.`,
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
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId, true);
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const actorTag = actor ? formatPlayerTag(actor) : null;
      return {
        stage: 'BID_ONCE_AROUND',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}ONCE AROUND`,
        headline: canViewerAct
          ? 'YOUR TURN — ONCE AROUND BID OR PASS'
          : `${actorTag ? actorTag.toUpperCase() : 'COLLECTOR'} TO BID OR PASS (ONCE AROUND)`,
        detail: AUCTION_LABELS.ONCE_AROUND.hint,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: `Next → Winner takes lot · Next card pick: ${
          nextPickPlayer ? formatPlayerTag(nextPickPlayer) : 'next collector'
        }.`,
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Waiting for ${actorTag ?? 'active player'} to bid or pass.`,
        loudStyleLabel: isDouble ? 'DOUBLE · ONCE AROUND' : 'ONCE AROUND',
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_HIDDEN': {
      const auction = state.auction?.kind === 'HIDDEN' ? state.auction : null;
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId, true);
      const artist = auction ? ARTIST_MAP[auction.lotCards[0].artist] : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);

      if (auction?.rebid) {
        const rebid = auction.rebid;
        const pending = state.players.filter(
          (p) =>
            rebid.tiedPlayerIds.includes(p.id) &&
            p.id !== rebid.highestBidderId &&
            !rebid.passedPlayerIds.includes(p.id)
        );
        const pendingSorted = sortPlayersAlphabetically(pending);
        const isTied = Boolean(viewerPlayerId && rebid.tiedPlayerIds.includes(viewerPlayerId));
        const isLeader = Boolean(viewerPlayerId && viewerPlayerId === rebid.highestBidderId);
        const canViewerAct = Boolean(
          viewerPlayerId && pendingSorted.some((p) => p.id === viewerPlayerId)
        );
        let lockReason: string | null = null;
        if (!isTied) lockReason = 'Tie rebid is between tied highest bidders only.';
        else if (isLeader) lockReason = 'You hold the highest rebid.';
        else if (!canViewerAct) lockReason = 'Waiting for remaining tied bidder(s).';

        const nextFallback = state.players.find((p) => p.id === rebid.tiedPlayerIds[0]);
        return {
          stage: 'BID_BLIND',
          season: state.round,
          kicker: `SEASON ${state.round} // BLIND BID TIE REBID`,
          headline: `TIE REBID — ${
            rebid.highestBidderId
              ? `HIGH $${rebid.currentBid}`
              : `MIN $${rebid.minBid} (TIED $${rebid.baseBid})`
          }`,
          detail: canViewerAct
            ? `Raise to $${rebid.currentBid + 1}+ or pass.`
            : `If all tied players pass, ${nextFallback ? formatPlayerTag(nextFallback) : 'next clockwise'} wins at $${rebid.baseBid}.`,
          actorPlayerIds: pendingSorted.map((p) => p.id),
          actorNames: pendingSorted.map((p) => p.name),
          pendingActors: pendingSorted.map((p) => toPendingActor(p, viewerPlayerId)),
          nextUp: `Next → Winner takes lot · Next card pick: ${
            nextPickPlayer ? formatPlayerTag(nextPickPlayer) : 'next collector'
          }.`,
          hostOnly: false,
          canViewerAct,
          viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
          lockReason,
          loudStyleLabel: 'TIE · REBID',
          accentColor: artist?.accentColor,
        };
      }

      const pending = auction
        ? state.players.filter((p) => !auction.submittedPlayerIds.includes(p.id))
        : [];
      const pendingSorted = sortPlayersAlphabetically(pending);
      const canViewerAct = Boolean(
        viewerPlayerId && pendingSorted.some((p) => p.id === viewerPlayerId)
      );
      return {
        stage: 'BID_BLIND',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}BLIND BID`,
        headline: canViewerAct
          ? 'BLIND BID — LOCK YOUR SECRET BID'
          : `BLIND BID — WAITING ON ${pendingSorted.map((p) => formatPlayerTag(p).toUpperCase()).join(', ')}`,
        detail: AUCTION_LABELS.HIDDEN.hint,
        actorPlayerIds: pendingSorted.map((p) => p.id),
        actorNames: pendingSorted.map((p) => p.name),
        pendingActors: pendingSorted.map((p) => toPendingActor(p, viewerPlayerId)),
        nextUp: `Next → Winner takes lot · Next card pick: ${
          nextPickPlayer ? formatPlayerTag(nextPickPlayer) : 'next collector'
        }.`,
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
        const firstOfferPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId);
        const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
        const actorTag = actor ? formatPlayerTag(actor) : null;
        return {
          stage: 'FIXED_SET_PRICE',
          season: state.round,
          kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}FIXED PRICE`,
          headline: canViewerAct
            ? 'FIXED PRICE — SET YOUR ASKING PRICE'
            : `${actorTag ? actorTag.toUpperCase() : 'AUCTIONEER'} TO SET FIXED PRICE`,
          detail: 'Choose a price within your cash limit. If everyone passes, you buy from the Bank.',
          actorPlayerIds: actor ? [actor.id] : [],
          actorNames: actor ? [actor.name] : [],
          pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
          nextUp: `Next → Offers go clockwise starting with ${
            firstOfferPlayer ? formatPlayerTag(firstOfferPlayer) : 'next collector'
          }.`,
          hostOnly: false,
          canViewerAct,
          viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
          lockReason: canViewerAct
            ? null
            : `Waiting for ${actorTag ?? 'auctioneer'} to set the price.`,
          loudStyleLabel,
          accentColor: artist?.accentColor,
        };
      }

      const actor = state.players.find((p) => p.id === auction.turnQueue[auction.queueIndex]);
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction.auctioneerId, true);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const priceLabel = auction.price ?? 0;
      const actorTag = actor ? formatPlayerTag(actor) : null;
      return {
        stage: 'FIXED_OFFER',
        season: state.round,
        kicker: `SEASON ${state.round} // ${isDouble ? 'DOUBLE · ' : ''}FIXED PRICE`,
        headline: canViewerAct
          ? `FIXED PRICE ($${priceLabel}) — BUY OR PASS`
          : `${actorTag ? actorTag.toUpperCase() : 'COLLECTOR'} TO BUY ($${priceLabel}) OR PASS`,
        detail: `First collector to buy pays $${priceLabel} to the Auctioneer.`,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: `Next → Winner takes lot · Next card pick: ${
          nextPickPlayer ? formatPlayerTag(nextPickPlayer) : 'next collector'
        }.`,
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : `Waiting for ${actorTag ?? 'active player'} to buy or pass.`,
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
        pendingActors: [],
        nextUp:
          state.round < 4
            ? `Next → Host starts Season ${state.round + 1}${
                state.round === 3 ? ' (final season, no new cards)' : ' (fresh cards dealt)'
              }.`
            : 'Next → Host reveals final Season 4 winner & cash standings.',
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : 'Waiting for Host to advance to the next season.',
        loudStyleLabel: null,
      };
    }

    case 'GAME_OVER': {
      const topCash = state.players.reduce((max, p) => Math.max(max, p.cash ?? 0), 0);
      const winners = state.players.filter((p) => (p.cash ?? 0) === topCash);
      const winnerLabel =
        winners.length > 0
          ? winners.map((p) => formatPlayerTag(p).toUpperCase()).join(' & ')
          : 'NOBODY';
      return {
        stage: 'GAME_OVER',
        season: state.round,
        kicker: 'ALL 4 SEASONS COMPLETE',
        headline: `GAME OVER — ${winnerLabel} WINS!`,
        detail: `Winning wealth: $${topCash}.`,
        actorPlayerIds: [],
        actorNames: ['Host'],
        pendingActors: [],
        nextUp: 'Next → Host can return all collectors to the Lobby for another game.',
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : 'Waiting for Host to reset the gallery.',
        loudStyleLabel: null,
      };
    }
  }
}
