import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { useCountdown } from '../hooks/useCountdown';
import { getLocalizedAuctionInfo, localizeAnnouncement } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { sortPlayersByRevealedBid } from '../shared/engine';
import { SPRINGS, prefersReducedMotion } from '../shared/motion';
import { ActionPrompt } from '../shared/prompts';
import { BubbleAlign, computeRoundTableSeats } from '../shared/roundTableLayout';
import {
  TvShoutEvent,
  TvShoutSnapshot,
  deriveTvShoutEvents,
  extractTvShoutSnapshot,
} from '../shared/tvShoutEvents';
import {
  GameAction,
  SanitizedAuctionState,
  SanitizedGameState,
  SanitizedPlayerState,
} from '../shared/types';
import { BeeMood, GeminiBeeAvatar } from './GeminiBeeAvatar';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup, RichPlayerText } from './PlayerChip';

export interface TvBidCalloutItem {
  id: number;
  text: string;
}

const MAX_CENTER_REVEAL_BIDS = 3;

export interface TvClockwiseTableStripProps {
  state: SanitizedGameState;
  prompt?: ActionPrompt;
  canSkipTimer?: boolean;
  onSkipTimer?: () => void;
  isShowingSaleResult?: boolean;
  isHost?: boolean;
  onAction?: (action: GameAction) => void;
  openHeatLevel?: number;
  bidCallouts?: TvBidCalloutItem[];
  easelPulseControls?: ReturnType<typeof useAnimationControls>;
}

interface SeatStatus {
  isSeller: boolean;
  isPicking: boolean;
  isLeader: boolean;
  leaderBid: number | null;
  isActive: boolean;
  isPassed: boolean;
  hasBlindLock: boolean;
  isWinner: boolean;
}

function getAuctionSellerId(auction: SanitizedAuctionState | null): string | null {
  if (!auction) return null;
  return auction.kind === 'DOUBLE_OFFER' ? auction.initiatorId : auction.auctioneerId;
}

function computeSeatStatus(
  playerId: string,
  state: SanitizedGameState,
  sellerId: string | null,
  isSaleBeat: boolean,
  saleWinnerId: string | null
): SeatStatus {
  const auction = state.auction;
  const isWinner = isSaleBeat && saleWinnerId === playerId;
  const isSeller = !isSaleBeat && sellerId === playerId;
  const isPicking =
    !isSaleBeat &&
    state.phase === 'AWAITING_CARD_PLAY' &&
    state.currentTurnPlayerId === playerId;

  let isLeader = false;
  let leaderBid: number | null = null;
  let isActive = isPicking;
  let isPassed = false;
  let hasBlindLock = false;

  if (!isSaleBeat && auction) {
    switch (auction.kind) {
      case 'OPEN': {
        isPassed = auction.passedPlayerIds.includes(playerId);
        if (auction.highestBidderId === playerId && auction.currentBid > 0) {
          isLeader = true;
          leaderBid = auction.currentBid;
        }
        isActive = !isPassed && playerId !== auction.highestBidderId;
        break;
      }

      case 'ONCE_AROUND': {
        isPassed = auction.actions[playerId]?.type === 'PASS';
        if (auction.highestBidderId === playerId && auction.currentBid > 0) {
          isLeader = true;
          leaderBid = auction.currentBid;
        }
        isActive = auction.turnQueue[auction.queueIndex] === playerId;
        break;
      }

      case 'HIDDEN': {
        if (auction.rebid) {
          isPassed = auction.rebid.passedPlayerIds.includes(playerId);
          if (auction.rebid.highestBidderId === playerId && auction.rebid.currentBid > 0) {
            isLeader = true;
            leaderBid = auction.rebid.currentBid;
          }
        } else if (!auction.revealedBids) {
          hasBlindLock = auction.submittedPlayerIds.includes(playerId);
        }
        break;
      }

      case 'FIXED_PRICE': {
        isPassed = auction.passedPlayerIds.includes(playerId);
        if (auction.substep === 'SET_PRICE') {
          isActive = auction.auctioneerId === playerId;
        } else {
          isActive = auction.turnQueue[auction.queueIndex] === playerId;
        }
        break;
      }

      case 'DOUBLE_OFFER': {
        isPassed = auction.askedPlayerIds.includes(playerId);
        isActive = auction.offerTurnPlayerId === playerId;
        break;
      }
    }
  }

  return {
    isSeller,
    isPicking,
    isLeader,
    leaderBid,
    isActive,
    isPassed,
    hasBlindLock,
    isWinner,
  };
}

function deriveBeeMood(
  status: SeatStatus,
  isOffline: boolean,
  isShouting: boolean
): BeeMood {
  if (isOffline) return 'offline';
  if (status.isWinner) return 'winner';
  if (isShouting) return 'shouting';
  if (status.isPassed && !status.isLeader && !status.isSeller) return 'passed';
  if (status.hasBlindLock) return 'locked';
  if (status.isActive) return 'active';
  if (status.isLeader) return 'leader';
  if (status.isSeller) return 'seller';
  return 'idle';
}

