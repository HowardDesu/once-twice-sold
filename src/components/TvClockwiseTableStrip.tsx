import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useI18n } from '../i18n/I18nContext';
import { SPRINGS, prefersReducedMotion } from '../shared/motion';
import {
  TvShoutEvent,
  TvShoutSnapshot,
  deriveTvShoutEvents,
  extractTvShoutSnapshot,
} from '../shared/tvShoutEvents';
import { SanitizedAuctionState, SanitizedGameState } from '../shared/types';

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

export const TvClockwiseTableStrip: React.FC<TvClockwiseTableStripProps> = ({ state }) => {
  const { t } = useI18n();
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

  return (
    <section
      className="tv-table-strip"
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

      <div className="tv-table-strip-row" role="list">
        {seatedPlayers.map((p, idx) => {
          const status = computeSeatStatus(p.id, state, sellerId, isSaleBeat, saleWinnerId);
          const shout = activeShouts[p.id];
          const isOffline = !p.connected && !p.isTestPlayer;

          const seatClasses = [
            'tv-seat-card',
            status.isActive ? 'is-active' : '',
            status.isLeader ? 'is-leader' : '',
            status.isPassed ? 'is-passed' : '',
            status.isWinner ? 'is-winner' : '',
            status.isSeller ? 'is-seller' : '',
            isOffline ? 'is-offline' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const bubbleClasses = shout
            ? [
                'tv-shout-bubble',
                `is-${shout.tone}`,
                shout.highlight ? 'is-highlight' : '',
              ]
                .filter(Boolean)
                .join(' ')
            : '';

          return (
            <React.Fragment key={p.id}>
              <div className="tv-seat-slot" role="listitem">
                <div className="tv-shout-anchor" aria-live="polite" aria-atomic="true">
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

                <div className={seatClasses}>
                  <div className="tv-seat-top">
                    <span className="tv-seat-num">P{p.joinOrder}</span>
                    <span className="tv-seat-name" title={p.name}>
                      {p.name}
                    </span>
                  </div>

                  <div className="tv-seat-chips">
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
                        <span aria-hidden="true">🎨</span> {t('app.turn')}
                      </span>
                    )}
                    {status.isSeller && (
                      <span className="tv-seat-chip is-seller">
                        <span aria-hidden="true">🔨</span> {t('app.auct')}
                      </span>
                    )}
                    {status.hasBlindLock && (
                      <span className="tv-seat-chip is-lock">
                        <span aria-hidden="true">🔒</span>
                      </span>
                    )}
                    {status.isPassed && !status.isLeader && !status.isSeller && (
                      <span className="tv-seat-chip is-pass">{t('tvShout.pass')}</span>
                    )}
                  </div>
                </div>
              </div>

              {idx < seatedPlayers.length - 1 ? (
                <span className="tv-seat-arrow" aria-hidden="true">
                  →
                </span>
              ) : (
                <span className="tv-seat-arrow is-wrap" aria-hidden="true">
                  ↻
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </section>
  );
};
