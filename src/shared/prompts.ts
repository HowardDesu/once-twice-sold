import { getLocalizedAuctionInfo, LocaleId, t } from '../i18n';
import { resolveArtist } from './artists';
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
  return (
    clockwise.find((p) => p.handCount > 0) ??
    (players[idx].handCount > 0 ? players[idx] : clockwise[0])
  );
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
  isHost: boolean,
  locale: LocaleId = 'en'
): ActionPrompt {
  const doublePrefix = t(locale, 'prompt.doublePrefix');

  if (
    state.activeTimer?.paused &&
    state.phase !== 'LOBBY' &&
    state.phase !== 'GAME_OVER'
  ) {
    return {
      stage: state.phase === 'ROUND_SUMMARY' ? 'SEASON_END' : 'ANNOUNCING',
      season: state.round,
      kicker: t(locale, 'prompt.pausedKicker', { round: state.round }),
      headline: t(locale, 'prompt.pausedHeadline'),
      detail: isHost
        ? t(locale, 'prompt.pausedDetailHost')
        : t(locale, 'prompt.pausedDetailGuest'),
      actorPlayerIds: [],
      actorNames: [],
      pendingActors: [],
      nextUp: '',
      hostOnly: false,
      canViewerAct: false,
      viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
      lockReason: t(locale, 'prompt.pausedLock'),
      loudStyleLabel: null,
    };
  }

  if (state.activeTimer?.kind === 'BEAT' && state.announcement) {
    const ann = state.announcement;
    let nextUp = t(locale, 'prompt.nextWhenTimerEnds');
    if (state.beatQueueLength > 0) {
      nextUp =
        locale === 'en'
          ? `Next → ${state.beatQueueLength} more announcement${state.beatQueueLength === 1 ? '' : 's'} queued before play resumes.`
          : t(locale, 'prompt.nextMoreQueued', { count: state.beatQueueLength });
    } else if (state.phase === 'AWAITING_CARD_PLAY') {
      const picker = state.players.find((p) => p.id === state.currentTurnPlayerId);
      nextUp = picker
        ? t(locale, 'prompt.nextPickerGetsTime', { picker: formatPlayerTag(picker) })
        : t(locale, 'prompt.nextCardSelectionBegins');
    } else if (state.phase === 'ROUND_SUMMARY') {
      nextUp =
        state.round < 4
          ? t(locale, 'prompt.nextSeasonSummaryAuto', {
              round: state.round,
              nextRound: state.round + 1,
            })
          : t(locale, 'prompt.nextFinalSummary');
    } else if (state.phase === 'GAME_OVER') {
      nextUp = t(locale, 'prompt.nextFinalStandingsRemain');
    }

    return {
      stage: 'ANNOUNCING',
      season: state.round,
      kicker: t(locale, 'badge.seasonNum', { season: state.round }),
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

  switch (state.phase) {
    case 'LOBBY': {
      const needsMore = room.players.length < room.minPlayers;
      const detail = needsMore
        ? t(locale, 'prompt.lobbyNeedMore', {
            min: room.minPlayers,
            count: room.players.length,
          })
        : t(locale, 'prompt.lobbyReady', { count: room.players.length });
      const nextUp = needsMore
        ? t(locale, 'prompt.lobbyNextNeedMore', {
            missing: room.minPlayers - room.players.length,
          })
        : t(locale, 'prompt.lobbyNextReady', {
            first: formatPlayerTag(room.players[0]),
          });
      return {
        stage: 'HOST_SETUP',
        season: state.round,
        kicker: t(locale, 'prompt.lobbyKicker'),
        headline: t(locale, 'prompt.lobbyHeadline'),
        detail,
        actorPlayerIds: [],
        actorNames: ['Host'],
        pendingActors: [],
        nextUp,
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : t(locale, 'prompt.lobbyLock'),
        loudStyleLabel: null,
      };
    }

    case 'AWAITING_CARD_PLAY': {
      const actor = state.players.find((p) => p.id === state.currentTurnPlayerId);
      const nextTurnPlayer = getNextClockwisePlayer(state.players, actor?.id, true);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const actorTag = actor ? formatPlayerTag(actor) : null;
      const actorLabel = actorTag ? (locale === 'en' ? actorTag.toUpperCase() : actorTag) : t(locale, 'prompt.defaultCollector');
      const actorFallback = actorTag ?? t(locale, 'prompt.defaultActivePlayer');
      const after = nextTurnPlayer
        ? t(locale, 'prompt.chooseNextAfter', { next: formatPlayerTag(nextTurnPlayer) })
        : '';
      return {
        stage: 'CHOOSE_CARD',
        season: state.round,
        kicker: t(locale, 'prompt.chooseKicker', { round: state.round }),
        headline: canViewerAct
          ? t(locale, 'prompt.chooseHeadlineYou')
          : t(locale, 'prompt.chooseHeadlineOther', { actor: actorLabel }),
        detail: canViewerAct
          ? t(locale, 'prompt.chooseDetailYou')
          : t(locale, 'prompt.chooseDetailOther', { actor: actorFallback }),
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: t(locale, 'prompt.chooseNext', { actor: actorFallback, after }),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : t(locale, 'prompt.chooseLock', { actor: actorFallback }),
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
      const artist = auction ? resolveArtist(auction.firstCard.artist, state.artistOverrides) : undefined;
      const artistName = artist?.name ?? t(locale, 'prompt.defaultArtist');
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const actorTag = actor ? formatPlayerTag(actor) : null;
      const actorLabel = actorTag ? (locale === 'en' ? actorTag.toUpperCase() : actorTag) : t(locale, 'prompt.defaultCollector');
      const doubleInfo = getLocalizedAuctionInfo('DOUBLE', locale);
      return {
        stage: 'DOUBLE_PAIRING',
        season: state.round,
        kicker: t(locale, 'prompt.doubleKicker', { round: state.round }),
        headline: canViewerAct
          ? t(locale, 'prompt.doubleHeadlineYou', {
              artist: locale === 'en' ? artistName.toUpperCase() : artistName,
            })
          : t(locale, 'prompt.doubleHeadlineOther', { actor: actorLabel }),
        detail: t(locale, 'prompt.doubleDetail', { artist: artistName }),
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: t(locale, 'prompt.doubleNext', {
          artist: artistName,
          initiator: initiator ? formatPlayerTag(initiator) : t(locale, 'prompt.defaultInitiator'),
        }),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : t(locale, 'prompt.doubleLock', {
              actor: actorTag ?? t(locale, 'prompt.defaultActivePlayer'),
            }),
        loudStyleLabel: doubleInfo.loudTitle,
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
      const artist = auction ? resolveArtist(auction.lotCards[0].artist, state.artistOverrides) : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const isLeader = Boolean(viewerPlayerId && auction && viewerPlayerId === auction.highestBidderId);
      const hasPassed = Boolean(
        viewerPlayerId && auction && auction.passedPlayerIds.includes(viewerPlayerId)
      );
      const canViewerAct = Boolean(
        viewerPlayerId && pendingSorted.some((p) => p.id === viewerPlayerId)
      );
      const openInfo = getLocalizedAuctionInfo('OPEN', locale);

      let detail = t(locale, 'prompt.openDetailDefault');
      if (isLeader) {
        detail = t(locale, 'prompt.openDetailLeader');
      } else if (hasPassed) {
        detail = t(locale, 'prompt.openDetailPassed');
      }

      let lockReason: string | null = null;
      if (isLeader) {
        lockReason = t(locale, 'prompt.openLockLeader');
      } else if (!canViewerAct) {
        lockReason = t(locale, 'prompt.openLockOther');
      }

      return {
        stage: 'BID_OPEN',
        season: state.round,
        kicker: t(locale, 'prompt.openKicker', {
          round: state.round,
          doublePrefix: isDouble ? doublePrefix : '',
        }),
        headline:
          auction && auction.currentBid > 0
            ? t(locale, 'prompt.openHeadlineBid', { bid: auction.currentBid })
            : t(locale, 'prompt.openHeadlineNone'),
        detail,
        actorPlayerIds: pendingSorted.map((p) => p.id),
        actorNames: pendingSorted.map((p) => p.name),
        pendingActors: pendingSorted.map((p) => toPendingActor(p, viewerPlayerId)),
        nextUp: t(locale, 'prompt.nextWinnerTakesLot', {
          next: nextPickPlayer
            ? formatPlayerTag(nextPickPlayer)
            : t(locale, 'prompt.defaultNextCollector'),
        }),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason,
        loudStyleLabel: isDouble ? `${doublePrefix}${openInfo.loudTitle}` : openInfo.loudTitle,
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_ONCE_AROUND': {
      const auction = state.auction?.kind === 'ONCE_AROUND' ? state.auction : null;
      const actor = auction
        ? state.players.find((p) => p.id === auction.turnQueue[auction.queueIndex])
        : undefined;
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId, true);
      const artist = auction ? resolveArtist(auction.lotCards[0].artist, state.artistOverrides) : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const actorTag = actor ? formatPlayerTag(actor) : null;
      const actorLabel = actorTag ? (locale === 'en' ? actorTag.toUpperCase() : actorTag) : t(locale, 'prompt.defaultCollector');
      const onceInfo = getLocalizedAuctionInfo('ONCE_AROUND', locale);
      return {
        stage: 'BID_ONCE_AROUND',
        season: state.round,
        kicker: t(locale, 'prompt.onceKicker', {
          round: state.round,
          doublePrefix: isDouble ? doublePrefix : '',
        }),
        headline: canViewerAct
          ? t(locale, 'prompt.onceHeadlineYou')
          : t(locale, 'prompt.onceHeadlineOther', { actor: actorLabel }),
        detail: onceInfo.hint,
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: t(locale, 'prompt.nextWinnerTakesLot', {
          next: nextPickPlayer
            ? formatPlayerTag(nextPickPlayer)
            : t(locale, 'prompt.defaultNextCollector'),
        }),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : t(locale, 'prompt.onceLock', {
              actor: actorTag ?? t(locale, 'prompt.defaultActivePlayer'),
            }),
        loudStyleLabel: isDouble ? `${doublePrefix}${onceInfo.loudTitle}` : onceInfo.loudTitle,
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_HIDDEN': {
      const auction = state.auction?.kind === 'HIDDEN' ? state.auction : null;
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId, true);
      const artist = auction ? resolveArtist(auction.lotCards[0].artist, state.artistOverrides) : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const hiddenInfo = getLocalizedAuctionInfo('HIDDEN', locale);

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
        if (!isTied) lockReason = t(locale, 'prompt.blindRebidLockNotTied');
        else if (isLeader) lockReason = t(locale, 'prompt.blindRebidLockLeader');
        else if (!canViewerAct) lockReason = t(locale, 'prompt.blindRebidLockOther');

        const nextFallback = state.players.find((p) => p.id === rebid.tiedPlayerIds[0]);
        return {
          stage: 'BID_BLIND',
          season: state.round,
          kicker: t(locale, 'prompt.blindRebidKicker', { round: state.round }),
          headline: rebid.highestBidderId
            ? t(locale, 'prompt.blindRebidHeadlineHigh', { bid: rebid.currentBid })
            : t(locale, 'prompt.blindRebidHeadlineMin', {
                min: rebid.minBid,
                base: rebid.baseBid,
              }),
          detail: canViewerAct
            ? t(locale, 'prompt.blindRebidDetailYou', { min: rebid.currentBid + 1 })
            : t(locale, 'prompt.blindRebidDetailOther', {
                fallback: nextFallback
                  ? formatPlayerTag(nextFallback)
                  : t(locale, 'prompt.defaultNextClockwise'),
                base: rebid.baseBid,
              }),
          actorPlayerIds: pendingSorted.map((p) => p.id),
          actorNames: pendingSorted.map((p) => p.name),
          pendingActors: pendingSorted.map((p) => toPendingActor(p, viewerPlayerId)),
          nextUp: t(locale, 'prompt.nextWinnerTakesLot', {
            next: nextPickPlayer
              ? formatPlayerTag(nextPickPlayer)
              : t(locale, 'prompt.defaultNextCollector'),
          }),
          hostOnly: false,
          canViewerAct,
          viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
          lockReason,
          loudStyleLabel: t(locale, 'prompt.blindRebidLoud'),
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
      const namesList = pendingSorted
        .map((p) => (locale === 'en' ? formatPlayerTag(p).toUpperCase() : formatPlayerTag(p)))
        .join(', ');
      return {
        stage: 'BID_BLIND',
        season: state.round,
        kicker: t(locale, 'prompt.blindKicker', {
          round: state.round,
          doublePrefix: isDouble ? doublePrefix : '',
        }),
        headline: canViewerAct
          ? t(locale, 'prompt.blindHeadlineYou')
          : t(locale, 'prompt.blindHeadlineOther', { names: namesList }),
        detail: hiddenInfo.hint,
        actorPlayerIds: pendingSorted.map((p) => p.id),
        actorNames: pendingSorted.map((p) => p.name),
        pendingActors: pendingSorted.map((p) => toPendingActor(p, viewerPlayerId)),
        nextUp: t(locale, 'prompt.nextWinnerTakesLot', {
          next: nextPickPlayer
            ? formatPlayerTag(nextPickPlayer)
            : t(locale, 'prompt.defaultNextCollector'),
        }),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct ? null : t(locale, 'prompt.blindLock'),
        loudStyleLabel: isDouble ? `${doublePrefix}${hiddenInfo.loudTitle}` : hiddenInfo.loudTitle,
        accentColor: artist?.accentColor,
      };
    }

    case 'AUCTION_FIXED_PRICE': {
      const auction = state.auction?.kind === 'FIXED_PRICE' ? state.auction : null;
      const artist = auction ? resolveArtist(auction.lotCards[0].artist, state.artistOverrides) : undefined;
      const isDouble = Boolean(auction && auction.lotCards.length > 1);
      const fixedInfo = getLocalizedAuctionInfo('FIXED_PRICE', locale);
      const loudStyleLabel = isDouble ? `${doublePrefix}${fixedInfo.loudTitle}` : fixedInfo.loudTitle;

      if (!auction || auction.substep === 'SET_PRICE') {
        const actor = auction
          ? state.players.find((p) => p.id === auction.auctioneerId)
          : undefined;
        const firstOfferPlayer = getNextClockwisePlayer(state.players, auction?.auctioneerId);
        const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
        const actorTag = actor ? formatPlayerTag(actor) : null;
        const actorLabel = actorTag ? (locale === 'en' ? actorTag.toUpperCase() : actorTag) : t(locale, 'prompt.defaultAuctioneer');
        return {
          stage: 'FIXED_SET_PRICE',
          season: state.round,
          kicker: t(locale, 'prompt.fixedKicker', {
            round: state.round,
            doublePrefix: isDouble ? doublePrefix : '',
          }),
          headline: canViewerAct
            ? t(locale, 'prompt.fixedSetHeadlineYou')
            : t(locale, 'prompt.fixedSetHeadlineOther', { actor: actorLabel }),
          detail: t(locale, 'prompt.fixedSetDetail'),
          actorPlayerIds: actor ? [actor.id] : [],
          actorNames: actor ? [actor.name] : [],
          pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
          nextUp: t(locale, 'prompt.fixedSetNext', {
            first: firstOfferPlayer
              ? formatPlayerTag(firstOfferPlayer)
              : t(locale, 'prompt.defaultNextCollector'),
          }),
          hostOnly: false,
          canViewerAct,
          viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
          lockReason: canViewerAct
            ? null
            : t(locale, 'prompt.fixedSetLock', {
                actor: actorTag ?? t(locale, 'prompt.defaultAuctioneer').toLowerCase(),
              }),
          loudStyleLabel,
          accentColor: artist?.accentColor,
        };
      }

      const actor = state.players.find((p) => p.id === auction.turnQueue[auction.queueIndex]);
      const nextPickPlayer = getNextClockwisePlayer(state.players, auction.auctioneerId, true);
      const canViewerAct = Boolean(viewerPlayerId && actor && viewerPlayerId === actor.id);
      const priceLabel = auction.price ?? 0;
      const actorTag = actor ? formatPlayerTag(actor) : null;
      const actorLabel = actorTag ? (locale === 'en' ? actorTag.toUpperCase() : actorTag) : t(locale, 'prompt.defaultCollector');
      return {
        stage: 'FIXED_OFFER',
        season: state.round,
        kicker: t(locale, 'prompt.fixedKicker', {
          round: state.round,
          doublePrefix: isDouble ? doublePrefix : '',
        }),
        headline: canViewerAct
          ? t(locale, 'prompt.fixedOfferHeadlineYou', { price: priceLabel })
          : t(locale, 'prompt.fixedOfferHeadlineOther', {
              actor: actorLabel,
              price: priceLabel,
            }),
        detail: t(locale, 'prompt.fixedOfferDetail', { price: priceLabel }),
        actorPlayerIds: actor ? [actor.id] : [],
        actorNames: actor ? [actor.name] : [],
        pendingActors: actor ? [toPendingActor(actor, viewerPlayerId)] : [],
        nextUp: t(locale, 'prompt.nextWinnerTakesLot', {
          next: nextPickPlayer
            ? formatPlayerTag(nextPickPlayer)
            : t(locale, 'prompt.defaultNextCollector'),
        }),
        hostOnly: false,
        canViewerAct,
        viewerBadge: canViewerAct ? 'YOUR ACTION' : 'WAITING',
        lockReason: canViewerAct
          ? null
          : t(locale, 'prompt.fixedOfferLock', {
              actor: actorTag ?? t(locale, 'prompt.defaultActivePlayer'),
            }),
        loudStyleLabel,
        accentColor: artist?.accentColor,
      };
    }

    case 'ROUND_SUMMARY': {
      return {
        stage: 'SEASON_END',
        season: state.round,
        kicker: t(locale, 'prompt.seasonEndKicker', { round: state.round }),
        headline: t(locale, 'prompt.seasonEndHeadline', { round: state.round }),
        detail:
          state.round < 4
            ? t(locale, 'prompt.seasonEndDetailMore', {
                round: state.round,
                nextRound: state.round + 1,
              })
            : t(locale, 'prompt.seasonEndDetailFinal'),
        actorPlayerIds: [],
        actorNames: ['Host'],
        pendingActors: [],
        nextUp:
          state.round < 4
            ? locale === 'en'
              ? `Next → Host starts Season ${state.round + 1}${
                  state.round === 3 ? ' (final season, no new cards)' : ' (fresh cards dealt)'
                }.`
              : t(locale, 'prompt.seasonEndNextMore', {
                  nextRound: state.round + 1,
                  dealNote: t(
                    locale,
                    state.round === 3 ? 'prompt.seasonEndDealFinal' : 'prompt.seasonEndDealFresh'
                  ),
                })
            : t(locale, 'prompt.seasonEndNextFinal'),
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : t(locale, 'prompt.seasonEndLock'),
        loudStyleLabel: null,
      };
    }

    case 'GAME_OVER': {
      const topCash = state.players.reduce((max, p) => Math.max(max, p.cash ?? 0), 0);
      const winners = state.players.filter((p) => (p.cash ?? 0) === topCash);
      const winnerLabel =
        winners.length > 0
          ? winners
              .map((p) =>
                locale === 'en' ? formatPlayerTag(p).toUpperCase() : formatPlayerTag(p)
              )
              .join(' & ')
          : t(locale, 'prompt.defaultNobody');
      return {
        stage: 'GAME_OVER',
        season: state.round,
        kicker: t(locale, 'prompt.gameOverKicker'),
        headline: t(locale, 'prompt.gameOverHeadline', { winners: winnerLabel }),
        detail: t(locale, 'prompt.gameOverDetail', { cash: topCash }),
        actorPlayerIds: [],
        actorNames: ['Host'],
        pendingActors: [],
        nextUp: t(locale, 'prompt.gameOverNext'),
        hostOnly: true,
        canViewerAct: isHost,
        viewerBadge: isHost ? 'HOST ACTION' : 'WAITING',
        lockReason: isHost ? null : t(locale, 'prompt.gameOverLock'),
        loudStyleLabel: null,
      };
    }
  }
}
