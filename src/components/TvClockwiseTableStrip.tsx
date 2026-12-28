import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { SPRINGS, prefersReducedMotion } from '../shared/motion';
import { BubbleAlign, computeRoundTableSeats } from '../shared/roundTableLayout';
import {
  TvShoutEvent,
  TvShoutSnapshot,
  deriveTvShoutEvents,
  extractTvShoutSnapshot,
} from '../shared/tvShoutEvents';
import {
  SanitizedAuctionState,
  SanitizedGameState,
  SanitizedPlayerState,
} from '../shared/types';
import { BeeMood, GeminiBeeAvatar } from './GeminiBeeAvatar';

export interface TvClockwiseTableStripProps {
  state: SanitizedGameState;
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

export const TvClockwiseTableStrip: React.FC<TvClockwiseTableStripProps> = ({ state }) => {
  const { locale, t } = useI18n();
  const { artistMap } = useArtists();
  const reducedMotion = prefersReducedMotion();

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
    () => computeRoundTableSeats(seatedPlayers.length),
    [seatedPlayers.length]
  );

  if (seatedPlayers.length === 0) {
    return null;
  }

  const isSaleBeat = Boolean(
    state.activeTimer?.kind === 'BEAT' &&
      state.announcement?.kind === 'BID_WINNER' &&
      state.lastAuctionResult
  );
  const isNoSale = Boolean(
    state.lastAuctionResult &&
      state.lastAuctionResult.price === 0 &&
      state.lastAuctionResult.winnerId === state.lastAuctionResult.auctioneerId
  );
  const saleWinnerId =
    isSaleBeat && !isNoSale ? state.lastAuctionResult?.winnerId ?? null : null;
  const sellerId = getAuctionSellerId(state.auction);
  const beeSize = seatedPlayers.length >= 9 ? 50 : 56;