export const TvClockwiseTableStrip: React.FC<TvClockwiseTableStripProps> = ({
  state,
  prompt,
  canSkipTimer = false,
  onSkipTimer,
  isShowingSaleResult,
  isHost = false,
  onAction,
  openHeatLevel = 0,
  bidCallouts,
  easelPulseControls,
}) => {
  const { locale, t } = useI18n();
  const { artistMap } = useArtists();
  const reducedMotion = prefersReducedMotion();
  const rawMarkerId = useId();
  const arrowheadMarkerId = `tv-cw-arrowhead-${rawMarkerId.replace(/:/g, '')}`;

  const isBeat = Boolean(state.activeTimer?.kind === 'BEAT' && state.announcement);
  const localizedBeat =
    isBeat && state.announcement ? localizeAnnouncement(state.announcement, locale) : null;
  const showTimer = Boolean(
    state.activeTimer &&
      state.activeTimer.kind !== 'SEASON_SUMMARY' &&
      !state.activeTimer.manualOnly
  );
  const countdown = useCountdown(showTimer ? state.activeTimer : null);

  const [activeShouts, setActiveShouts] = useState<Record<string, TvShoutEvent>>({});
  const prevSnapshotRef = useRef<TvShoutSnapshot | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());

  // Clear only pending timers on unmount so StrictMode remounts keep prevSnapshotRef intact.
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const next = extractTvShoutSnapshot(state);
    const prev = prevSnapshotRef.current;

    // Seed silently on mount/reconnect so initial board state never replays stale shouts.
    if (prev === null) {
      prevSnapshotRef.current = next;
      return;
    }

    prevSnapshotRef.current = next;

    if (next.phase === 'LOBBY') {
      const timers = timersRef.current;
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
      setActiveShouts((cur) => (Object.keys(cur).length === 0 ? cur : {}));
      return;
    }

    const events = deriveTvShoutEvents(prev, next, state);
    if (events.length === 0) return;

    const timers = timersRef.current;

    setActiveShouts((cur) => {
      const updated: Record<string, TvShoutEvent> = { ...cur };
      for (const ev of events) {
        updated[ev.playerId] = ev;
      }
      return updated;
    });

    for (const ev of events) {
      const existingTimer = timers.get(ev.playerId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      const timeoutId = window.setTimeout(() => {
        timers.delete(ev.playerId);
        setActiveShouts((cur) => {
          if (cur[ev.playerId]?.id !== ev.id) return cur;
          const copy = { ...cur };
          delete copy[ev.playerId];
          return copy;
        });
      }, ev.ttlMs);
      timers.set(ev.playerId, timeoutId);
    }
  }, [state]);

  // Fixed clockwise seating order (0..N-1) — never reorder mid-game.
  const seatedPlayers = useMemo(
    () => [...state.players].sort((a, b) => a.seatIndex - b.seatIndex),
    [state.players]
  );

  const seatPositions = useMemo(
    () => computeRoundTableSeats(seatedPlayers.length, 43.5, 40.5, 50, 51),
    [seatedPlayers.length]
  );

  if (seatedPlayers.length === 0) {
    return null;
  }

  const defaultIsSaleBeat = Boolean(
    state.activeTimer?.kind === 'BEAT' &&
      state.announcement?.kind === 'BID_WINNER' &&
      state.lastAuctionResult &&
      state.lastAuctionResult.lotCards.length > 0
  );
  const isSaleBeat = Boolean(
    (isShowingSaleResult ?? defaultIsSaleBeat) &&
      state.lastAuctionResult &&
      state.lastAuctionResult.lotCards.length > 0
  );
  const isLastSaleNoSale = Boolean(
    state.lastAuctionResult &&
      state.lastAuctionResult.price === 0 &&
      state.lastAuctionResult.winnerId === state.lastAuctionResult.auctioneerId
  );
  const saleWinnerId =
    isSaleBeat && !isLastSaleNoSale ? state.lastAuctionResult?.winnerId ?? null : null;
  const sellerId = getAuctionSellerId(state.auction);
  const beeSize = seatedPlayers.length >= 9 ? 50 : 56;

  const renderSup = (id: string | null | undefined): React.ReactNode => {
    const found = seatedPlayers.find((pl) => pl.id === id);
    return found ? <PlayerSup joinOrder={found.joinOrder} name={found.name} /> : '—';
  };

  const renderShoutContent = (ev: TvShoutEvent): React.ReactNode => {
    switch (ev.kind) {
      case 'BID': {
        const amount = ev.amount ?? 0;
        const showDelta = ev.delta !== undefined && ev.delta > 0 && ev.amount !== ev.delta;
        return (
          <>
            <span className="tv-shout-main">${amount}!</span>
            {showDelta && <span className="tv-shout-delta">+${ev.delta}</span>}
          </>
        );
      }
      case 'PASS':
        return <span className="tv-shout-main">{t('tvShout.pass')}</span>;
      case 'GAVEL_ONCE':
        return <span className="tv-shout-main">{t('tvShout.gavelOnce')}</span>;
      case 'GAVEL_TWICE':
        return <span className="tv-shout-main">{t('tvShout.gavelTwice')}</span>;
      case 'GAVEL_SOLD':
        return <span className="tv-shout-main">{t('tvShout.gavelSold')}</span>;
      case 'BLIND_LOCK':
        return <span className="tv-shout-main">{t('tvShout.blindLock')}</span>;
      case 'BLIND_REVEAL_BID':
        return <span className="tv-shout-main">${ev.amount ?? 0}</span>;
      case 'FIXED_ASK':
        return (
          <span className="tv-shout-main">
            {t('tvShout.fixedAsk', { amount: ev.amount ?? 0 })}
          </span>
        );
      case 'FIXED_BUY':
        return (
          <span className="tv-shout-main">
            {t('tvShout.fixedBuy', { amount: ev.amount ?? 0 })}
          </span>
        );
      case 'DOUBLE_OFFER':
        return <span className="tv-shout-main">{t('tvShout.doubleOffer')}</span>;
      case 'DOUBLE_TAKEOVER':
        return <span className="tv-shout-main">{t('tvShout.doubleTakeover')}</span>;
      case 'WON':
        return (
          <span className="tv-shout-main">
            {t('tvShout.won', { amount: ev.amount ?? 0 })}
          </span>
        );
      case 'NO_SALE':
        return <span className="tv-shout-main">{t('tvShout.noSale')}</span>;
    }
  };

  const renderCenterpiece = (): React.ReactNode => {
    // Case 1 — Sale Result
    if (isSaleBeat && state.lastAuctionResult) {
      const result = state.lastAuctionResult;
      const artistId = result.lotCards[0]?.artist;
      const artist = artistId ? artistMap[artistId] : undefined;
      const auctionInfo = getLocalizedAuctionInfo(result.auctionType, locale);
      const winner = state.players.find((pl) => pl.id === result.winnerId);
      const seller = state.players.find((pl) => pl.id === result.auctioneerId);
      const nextPlayer = state.players.find((pl) => pl.id === state.currentTurnPlayerId);
      const isNoSale = result.price === 0 && result.winnerId === result.auctioneerId;
      const isDouble = result.lotCards.length > 1;

      return (
        <div
          className={`tv-round-center-stage is-sale-result ${isNoSale ? 'is-no-sale' : 'is-sold anim-shockwave'}`}
          style={artist ? { borderLeft: `6px solid ${artist.accentColor}` } : undefined}
        >
          <div
            className={`tv-center-cards${isDouble ? ' is-double' : ''}`}
            key={result.lotCards.map((c) => c.id).join(',')}
          >
            {result.lotCards.map((c, idx) =>
              reducedMotion ? (
                <div
                  key={c.id}
                  className={isDouble ? 'anim-card-shimmer' : undefined}
                  style={{ display: 'inline-flex', borderRadius: 12 }}
                >
                  <PaintingCard card={c} size="normal" highlighted />
                </div>
              ) : (
                <motion.div
                  key={c.id}
                  className={isDouble ? 'anim-card-shimmer' : undefined}
                  style={{ display: 'inline-flex', borderRadius: 12 }}
                  initial={
                    isDouble
                      ? {
                          opacity: 0,
                          x: idx === 0 ? -18 : 18,
                          y: 12,
                          scale: 0.92,
                          rotate: idx === 0 ? -6 : 6,
                        }
                      : { opacity: 0, y: 18, scale: 0.92, rotate: -2 }
                  }
                  animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
                  transition={SPRINGS.card}
                >
                  <PaintingCard card={c} size="normal" highlighted />
                </motion.div>
              )
            )}
          </div>

          <div className="tv-center-info">
            <div className="tv-center-eyebrow">
              <span className={`badge ${isNoSale ? '' : 'badge-accent'}`}>
                {isNoSale ? t('badge.noSale') : t('arena.soldBadge')}
              </span>
              <span className="badge">
                {auctionInfo.symbol} {auctionInfo.name}
              </span>
            </div>

            <div className={`tv-center-price${isNoSale ? '' : ' anim-gavel-slam'}`}>
              {isNoSale ? '$0' : `$${result.price}`}
            </div>

            <div className="tv-center-meta">
              <span className="tv-center-meta-item">
                <span className="muted">{t('arena.winner')}</span>{' '}
                {winner ? (
                  <PlayerCard joinOrder={winner.joinOrder} name={winner.name} active />
                ) : (
                  '—'
                )}
              </span>
              <span className="tv-center-meta-item">
                <span className="muted">{t('arena.paidTo')}</span>{' '}
                {isNoSale ? (
                  <strong>{t('tv.freeKeeps')}</strong>
                ) : result.paidToBank ? (
                  <strong>{t('app.bank')}</strong>
                ) : seller ? (
                  <PlayerCard joinOrder={seller.joinOrder} name={seller.name} />
                ) : (
                  '—'
                )}
              </span>
            </div>

            {result.hiddenBidsRevealed && (() => {
              const sortedBidders = sortPlayersByRevealedBid(
                state.players,
                result.hiddenBidsRevealed,
                result.auctioneerId,
                result.winnerId
              );
              const topBidders = sortedBidders.slice(0, MAX_CENTER_REVEAL_BIDS);
              const extraCount = Math.max(0, sortedBidders.length - topBidders.length);
              return (
                <div className="tv-center-bids" aria-label={t('lastSale.bidsAria')}>
                  <span className="last-sale-bids-label">{t('arena.bidsLabel')}</span>
                  {topBidders.map((p, idx) => (
                    <span
                      key={p.id}
                      className={`tv-center-bid-chip ${p.id === result.winnerId ? 'is-winner' : ''}`}
                    >
                      <span className="tv-center-bid-rank">#{idx + 1}</span>
                      <PlayerCard
                        joinOrder={p.joinOrder}
                        name={p.name}
                        bare
                        suffix={`: $${result.hiddenBidsRevealed?.[p.id] ?? 0}`}
                      />
                    </span>
                  ))}
                  {extraCount > 0 && (
                    <span className="tv-center-bid-more">+{extraCount}</span>
                  )}
                </div>
              );
            })()}

            <div className="tv-center-footer">
              <div className="tv-center-next">
                {state.phase === 'ROUND_SUMMARY' ? (
                  <span>{t('tv.seasonCompleteReady', { round: state.round })}</span>
                ) : nextPlayer ? (
                  <>
                    <span className="muted">{t('arena.nextToChoose')}</span>
                    <PlayerCard joinOrder={nextPlayer.joinOrder} name={nextPlayer.name} />
                  </>
                ) : null}
              </div>
              {isHost && onAction && (
                <button
                  type="button"
                  className="btn-sm btn-primary"
                  onClick={() =>
                    onAction({ type: 'CONTINUE_AFTER_AUCTION', playerId: '' })
                  }
                >
                  {state.phase === 'ROUND_SUMMARY' ? t('tv.viewPayouts') : t('arena.nextTurn')}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // Case 2 — Active Auction
    if (state.auction) {
      const auction = state.auction;
      const lotCards =
        auction.kind === 'DOUBLE_OFFER' ? [auction.firstCard] : auction.lotCards;
      const leadArtistId = lotCards[0]?.artist;
      const artist = leadArtistId ? artistMap[leadArtistId] : undefined;
      const auctionLabel =
        auction.kind === 'DOUBLE_OFFER'
          ? getLocalizedAuctionInfo('DOUBLE', locale)
          : getLocalizedAuctionInfo(auction.kind, locale);
      const isDouble = lotCards.length > 1;
      const openHeatClass =
        auction.kind === 'OPEN' && openHeatLevel > 0 ? `bid-heat-${openHeatLevel}` : '';
      const hasDynamicBadges =
        (auction.kind === 'OPEN' &&
          (auction.gavelStage === 1 || auction.gavelStage === 2 || openHeatLevel >= 2)) ||
        (auction.kind === 'HIDDEN' && Boolean(auction.rebid));

      return (
        <div
          className={['tv-round-center-stage', 'is-live', openHeatClass]
            .filter(Boolean)
            .join(' ')}
          style={artist ? { borderLeft: `6px solid ${artist.accentColor}` } : undefined}
        >
          <motion.div
            className={`tv-center-cards${isDouble ? ' is-double' : ''}`}
            key={lotCards.map((c) => c.id).join(',')}
            animate={auction.kind === 'OPEN' ? easelPulseControls : undefined}
          >
            {lotCards.map((c, idx) =>
              reducedMotion ? (
                <div
                  key={c.id}
                  className={
                    isDouble || auction.kind === 'DOUBLE_OFFER'
                      ? 'anim-card-shimmer'
                      : undefined
                  }
                  style={{ display: 'inline-flex', borderRadius: 12 }}
                >
                  <PaintingCard card={c} size="normal" highlighted />
                </div>
              ) : (
                <motion.div
                  key={c.id}
                  className={
                    isDouble || auction.kind === 'DOUBLE_OFFER'
                      ? 'anim-card-shimmer'
                      : undefined
                  }
                  style={{ display: 'inline-flex', borderRadius: 12 }}
                  initial={
                    isDouble
                      ? {
                          opacity: 0,
                          x: idx === 0 ? -18 : 18,
                          y: 12,
                          scale: 0.92,
                          rotate: idx === 0 ? -6 : 6,
                        }
                      : { opacity: 0, y: 20, scale: 0.92, rotate: -2 }
                  }
                  animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
                  transition={SPRINGS.card}
                >
                  <PaintingCard card={c} size="normal" highlighted revealFlip />
                </motion.div>
              )
            )}
          </motion.div>

          <div className="tv-center-info">
            <div className="tv-center-eyebrow">
              <span className="tv-center-auction-title">
                {auctionLabel.symbol} {auctionLabel.loudTitle}
              </span>
              <span className="badge badge-ink">
                {isDouble ? t('arena.doubleLot') : t('arena.singleLot')}
              </span>
            </div>

            {hasDynamicBadges && (
              <div className="tv-center-badges">
                {auction.kind === 'OPEN' && auction.gavelStage === 1 && (
                  <span className="badge badge-alert tv-gavel-stamp anim-gavel-once">
                    {t('arena.goingOnce')}
                  </span>
                )}
                {auction.kind === 'OPEN' && auction.gavelStage === 2 && (
                  <span className="badge badge-alert tv-gavel-stamp anim-gavel-twice">
                    {t('arena.goingTwice')}
                  </span>
                )}
                {auction.kind === 'OPEN' && openHeatLevel >= 2 && (
                  <span
                    key={`heat-${openHeatLevel}`}
                    className={`badge bid-heat-badge ${openHeatLevel >= 3 ? 'badge-alert is-war' : 'badge-accent'}`}
                    role="status"
                    aria-live="polite"
                  >
                    {openHeatLevel >= 3 ? t('stageFx.biddingWar') : t('stageFx.heatingUp')}
                  </span>
                )}
                {auction.kind === 'HIDDEN' && auction.rebid && (
                  <span className="badge badge-alert tv-gavel-stamp">
                    {t('tv.tieRebidStamp')}
                  </span>
                )}
              </div>
            )}

            {auction.kind === 'OPEN' && (
              <>
                <div className="tv-center-price-wrap" style={{ position: 'relative' }}>
                  {bidCallouts && bidCallouts.length > 0 && (
                    <div className="bid-war-callout-layer" aria-hidden="true">
                      {bidCallouts.map((c) => (
                        <span key={c.id} className="bid-war-callout">
                          {c.text}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="tv-center-label">{t('tv.highBidLabel')}</div>
                  {reducedMotion ? (
                    <div className="tv-center-price">
                      {auction.currentBid > 0 ? `$${auction.currentBid}` : t('tv.openWord')}
                    </div>
                  ) : (
                    <motion.div
                      key={auction.currentBid}
                      className="tv-center-price"
                      initial={{ scale: 1.18, y: -3 }}
                      animate={{ scale: 1, y: 0 }}
                      transition={SPRINGS.gavel}
                    >
                      {auction.currentBid > 0 ? `$${auction.currentBid}` : t('tv.openWord')}
                    </motion.div>
                  )}
                </div>
                <div className="tv-center-meta">
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('arena.leader')}</span>{' '}
                    {auction.highestBidderId
                      ? renderSup(auction.highestBidderId)
                      : t('arena.noBidsYet')}
                  </span>
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('tv.sellerLabel')}</span>{' '}
                    {renderSup(auction.auctioneerId)}
                  </span>
                </div>
              </>
            )}

            {auction.kind === 'ONCE_AROUND' && (
              <>
                <div className="tv-center-label">{t('tv.onceHighBidLabel')}</div>
                <div className="tv-center-price">
                  {auction.currentBid > 0 ? `$${auction.currentBid}` : t('tv.openWord')}
                </div>
                <div className="tv-center-meta">
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('tv.biddingLabel')}</span>{' '}
                    {renderSup(auction.turnQueue[auction.queueIndex])}
                  </span>
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('arena.leader')}</span>{' '}
                    {auction.highestBidderId
                      ? renderSup(auction.highestBidderId)
                      : t('arena.noBidsYet')}
                  </span>
                </div>
              </>
            )}

            {auction.kind === 'HIDDEN' && !auction.rebid && (
              <>
                <div className="tv-center-label">{t('tv.blindLockedLabel')}</div>
                <div className="tv-center-price">
                  <span aria-hidden="true">🔒 </span>
                  {auction.submittedPlayerIds.length} / {state.players.length}
                </div>
                <div className="tv-center-meta">
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('tv.sellerLabel')}</span>{' '}
                    {renderSup(auction.auctioneerId)}
                  </span>
                </div>
              </>
            )}

            {auction.kind === 'HIDDEN' && auction.rebid && (() => {
              const rebid = auction.rebid;
              const liveBids: Record<string, number> = {};
              for (const pid of rebid.tiedPlayerIds) {
                liveBids[pid] = rebid.rebidBids?.[pid] ?? rebid.baseBid;
              }
              if (
                rebid.highestBidderId &&
                Object.prototype.hasOwnProperty.call(liveBids, rebid.highestBidderId)
              ) {
                liveBids[rebid.highestBidderId] = Math.max(
                  liveBids[rebid.highestBidderId],
                  rebid.currentBid
                );
              }
              const sortedTied = sortPlayersByRevealedBid(
                state.players,
                liveBids,
                auction.auctioneerId,
                rebid.highestBidderId
              );
              const topTied = sortedTied.slice(0, MAX_CENTER_REVEAL_BIDS);
              const extraCount = Math.max(0, sortedTied.length - topTied.length);
              return (
                <>
                  <div className="tv-center-label">{t('tv.highestRebidLabel')}</div>
                  <div className="tv-center-price">${rebid.currentBid}</div>
                  <div className="tv-center-bids" aria-label={t('tv.tiedLabel')}>
                    <span className="last-sale-bids-label">{t('tv.tiedLabel')}</span>
                    {topTied.map((p, idx) => {
                      const isLeader = p.id === rebid.highestBidderId;
                      const isPassed = rebid.passedPlayerIds.includes(p.id);
                      return (
                        <span
                          key={p.id}
                          className={[
                            'tv-center-bid-chip',
                            isLeader ? 'is-winner' : '',
                            isPassed ? 'is-passed' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        >
                          <span className="tv-center-bid-rank">#{idx + 1}</span>
                          <PlayerCard
                            joinOrder={p.joinOrder}
                            name={p.name}
                            bare
                            suffix={`: $${liveBids[p.id] ?? rebid.baseBid}`}
                          />
                        </span>
                      );
                    })}
                    {extraCount > 0 && (
                      <span className="tv-center-bid-more">+{extraCount}</span>
                    )}
                  </div>
                </>
              );
            })()}

            {auction.kind === 'FIXED_PRICE' && (
              <>
                <div className="tv-center-label">{t('tv.fixedPriceLabel')}</div>
                <div
                  key={
                    auction.substep === 'OFFER_AROUND'
                      ? `price-${auction.price}`
                      : 'set-price'
                  }
                  className={`tv-center-price${auction.substep === 'OFFER_AROUND' ? ' anim-price-stamp' : ''}`}
                >
                  {auction.substep === 'SET_PRICE'
                    ? t('tv.setPriceDots')
                    : `$${auction.price}`}
                </div>
                <div className="tv-center-meta">
                  <span className="tv-center-meta-item">
                    <span className="muted">
                      {auction.substep === 'SET_PRICE'
                        ? t('tv.sellerLabel')
                        : t('arena.offeredTo')}
                    </span>{' '}
                    {auction.substep === 'SET_PRICE'
                      ? renderSup(auction.auctioneerId)
                      : renderSup(auction.turnQueue[auction.queueIndex])}
                  </span>
                </div>
              </>
            )}

            {auction.kind === 'DOUBLE_OFFER' && (
              <>
                <div className="tv-center-label">{t('tv.doublePairingLabel')}</div>
                <div className="tv-center-price is-text">
                  {artist ? artist.name : '—'}
                </div>
                <div className="tv-center-meta">
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('tv.decidingLabel')}</span>{' '}
                    {renderSup(auction.offerTurnPlayerId)}
                  </span>
                  <span className="tv-center-meta-item">
                    <span className="muted">{t('tv.passedLabel')}</span>{' '}
                    <strong>
                      {auction.askedPlayerIds.length} / {state.players.length}
                    </strong>
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      );
    }

    // Case 3 — Waiting for Card Play
    if (state.phase === 'AWAITING_CARD_PLAY') {
      const picker = seatedPlayers.find((pl) => pl.id === state.currentTurnPlayerId);
      const lastRes = state.lastAuctionResult;
      const lastArtistId = lastRes?.lotCards[0]?.artist;
      const lastArtist = lastArtistId ? artistMap[lastArtistId] : undefined;
      const lastNoSale = Boolean(
        lastRes && lastRes.price === 0 && lastRes.winnerId === lastRes.auctioneerId
      );
      const lastWinner =
        lastRes && !lastNoSale
          ? seatedPlayers.find((pl) => pl.id === lastRes.winnerId)
          : undefined;

      return (
        <div className="tv-round-center-stage is-picking">
          <span className="badge badge-ink">{t('tv.choosingNext')}</span>
          <div className="tv-center-picker">
            <span aria-hidden="true">🎨</span>
            {picker ? (
              <PlayerCard joinOrder={picker.joinOrder} name={picker.name} active />
            ) : (
              '—'
            )}
            <span className="muted">{t('tv.pickFromPhone')}</span>
          </div>
          {lastRes && (
            <div className="tv-center-last-sale" aria-label={t('lastSale.aria')}>
              <span className="muted">{t('lastSale.label')}</span>
              {lastArtist && (
                <span
                  className="color-pip"
                  style={{ background: lastArtist.accentColor }}
                  aria-hidden="true"
                />
              )}
              {lastArtist && <strong>{lastArtist.name}</strong>}
              <span className={lastNoSale ? 'muted' : 'tv-center-last-sale-price'}>
                {lastNoSale ? t('badge.noSale') : `$${lastRes.price}`}
              </span>
              {lastWinner && (
                <span className="muted">
                  P{lastWinner.joinOrder} {lastWinner.name}
                </span>
              )}
            </div>
          )}
        </div>
      );
    }

    // Case 4 — Fallback (ROUND_SUMMARY / GAME_OVER / other)
    return (
      <div className="tv-round-center-stage is-idle">
        <div className="tv-round-center-season">S{state.round}/4</div>
      </div>
    );
  };

  const renderSeatBody = (
    p: SanitizedPlayerState,
    status: SeatStatus,
    shout: TvShoutEvent | undefined,
    bubbleAlign: BubbleAlign,
    size: number
  ): React.ReactNode => {
    const isOffline = !p.connected && !p.isTestPlayer;
    const isShouting =
      Boolean(shout) && shout?.tone !== 'pass' && shout?.tone !== 'lock';
    const mood = deriveBeeMood(status, isOffline, isShouting);

    const bubbleClasses = shout
      ? [
          'tv-shout-bubble',
          `is-${shout.tone}`,
          shout.highlight ? 'is-highlight' : '',
        ]
          .filter(Boolean)
          .join(' ')
      : '';

    const showPassChip = status.isPassed && !status.isLeader && !status.isSeller;

    return (
      <>
        <div
          className={`tv-shout-anchor align-${bubbleAlign}`}
          aria-live="polite"
          aria-atomic="true"
        >
          {reducedMotion ? (
            shout ? (
              <div key={shout.id} className={bubbleClasses} role="status">
                {renderShoutContent(shout)}
              </div>
            ) : null
          ) : (
            <AnimatePresence mode="popLayout">
              {shout && (
                <motion.div
                  key={shout.id}
                  className={bubbleClasses}
                  role="status"
                  initial={{ opacity: 0, y: 10, scale: 0.65 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.85 }}
                  transition={SPRINGS.snappy}
                >
                  {renderShoutContent(shout)}
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>

        <div className="tv-bee-figure">
          <GeminiBeeAvatar
            seatIndex={p.seatIndex}
            joinOrder={p.joinOrder}
            mood={mood}
            isSeller={status.isSeller}
            isLeader={status.isLeader}
            isShouting={isShouting}
            shoutTone={shout?.tone}
            reducedMotion={reducedMotion}
            size={size}
          />
        </div>

        <div className="tv-bee-nameplate">
          <div className="tv-bee-nameplate-main">
            <span className="tv-seat-num">P{p.joinOrder}</span>
            <span className="tv-seat-name" title={p.name}>
              {p.name}
            </span>
          </div>
          {(status.isWinner ||
            (status.isLeader && status.leaderBid !== null) ||
            status.isSeller ||
            status.hasBlindLock ||
            status.isPicking ||
            showPassChip) && (
            <div className="tv-bee-chips">
              {status.isWinner && (
                <span className="tv-seat-chip is-win">
                  <span aria-hidden="true">🏆</span>
                </span>
              )}
              {status.isLeader && status.leaderBid !== null && (
                <span className="tv-seat-chip is-leader">
                  <span aria-hidden="true">👑</span> ${status.leaderBid}
                </span>
              )}
              {status.isPicking && (
                <span className="tv-seat-chip is-turn">
                  <span aria-hidden="true">🎨</span>
                </span>
              )}
              {status.isSeller && (
                <span className="tv-seat-chip is-seller">
                  <span aria-hidden="true">🔨</span>
                </span>
              )}
              {status.hasBlindLock && (
                <span className="tv-seat-chip is-lock">
                  <span aria-hidden="true">🔒</span>
                </span>
              )}
              {showPassChip && (
                <span className="tv-seat-chip is-pass">{t('tvShout.pass')}</span>
              )}
            </div>
          )}
        </div>
      </>
    );
  };

  const getSeatStateClasses = (
    baseClass: string,
    status: SeatStatus,
    isOffline: boolean,
    shout: TvShoutEvent | undefined
  ): string => {
    const isShouting =
      Boolean(shout) && shout?.tone !== 'pass' && shout?.tone !== 'lock';
    return [
      baseClass,
      status.isActive ? 'is-active' : '',
      status.isLeader ? 'is-leader' : '',
      status.isPassed && !status.isLeader && !status.isSeller ? 'is-passed' : '',
      status.isWinner ? 'is-winner' : '',
      status.isSeller ? 'is-seller' : '',
      status.hasBlindLock ? 'is-locked' : '',
      isOffline ? 'is-offline' : '',
      shout ? 'has-bubble' : '',
      isShouting ? 'is-shouting' : '',
    ]
      .filter(Boolean)
      .join(' ');
  };

  const actionHeadline = prompt ? (localizedBeat ? localizedBeat.title : prompt.headline) : '';
  const actionAccentColor = prompt
    ? isBeat && state.announcement?.accentColor
      ? state.announcement.accentColor
      : prompt.accentColor
    : undefined;
  const actionBadgeClass = isBeat
    ? 'prompt-status-badge badge badge-accent'
    : prompt?.viewerBadge === 'HOST ACTION'
      ? 'prompt-status-badge badge badge-accent'
      : 'prompt-status-badge badge';
  const actionStatusContent: React.ReactNode = !prompt
    ? null
    : isBeat && state.announcement && localizedBeat
      ? state.announcement.kind === 'BID_WINNER'
        ? localizedBeat.isNoSale
          ? t('badge.noSale')
          : t('badge.soldHammer')
        : t('badge.seasonNum', { season: state.announcement.season })
      : prompt.pendingActors.length === 1
        ? (
            <>
              {t('badge.pending')}{' '}
              <PlayerSup
                joinOrder={prompt.pendingActors[0].joinOrder}
                name={prompt.pendingActors[0].name}
              />
            </>
          )
        : t('badge.waiting');

  return (
    <section
      className="tv-table-strip tv-round-table-section"
      aria-label={t('tvShout.tableOrderTitle')}
    >
      {prompt ? (
        <div
          className={[
            'tv-table-action-bar',
            isBeat ? 'is-beat' : '',
            countdown?.urgent ? 'is-urgent' : '',
            countdown?.paused ? 'is-paused' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={actionAccentColor ? { borderLeftColor: actionAccentColor } : undefined}
          aria-live={isBeat ? 'assertive' : 'polite'}
        >
          <div className="tv-table-action-row">
            <div className="tv-table-action-left">
              <span className="tv-table-action-headline">
                <RichPlayerText text={actionHeadline} players={state.players} />
              </span>
              <span className={actionBadgeClass}>{actionStatusContent}</span>
            </div>
            <div className="tv-table-action-right">
              <span className="tv-table-seat-meta">
                {seatedPlayers.length}P · {t('tvShout.clockwiseHint')}
              </span>
              {countdown && (
                <span
                  className={`tv-table-timer-pill ${countdown.urgent ? 'is-urgent' : ''} ${countdown.paused ? 'is-paused' : ''}`}
                >
                  {countdown.formatted}
                  {countdown.paused ? t('app.pausedSuffix') : ''}
                </span>
              )}
              {countdown && canSkipTimer && onSkipTimer && (
                <button
                  type="button"
                  className="btn-sm timer-skip-btn"
                  onClick={onSkipTimer}
                  title={t('app.skipTimerTitle')}
                >
                  {t('app.skipTimer')}
                </button>
              )}
            </div>
          </div>
          {countdown && (
            <div className="tv-table-timer-track" aria-hidden="true">
              <div
                className={`tv-table-timer-fill ${countdown.urgent ? 'is-urgent' : ''} ${countdown.paused ? 'is-paused' : ''}`}
                style={{ width: `${Math.max(0, Math.min(100, countdown.progress * 100))}%` }}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="tv-table-strip-header">
          <div className="tv-table-strip-title-row">
            <span className="tv-table-strip-title">{t('tvShout.tableOrderTitle')}</span>
            <span className="tv-table-strip-hint">{t('tvShout.clockwiseHint')}</span>
          </div>
          <span className="badge badge-ink tv-table-strip-count">
            {seatedPlayers.length}P
          </span>
        </div>
      )}

      {/* Desktop / TV Oval Round Table Arena */}
      <div className="tv-round-arena">
        <div className="tv-round-table-felt" aria-hidden="true">
          <div className="tv-round-table-ring" />
          <svg
            className="tv-round-table-arrows"
            viewBox="0 0 900 220"
            fill="none"
            focusable="false"
            aria-hidden="true"
          >
            <defs>
              <marker
                id={arrowheadMarkerId}
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 1 1.5 L 8.5 5 L 1 8.5 Z" fill="currentColor" />
              </marker>
            </defs>
            {/* 4 delicate clockwise perimeter arcs (top-right, bottom-right, bottom-left, top-left) */}
            <path
              d="M 629 29 A 412 90 0 0 1 826 73"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd={`url(#${arrowheadMarkerId})`}
            />
            <path
              d="M 826 147 A 412 90 0 0 1 629 191"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd={`url(#${arrowheadMarkerId})`}
            />
            <path
              d="M 271 191 A 412 90 0 0 1 74 147"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd={`url(#${arrowheadMarkerId})`}
            />
            <path
              d="M 74 73 A 412 90 0 0 1 271 29"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd={`url(#${arrowheadMarkerId})`}
            />
          </svg>
        </div>

        {renderCenterpiece()}

        <div className="tv-round-seats" role="list">
          {seatedPlayers.map((p, idx) => {
            const pos = seatPositions[idx];
            if (!pos) return null;
            const status = computeSeatStatus(p.id, state, sellerId, isSaleBeat, saleWinnerId);
            const shout = activeShouts[p.id];
            const isOffline = !p.connected && !p.isTestPlayer;

            return (
              <div
                key={p.id}
                role="listitem"
                className={getSeatStateClasses('tv-round-seat', status, isOffline, shout)}
                style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
              >
                {renderSeatBody(p, status, shout, pos.bubbleAlign, beeSize)}
              </div>
            );
          })}
        </div>
      </div>

      {/* Compact Mobile Fallback Centerpiece + Grid (<= 760px) */}
      <div className="tv-round-mobile-center">{renderCenterpiece()}</div>
      <div className="tv-round-compact-grid" role="list">
        {seatedPlayers.map((p) => {
          const status = computeSeatStatus(p.id, state, sellerId, isSaleBeat, saleWinnerId);
          const shout = activeShouts[p.id];
          const isOffline = !p.connected && !p.isTestPlayer;

          return (
            <div
              key={p.id}
              role="listitem"
              className={getSeatStateClasses('tv-round-compact-seat', status, isOffline, shout)}
            >
              {renderSeatBody(p, status, shout, 'center', 48)}
            </div>
          );
        })}
      </div>
    </section>
  );
};