  const findPlayerName = (playerId: string | null | undefined): string | null => {
    if (!playerId) return null;
    const found = seatedPlayers.find((pl) => pl.id === playerId);
    return found ? found.name : null;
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

  const renderCenterMedallion = (): React.ReactNode => {
    if (isSaleBeat && state.lastAuctionResult) {
      const result = state.lastAuctionResult;
      const artistId = result.lotCards[0]?.artist;
      const artist = artistId ? artistMap[artistId] : undefined;
      const winner = !isNoSale
        ? seatedPlayers.find((pl) => pl.id === result.winnerId)
        : undefined;

      return (
        <div className={`tv-round-center ${isNoSale ? 'is-no-sale' : 'is-sold'}`}>
          <div className="tv-round-center-top">
            {artist && (
              <span
                className="tv-round-artist-pip"
                style={{ backgroundColor: artist.accentColor }}
                aria-hidden="true"
              />
            )}
            <span className="tv-round-center-artist">
              {artist ? artist.name : `S${state.round}/4`}
            </span>
          </div>
          <div className="tv-round-center-metric">
            {isNoSale ? t('badge.noSale') : `${t('arena.soldBadge')} $${result.price}`}
          </div>
          {winner && (
            <div className="tv-round-center-sub">
              <span aria-hidden="true">🏆</span> P{winner.joinOrder} {winner.name}
            </div>
          )}
        </div>
      );
    }

    if (state.auction) {
      const auction = state.auction;
      const leadCard =
        auction.kind === 'DOUBLE_OFFER' ? auction.firstCard : auction.lotCards[0];
      const artist = leadCard ? artistMap[leadCard.artist] : undefined;
      const auctionInfo = getLocalizedAuctionInfo(
        auction.kind === 'DOUBLE_OFFER' ? 'DOUBLE' : auction.kind,
        locale
      );

      let metricNode: React.ReactNode = null;
      let subNode: React.ReactNode = null;

      switch (auction.kind) {
        case 'OPEN':
        case 'ONCE_AROUND': {
          if (auction.currentBid > 0) {
            const leaderName = findPlayerName(auction.highestBidderId);
            metricNode = `$${auction.currentBid}`;
            if (leaderName) {
              subNode = (
                <>
                  <span aria-hidden="true">👑</span> {leaderName}
                </>
              );
            }
          } else {
            metricNode = (
              <span className="tv-round-center-status">
                {t('tvShout.centerAwaitingBid')}
              </span>
            );
          }
          break;
        }
        case 'HIDDEN': {
          if (auction.rebid) {
            const leaderName = findPlayerName(auction.rebid.highestBidderId);
            metricNode = `$${auction.rebid.currentBid}`;
            if (leaderName) {
              subNode = (
                <>
                  <span aria-hidden="true">👑</span> {leaderName}
                </>
              );
            }
          } else {
            metricNode = (
              <span className="tv-round-center-status">
                {t('tvShout.centerBlindCount', {
                  submitted: auction.submittedPlayerIds.length,
                  total: seatedPlayers.length,
                })}
              </span>
            );
          }
          break;
        }
        case 'FIXED_PRICE': {
          if (auction.price !== null) {
            metricNode = `$${auction.price}`;
          } else {
            metricNode = (
              <span className="tv-round-center-status">
                {t('tvShout.centerSettingPrice')}
              </span>
            );
          }
          break;
        }
        case 'DOUBLE_OFFER': {
          metricNode = (
            <span className="tv-round-center-status">
              {t('tvShout.centerDoubleOffer')}
            </span>
          );
          break;
        }
      }

      return (
        <div className="tv-round-center is-live">
          <div className="tv-round-center-top">
            {artist && (
              <span
                className="tv-round-artist-pip"
                style={{ backgroundColor: artist.accentColor }}
                aria-hidden="true"
              />
            )}
            <span className="tv-round-center-artist">
              {artist ? artist.name : `S${state.round}/4`}
            </span>
            <span className="tv-round-mode-pill">
              <span aria-hidden="true">{auctionInfo.symbol}</span> {auctionInfo.name}
            </span>
          </div>
          <div className="tv-round-center-metric">{metricNode}</div>
          {subNode && <div className="tv-round-center-sub">{subNode}</div>}
        </div>
      );
    }

    if (state.phase === 'AWAITING_CARD_PLAY') {
      const pickerName = findPlayerName(state.currentTurnPlayerId) ?? '—';
      return (
        <div className="tv-round-center is-picking">
          <div className="tv-round-center-season">S{state.round}/4</div>
          <div className="tv-round-center-status">
            {t('tvShout.centerPicking', { name: pickerName })}
          </div>
        </div>
      );
    }

    return (
      <div className="tv-round-center is-idle">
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

  return (
    <section
      className="tv-table-strip tv-round-table-section"
      aria-label={t('tvShout.tableOrderTitle')}
    >
      <div className="tv-table-strip-header">
        <div className="tv-table-strip-title-row">
          <span className="tv-table-strip-title">{t('tvShout.tableOrderTitle')}</span>
          <span className="tv-table-strip-hint">{t('tvShout.clockwiseHint')}</span>
        </div>
        <span className="badge badge-ink tv-table-strip-count">
          {seatedPlayers.length}P
        </span>
      </div>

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
                id="tv-cw-arrowhead"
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
              markerEnd="url(#tv-cw-arrowhead)"
            />
            <path
              d="M 826 147 A 412 90 0 0 1 629 191"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd="url(#tv-cw-arrowhead)"
            />
            <path
              d="M 271 191 A 412 90 0 0 1 74 147"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd="url(#tv-cw-arrowhead)"
            />
            <path
              d="M 74 73 A 412 90 0 0 1 271 29"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeDasharray="6 6"
              strokeLinecap="round"
              markerEnd="url(#tv-cw-arrowhead)"
            />
          </svg>
        </div>

        {renderCenterMedallion()}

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

      {/* Compact Mobile Fallback Grid (<= 760px) */}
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
