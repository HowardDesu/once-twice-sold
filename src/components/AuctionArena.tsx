import React, { useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo, localizeSaleNote } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { canContinueAuctionResult, sortPlayersByRevealedBid } from '../shared/engine';
import { SPRINGS, fireSaleConfetti } from '../shared/motion';
import { ActionPrompt, sortPlayersAlphabetically } from '../shared/prompts';
import { buildAuctionResultKey } from '../shared/sfxCues';
import { computeBidHeatLevel } from '../shared/stageFxEvents';
import { GameAction, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup, RichPlayerText } from './PlayerChip';

const BID_HEAT_WINDOW_MS = 4500;
const BID_CALLOUT_TTL_MS = 950;
const MAX_BID_CALLOUTS = 3;

interface BidCallout {
  id: number;
  text: string;
}

function parseWholeDollar(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : null;
}

const PendingRosterBox: React.FC<{
  prompt: ActionPrompt;
  players: Array<{ joinOrder: number; name: string }>;
}> = ({ prompt, players }) => {
  const { t } = useI18n();
  return (
    <div className="pending-box">
      <div className="pending-label">{t('arena.waitingOn', { count: prompt.pendingActors.length })}</div>
      <div className="pending-chips">
        {prompt.pendingActors.length > 0 ? (
          prompt.pendingActors.map((a) => (
            <span key={a.id} className={`pending-chip ${a.isViewer ? 'is-you' : ''}`}>
              <span className="pending-dot" />
              <span className="pending-chip-num">P{a.joinOrder}</span> {a.name}
              {a.isViewer ? ` · ${t('app.you')}` : ''}
            </span>
          ))
        ) : prompt.hostOnly ? (
          <span className="pending-chip">
            <span className="pending-dot" />
            [{t('app.host')}]
          </span>
        ) : (
          <span className="muted" style={{ fontSize: 11 }}>
            —
          </span>
        )}
      </div>
      {prompt.nextUp && (
        <div className="next-up-strip">
          <RichPlayerText text={prompt.nextUp} players={players} />
        </div>
      )}
    </div>
  );
};

interface AuctionArenaProps {
  state: SanitizedGameState;
  activePlayer: SanitizedPlayerState | undefined;
  prompt: ActionPrompt;
  cashHidden?: boolean;
  isHost?: boolean;
  viewerPlayerId?: string | null;
  onAction: (action: GameAction) => void;
}

export const AuctionArena: React.FC<AuctionArenaProps> = ({
  state,
  activePlayer,
  prompt,
  cashHidden = false,
  isHost = false,
  viewerPlayerId = null,
  onAction,
}) => {
  const { locale, t } = useI18n();
  const { artistMap } = useArtists();
  const [bidInput, setBidInput] = useState<string>('1');
  const [fixedInput, setFixedInput] = useState<string>('');
  const [hiddenInput, setHiddenInput] = useState<string>('');
  const [peekBlindBid, setPeekBlindBid] = useState(false);
  const [gavelNowMs, setGavelNowMs] = useState<number>(() => Date.now());
  const [openHeatLevel, setOpenHeatLevel] = useState<0 | 1 | 2 | 3>(0);
  const [bidCallouts, setBidCallouts] = useState<BidCallout[]>([]);
  const easelPulseControls = useAnimationControls();
  const heatAuctionKeyRef = useRef<string | null>(null);
  const heatLastBidRef = useRef<number>(0);
  const heatTimestampsRef = useRef<number[]>([]);
  const heatDecayTimerRef = useRef<number | null>(null);
  const calloutTimersRef = useRef<Map<number, number>>(new Map());
  const calloutSeqRef = useRef<number>(0);

  const auction = state.auction;
  const gavelLockedUntil =
    auction?.kind === 'OPEN' ? auction.gavelLockedUntil : undefined;

  useEffect(() => {
    if (!gavelLockedUntil) return;
    const tick = () => setGavelNowMs(Date.now());
    tick();
    if (gavelLockedUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setGavelNowMs(now);
      if (now >= gavelLockedUntil) {
        window.clearInterval(id);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [gavelLockedUntil]);

  const currentBid =
    auction && (auction.kind === 'OPEN' || auction.kind === 'ONCE_AROUND')
      ? auction.currentBid
      : auction && auction.kind === 'HIDDEN' && auction.rebid
        ? auction.rebid.currentBid
        : 0;

  useEffect(() => {
    setBidInput(String(currentBid + 1));
  }, [currentBid, state.phase, activePlayer?.id]);

  useEffect(() => {
    setPeekBlindBid(false);
    if (auction?.kind === 'HIDDEN') {
      setHiddenInput('');
    }
    if (auction?.kind === 'FIXED_PRICE' && auction.substep === 'SET_PRICE') {
      const cash = activePlayer?.cash ?? 0;
      setFixedInput(cash === 0 ? '0' : '');
    }
  }, [auction?.kind, state.phase, activePlayer?.id, activePlayer?.cash]);

  const renderSup = (id: string | null | undefined): React.ReactNode => {
    const p = state.players.find((pl) => pl.id === id);
    return p ? <PlayerSup joinOrder={p.joinOrder} name={p.name} /> : '—';
  };

  const isShowingSaleResult = Boolean(
    state.activeTimer?.kind === 'BEAT' &&
      state.announcement?.kind === 'BID_WINNER' &&
      state.lastAuctionResult &&
      state.lastAuctionResult.lotCards.length > 0
  );

  const openAuctionKey =
    !isShowingSaleResult && auction?.kind === 'OPEN'
      ? `${state.round}:OPEN:${auction.lotCards.map((c) => c.id).join(',')}`
      : null;
  const openCurrentBid = auction?.kind === 'OPEN' ? auction.currentBid : 0;
  const openHighestBidderId = auction?.kind === 'OPEN' ? auction.highestBidderId : null;

  useEffect(() => {
    const clearAllHeatTimers = () => {
      if (heatDecayTimerRef.current !== null) {
        window.clearTimeout(heatDecayTimerRef.current);
        heatDecayTimerRef.current = null;
      }
      calloutTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      calloutTimersRef.current.clear();
    };

    const scheduleDecay = () => {
      if (heatDecayTimerRef.current !== null) {
        window.clearTimeout(heatDecayTimerRef.current);
        heatDecayTimerRef.current = null;
      }
      if (heatTimestampsRef.current.length === 0) return;
      const oldest = heatTimestampsRef.current[0];
      const delay = Math.max(50, oldest + BID_HEAT_WINDOW_MS - Date.now() + 20);
      heatDecayTimerRef.current = window.setTimeout(() => {
        heatDecayTimerRef.current = null;
        const cutoff = Date.now() - BID_HEAT_WINDOW_MS;
        heatTimestampsRef.current = heatTimestampsRef.current.filter((t) => t > cutoff);
        setOpenHeatLevel(computeBidHeatLevel(heatTimestampsRef.current.length));
        scheduleDecay();
      }, delay);
    };

    if (!openAuctionKey) {
      if (heatAuctionKeyRef.current !== null) {
        clearAllHeatTimers();
        heatAuctionKeyRef.current = null;
        heatLastBidRef.current = 0;
        heatTimestampsRef.current = [];
        setOpenHeatLevel(0);
        setBidCallouts([]);
      }
      return;
    }

    if (heatAuctionKeyRef.current !== openAuctionKey) {
      clearAllHeatTimers();
      heatAuctionKeyRef.current = openAuctionKey;
      heatLastBidRef.current = openCurrentBid;
      heatTimestampsRef.current = [];
      setOpenHeatLevel(0);
      setBidCallouts([]);
      return;
    }

    if (openCurrentBid > heatLastBidRef.current) {
      const delta = openCurrentBid - heatLastBidRef.current;
      heatLastBidRef.current = openCurrentBid;
      const now = Date.now();
      heatTimestampsRef.current = [
        ...heatTimestampsRef.current.filter((t) => now - t <= BID_HEAT_WINDOW_MS),
        now,
      ];
      setOpenHeatLevel(computeBidHeatLevel(heatTimestampsRef.current.length));
      scheduleDecay();

      const bidder = openHighestBidderId
        ? state.players.find((pl) => pl.id === openHighestBidderId)
        : undefined;
      const calloutId = ++calloutSeqRef.current;
      const calloutText = bidder ? `P${bidder.joinOrder} +$${delta}!` : `+$${delta}!`;
      setBidCallouts((prev) => [...prev, { id: calloutId, text: calloutText }].slice(-MAX_BID_CALLOUTS));
      const removeTid = window.setTimeout(() => {
        calloutTimersRef.current.delete(calloutId);
        setBidCallouts((prev) => prev.filter((item) => item.id !== calloutId));
      }, BID_CALLOUT_TTL_MS);
      calloutTimersRef.current.set(calloutId, removeTid);

      void easelPulseControls.start({
        scale: [1, 1.03, 1],
        transition: { duration: 0.26, ease: 'easeOut' },
      });
    } else if (openCurrentBid < heatLastBidRef.current) {
      heatLastBidRef.current = openCurrentBid;
    }
  }, [openAuctionKey, openCurrentBid, openHighestBidderId, state.players, easelPulseControls]);

  useEffect(() => {
    return () => {
      if (heatDecayTimerRef.current !== null) {
        window.clearTimeout(heatDecayTimerRef.current);
        heatDecayTimerRef.current = null;
      }
      calloutTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      calloutTimersRef.current.clear();
    };
  }, []);

  const badgeLabel =
    prompt.viewerBadge === 'YOUR ACTION'
      ? t('badge.yourAction')
      : prompt.viewerBadge === 'HOST ACTION'
        ? t('badge.hostAction')
        : t('badge.waiting');
  const openHeatClass = openAuctionKey && openHeatLevel > 0 ? `bid-heat-${openHeatLevel}` : '';
  const floorClass = `panel auction-floor-panel ${prompt.canViewerAct ? 'is-your-action' : ''} ${openHeatClass}`.trim();
  const floorBar = (
    <div className="auction-floor-bar">
      <span>{t('arena.floorBar', { round: state.round })}</span>
      <span className={`badge ${prompt.canViewerAct ? 'badge-accent' : ''}`}>
        {badgeLabel}
      </span>
    </div>
  );

  const confettiInitRef = useRef(false);
  const lastCelebratedKeyRef = useRef<string | null>(null);
  const currentResultKey =
    isShowingSaleResult && state.lastAuctionResult
      ? buildAuctionResultKey(state.lastAuctionResult)
      : null;

  useEffect(() => {
    if (!confettiInitRef.current) {
      confettiInitRef.current = true;
      lastCelebratedKeyRef.current = currentResultKey;
      return;
    }
    if (state.phase === 'LOBBY') {
      lastCelebratedKeyRef.current = null;
      return;
    }
    if (!isShowingSaleResult || !state.lastAuctionResult || !currentResultKey) {
      return;
    }
    if (currentResultKey === lastCelebratedKeyRef.current) {
      return;
    }
    const result = state.lastAuctionResult;
    const isNoSale = result.price === 0 && result.winnerId === result.auctioneerId;
    const effectiveViewerId = viewerPlayerId ?? activePlayer?.id ?? null;
    const isViewerWinner = Boolean(
      effectiveViewerId && result.winnerId === effectiveViewerId && !isNoSale
    );
    lastCelebratedKeyRef.current = currentResultKey;
    if (isViewerWinner) {
      fireSaleConfetti(artistMap[result.lotCards[0].artist]?.accentColor);
    }
  }, [
    state.phase,
    isShowingSaleResult,
    state.lastAuctionResult,
    currentResultKey,
    viewerPlayerId,
    activePlayer?.id,
    artistMap,
  ]);

  if (isShowingSaleResult) {
    const result = state.lastAuctionResult!;
    const artist = artistMap[result.lotCards[0].artist];
    const auctionInfo = getLocalizedAuctionInfo(result.auctionType, locale);
    const winner = state.players.find((p) => p.id === result.winnerId);
    const seller = state.players.find((p) => p.id === result.auctioneerId);
    const effectiveViewerId = viewerPlayerId ?? activePlayer?.id ?? null;
    const isNoSale = result.price === 0 && result.winnerId === result.auctioneerId;
    const isViewerWinner = Boolean(
      effectiveViewerId && result.winnerId === effectiveViewerId && !isNoSale
    );
    const lotLabel =
      result.lotCards.length > 1 ? `${result.lotCards.length}× ${artist.name}` : artist.name;
    const nextPlayer = state.players.find((p) => p.id === state.currentTurnPlayerId);
    const canContinue = canContinueAuctionResult(state, effectiveViewerId, Boolean(isHost));

    const badgeText = isNoSale ? t('badge.noSale') : isViewerWinner ? t('arena.youWonBadge') : t('arena.soldBadge');
    const badgeClass = isNoSale
      ? 'badge'
      : isViewerWinner
        ? 'badge badge-ink'
        : 'badge badge-accent';

    const continueLabel =
      state.phase === 'ROUND_SUMMARY'
        ? t('arena.viewSeasonPayouts')
        : nextPlayer && effectiveViewerId === nextPlayer.id
          ? t('arena.readyChooseNext')
          : t('arena.nextTurn');

    return (
      <section
        className={`panel auction-floor-panel sale-result-stage ${isViewerWinner ? 'is-you-won' : ''} ${isNoSale ? 'is-no-sale' : 'anim-shockwave'}`}
        aria-label={t('lastSale.aria')}
      >
        <div className="auction-floor-bar">
          <span>{t('arena.resultBar', { round: state.round })}</span>
          <span className={badgeClass}>{badgeText}</span>
        </div>

        <div
          className="sale-result-layout"
          style={{ borderLeftColor: artist.accentColor }}
        >
          <motion.div
            key={result.lotCards.map((c) => c.id).join(',')}
            className="sale-result-cards"
            initial={{ opacity: 0, y: 24, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={SPRINGS.card}
          >
            {result.lotCards.map((c, idx) => {
              const isDouble = result.lotCards.length === 2;
              return (
                <motion.div
                  key={c.id}
                  className={isDouble ? 'anim-card-shimmer' : undefined}
                  style={{ display: 'inline-flex', borderRadius: 'var(--card-radius)' }}
                  initial={
                    isDouble
                      ? { x: idx === 0 ? -18 : 18, rotate: idx === 0 ? -8 : 8, opacity: 0, scale: 0.92 }
                      : { y: 18, rotate: -3, opacity: 0, scale: 0.92 }
                  }
                  animate={{ x: 0, y: 0, rotate: 0, opacity: 1, scale: 1 }}
                  transition={SPRINGS.card}
                >
                  <PaintingCard card={c} size="normal" highlighted />
                </motion.div>
              );
            })}
          </motion.div>

          <div className="sale-result-info">
            <div className="flex-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span className="badge">
                {auctionInfo.symbol} {auctionInfo.name}
              </span>
              <span className="sale-result-lot-pill">
                <span className="color-pip" style={{ background: artist.accentColor }} />
                <strong>{lotLabel}</strong>
              </span>
            </div>

            <div className={`sale-result-headline ${isNoSale ? '' : 'anim-gavel-slam'}`}>
              {isNoSale
                ? t('arena.noSaleFree')
                : isViewerWinner
                  ? t('arena.youWonFor', { price: result.price })
                  : t('arena.soldFor', { price: result.price })}
            </div>

            <div className="sale-result-rows">
              <div className="sale-result-row">
                <span className="sale-result-label">{t('arena.winner')}</span>
                {winner ? (
                  <PlayerCard joinOrder={winner.joinOrder} name={winner.name} active />
                ) : (
                  <span>—</span>
                )}
              </div>
              <div className="sale-result-row">
                <span className="sale-result-label">{t('arena.paidTo')}</span>
                {isNoSale ? (
                  <span className="muted">{t('arena.noPayment')}</span>
                ) : result.paidToBank ? (
                  <span>{t('arena.bankOwn')}</span>
                ) : seller ? (
                  <PlayerCard joinOrder={seller.joinOrder} name={seller.name} />
                ) : (
                  <span>—</span>
                )}
              </div>
            </div>

            {result.note && (
              <div className="muted" style={{ fontSize: 12 }}>
                {localizeSaleNote(result.note, locale)}
              </div>
            )}

            {result.hiddenBidsRevealed && (
              <div className="last-sale-bids" aria-label={t('lastSale.bidsAria')}>
                <span className="last-sale-bids-label">{t('arena.bidsLabel')}</span>
                {sortPlayersByRevealedBid(
                  state.players,
                  result.hiddenBidsRevealed,
                  result.auctioneerId,
                  result.winnerId
                ).map((p) => {
                  const bid = result.hiddenBidsRevealed?.[p.id] ?? 0;
                  const won = p.id === result.winnerId;
                  return (
                    <PlayerCard
                      key={p.id}
                      joinOrder={p.joinOrder}
                      name={p.name}
                      active={won}
                      suffix={`: $${bid}`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="sale-result-footer">
          <div className="sale-result-next">
            {state.phase === 'ROUND_SUMMARY' ? (
              <span>{t('arena.seasonEndedPayouts', { round: state.round })}</span>
            ) : nextPlayer ? (
              <>
                <span className="muted">{t('arena.nextToChoose')}</span>
                <PlayerCard joinOrder={nextPlayer.joinOrder} name={nextPlayer.name} />
              </>
            ) : null}
          </div>

          <div className="sale-result-cta">
            {canContinue ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  onAction({
                    type: 'CONTINUE_AFTER_AUCTION',
                    playerId: effectiveViewerId ?? '',
                  })
                }
              >
                {continueLabel}
              </button>
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>
                {state.activeTimer?.manualOnly && nextPlayer
                  ? t('arena.waitingToContinueNamed', { joinOrder: nextPlayer.joinOrder, name: nextPlayer.name })
                  : state.activeTimer?.manualOnly
                    ? t('arena.waitingHostContinue')
                    : t('arena.nextTurnShortly')}
              </span>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (state.phase === 'AWAITING_CARD_PLAY') {
    const seatedPlayers = [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
    const startIdx = Math.max(
      0,
      seatedPlayers.findIndex((p) => p.id === state.currentTurnPlayerId)
    );
    const turnOrder = [
      ...seatedPlayers.slice(startIdx),
      ...seatedPlayers.slice(0, startIdx),
    ];

    return (
      <section className={floorClass}>
        {floorBar}

        <div className="turn-rail" aria-label={t('arena.turnRailAria')}>
          {turnOrder.map((p, idx) => {
            const isNow = idx === 0;
            const isNext = idx === 1 && turnOrder.length > 1;
            const isEmpty = p.handCount === 0;
            return (
              <React.Fragment key={p.id}>
                {idx > 0 && (
                  <span className="turn-rail-arrow" aria-hidden="true">
                    →
                  </span>
                )}
                <span
                  className={`turn-rail-node ${isNow ? 'is-now' : ''} ${isEmpty ? 'is-empty' : ''}`}
                >
                  <PlayerCard
                    joinOrder={p.joinOrder}
                    name={p.name}
                    bare
                    suffix={isNow ? t('app.now') : isNext ? t('app.next') : undefined}
                  />
                </span>
              </React.Fragment>
            );
          })}
        </div>
      </section>
    );
  }

  if (!auction) return null;

  if (auction.kind === 'DOUBLE_OFFER') {
    const isMyTurn = Boolean(
      prompt.canViewerAct && activePlayer && auction.offerTurnPlayerId === activePlayer.id
    );
    const artist = artistMap[auction.firstCard.artist];
    const doubleInfo = getLocalizedAuctionInfo('DOUBLE', locale);
    const initiatorPlayer = state.players.find((pl) => pl.id === auction.initiatorId);
    const initiatorLabel = initiatorPlayer
      ? `[${initiatorPlayer.joinOrder}] ${initiatorPlayer.name}`
      : '—';
    const hasMatch = activePlayer
      ? activePlayer.hand.some(
          (c) => c.artist === auction.firstCard.artist && c.auctionType !== 'DOUBLE'
        )
      : false;
    return (
      <section className={floorClass}>
        {floorBar}
        <div className="loud-style-banner" style={{ borderLeftColor: artist.accentColor }}>
          <div className="loud-style-title">
            {doubleInfo.symbol} {doubleInfo.loudTitle}
          </div>
          <span className="badge badge-ink">{t('arena.doubleLot')}</span>
        </div>
        <div className="panel-header">
          <span>{t('arena.doublePairingHeader')}</span>
          <span className={`badge ${isMyTurn ? 'badge-ink' : ''}`}>
            {isMyTurn ? t('arena.yourResponse') : <>{t('arena.asking')} {renderSup(auction.offerTurnPlayerId)}</>}
          </span>
        </div>
        <div className="arena-grid">
          <div className="easel-cards">
            <motion.div
              key={auction.firstCard.id}
              className="anim-card-shimmer"
              style={{ display: 'inline-flex', borderRadius: 18 }}
              initial={{ opacity: 0, y: 32, scale: 0.9, rotate: -3 }}
              animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
              transition={SPRINGS.card}
            >
              <PaintingCard card={auction.firstCard} size="large" badgeText={t('arena.firstCardBadge')} revealFlip />
            </motion.div>
          </div>
          <div className="bid-controls">
            <p style={{ margin: 0 }}>
              <RichPlayerText
                text={t('arena.doubleOfferBody', {
                  initiator: initiatorLabel,
                  artist: artist.name,
                })}
                players={state.players}
              />
            </p>
            <div className="status-pills">
              <span className="badge">
                {t('arena.passedCount', { count: auction.askedPlayerIds.length, total: state.players.length })}
              </span>
              <span className="badge badge-alert">
                {t('arena.onTableCount', { count: state.roundArtistCounts[artist.id], limit: state.config.fifthCardLimit })}
              </span>
            </div>
            {activePlayer && (
              <div className="flex-row">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!prompt.canViewerAct || !isMyTurn}
                  onClick={() =>
                    onAction({ type: 'DECLINE_DOUBLE_SECOND', playerId: activePlayer.id })
                  }
                >
                  {t('arena.passDeclinePairing')}
                </button>
                {isMyTurn &&
                  activePlayer.id === auction.initiatorId &&
                  auction.askedPlayerIds.length === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onAction({ type: 'RESELECT_DOUBLE_CARD', playerId: activePlayer.id })
                      }
                    >
                      {t('arena.reselectCard')}
                    </button>
                  )}
                <span className="muted" style={{ fontSize: 11 }}>
                  {hasMatch
                    ? t('arena.doubleHintMatch')
                    : isMyTurn &&
                        activePlayer.id === auction.initiatorId &&
                        auction.askedPlayerIds.length === 0
                      ? t('arena.doubleHintReselect')
                      : t('arena.doubleHintNoMatch')}
                </span>
              </div>
            )}
            {!prompt.canViewerAct && prompt.lockReason && (
              <div className="lock-box">
                [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
            )}
          </div>
        </div>
        <PendingRosterBox prompt={prompt} players={state.players} />
      </section>
    );
  }

  const auctionType = auction.kind;
  const info = getLocalizedAuctionInfo(auctionType, locale);
  const lotArtist = artistMap[auction.lotCards[0].artist];
  const lotLabel = auction.lotCards.length > 1 ? t('arena.doubleLot') : t('arena.singleLot');
  const myCash = activePlayer?.cash ?? 0;

  return (
    <section className={floorClass}>
      {floorBar}
      <div className="loud-style-banner" style={{ borderLeftColor: lotArtist.accentColor }}>
        <div className="loud-style-title">
          {info.symbol} {info.loudTitle}
        </div>
        <span className="badge badge-ink">
          {auction.lotCards.length > 1 ? `${lotLabel} (${auction.lotCards.length})` : lotLabel}
        </span>
      </div>

      <div className="panel-header">
        <span>
          {t('arena.auctioneerHeader', { auctionName: info.name })} {renderSup(auction.auctioneerId)}
        </span>
        <span className={`badge ${prompt.canViewerAct ? 'badge-ink' : ''}`}>
          {badgeLabel}
        </span>
      </div>

      <div className="arena-grid">
        <motion.div
          className="easel-cards"
          key={auction.lotCards.map((c) => c.id).join(',')}
          animate={auction.kind === 'OPEN' ? easelPulseControls : undefined}
        >
          {auction.lotCards.map((c, idx) => {
            const isDouble = auction.lotCards.length === 2;
            return (
              <motion.div
                key={c.id}
                className={isDouble ? 'anim-card-shimmer' : undefined}
                style={{ display: 'inline-flex', borderRadius: isDouble ? 'var(--card-radius)' : 18 }}
                initial={
                  isDouble
                    ? { opacity: 0, x: idx === 0 ? -20 : 20, y: 20, scale: 0.9, rotate: idx === 0 ? -8 : 8 }
                    : { opacity: 0, y: 32, scale: 0.9, rotate: -3 }
                }
                animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
                transition={SPRINGS.card}
              >
                <PaintingCard
                  card={c}
                  size={auction.lotCards.length > 1 ? 'normal' : 'large'}
                  badgeText={auction.lotCards.length > 1 ? t('arena.lotNum', { num: idx + 1 }) : undefined}
                  revealFlip
                />
              </motion.div>
            );
          })}
        </motion.div>

        <div className="bid-controls">
          <div className="muted" style={{ fontSize: 11 }}>
            {info.hint}
          </div>

          {auction.kind === 'OPEN' &&
            (() => {
              const isAuctionBusy =
                prompt.stage === 'ANNOUNCING' || Boolean(state.activeTimer?.paused);
              const isLeader = Boolean(
                activePlayer && auction.highestBidderId === activePlayer.id
              );
              const isAuctioneer = Boolean(
                activePlayer && auction.auctioneerId === activePlayer.id
              );
              const hasPassed = Boolean(
                activePlayer && auction.passedPlayerIds.includes(activePlayer.id)
              );
              const canBidOpen = Boolean(activePlayer && !isAuctionBusy && !isLeader);
              const gavelStage = auction.gavelStage ?? 0;
              const gavelWaitSec =
                auction.gavelLockedUntil !== undefined
                  ? Math.max(0, Math.ceil((auction.gavelLockedUntil - gavelNowMs) / 1000))
                  : 0;
              const stillInPlayers = state.players.filter(
                (p) =>
                  p.id !== auction.highestBidderId &&
                  !auction.passedPlayerIds.includes(p.id)
              );
              const gavelBaseLabel =
                gavelStage === 0
                  ? t('arena.callGoingOnce')
                  : gavelStage === 1
                    ? t('arena.callGoingTwice')
                    : t('arena.callSold');

              return (
                <>
                  {gavelStage > 0 && (
                    <div
                      className={`gavel-callout ${gavelStage >= 2 ? 'is-twice anim-gavel-twice' : 'anim-gavel-once'}`}
                      role="status"
                      aria-live="assertive"
                    >
                      🔨 {gavelStage >= 2 ? t('arena.goingTwice') : t('arena.goingOnce')}
                      {auction.currentBid > 0
                        ? ` · $${auction.currentBid}`
                        : ` · ${t('arena.noBidsYet')}`}
                    </div>
                  )}

                  <div style={{ position: 'relative' }}>
                    {bidCallouts.length > 0 && (
                      <div className="bid-war-callout-layer" aria-hidden="true">
                        {bidCallouts.map((c) => (
                          <span key={c.id} className="bid-war-callout">
                            {c.text}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="status-pills">
                      <motion.span
                        key={auction.currentBid}
                        className="badge badge-ink"
                        initial={{ scale: 1.22, y: -2 }}
                        animate={{ scale: 1, y: 0 }}
                        transition={SPRINGS.gavel}
                      >
                        {t('arena.highBid', { bid: auction.currentBid })}
                      </motion.span>
                      {openHeatLevel >= 2 && (
                        <span
                          key={`heat-${openHeatLevel}`}
                          className={`badge bid-heat-badge ${openHeatLevel >= 3 ? 'badge-alert is-war' : 'badge-accent'}`}
                          role="status"
                          aria-live="polite"
                        >
                          {openHeatLevel >= 3 ? t('stageFx.biddingWar') : t('stageFx.heatingUp')}
                        </span>
                      )}
                      <span className="badge">
                        {t('arena.leader')}{' '}
                        {auction.highestBidderId ? renderSup(auction.highestBidderId) : t('app.none')}
                      </span>
                      <span className="badge">
                        {t('arena.passedCount', {
                          count: auction.passedPlayerIds.length,
                          total: auction.highestBidderId ? state.players.length - 1 : state.players.length,
                        })}
                      </span>
                    </div>
                  </div>

                  {hasPassed && (
                    <div
                      className="badge badge-alert"
                      style={{ alignSelf: 'flex-start', padding: '4px 8px' }}
                    >
                      {t('arena.youPassedOpen', { bid: auction.currentBid })}
                    </div>
                  )}

                  {activePlayer && (
                    <>
                      <div className="quick-bids">
                        {[1, 2, 5, 10, 20, 30].map((inc) => {
                          const next = auction.currentBid + inc;
                          return (
                            <button
                              key={inc}
                              type="button"
                              className="btn-sm"
                              disabled={!canBidOpen || next > myCash}
                              onClick={() =>
                                onAction({
                                  type: 'OPEN_BID',
                                  playerId: activePlayer.id,
                                  amount: next,
                                })
                              }
                            >
                              +${inc} (${next})
                            </button>
                          );
                        })}
                      </div>

                      <div className="bid-row">
                        <input
                          type="number"
                          step={1}
                          min={auction.currentBid + 1}
                          max={myCash}
                          value={bidInput}
                          onChange={(e) => setBidInput(e.target.value)}
                          disabled={!canBidOpen}
                        />
                        {(() => {
                          const parsedOpenBid = parseWholeDollar(bidInput);
                          const canSubmitOpenBid =
                            canBidOpen &&
                            parsedOpenBid !== null &&
                            parsedOpenBid > auction.currentBid &&
                            parsedOpenBid <= myCash;
                          return (
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={!canSubmitOpenBid}
                              onClick={() => {
                                if (parsedOpenBid === null) return;
                                onAction({
                                  type: 'OPEN_BID',
                                  playerId: activePlayer.id,
                                  amount: parsedOpenBid,
                                });
                              }}
                            >
                              {isAuctioneer ? t('app.bidPayBank') : t('app.bid')}
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          disabled={isAuctionBusy || isLeader || hasPassed}
                          onClick={() =>
                            onAction({ type: 'OPEN_PASS', playerId: activePlayer.id })
                          }
                        >
                          {hasPassed ? t('app.passed') : t('app.pass')}
                        </button>
                      </div>

                      {isAuctioneer && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          {t('arena.selfBidBankNote')}
                        </div>
                      )}

                      {isAuctioneer && !isAuctionBusy && (
                        <div className="flex-row" style={{ marginTop: 2, gap: 8, alignItems: 'center' }}>
                          <button
                            type="button"
                            className={`btn-sm ${gavelStage >= 2 ? 'btn-danger' : ''}`}
                            disabled={gavelWaitSec > 0}
                            title={t('arena.gavelCooldownHint')}
                            onClick={() =>
                              onAction({
                                type: 'OPEN_CALL_GAVEL',
                                playerId: activePlayer.id,
                              })
                            }
                          >
                            {gavelBaseLabel}
                            {gavelWaitSec > 0 ? ` (${gavelWaitSec}s)` : ''}
                          </button>
                          <span className="muted" style={{ fontSize: 10 }}>
                            {t('arena.gavelCooldownHint')}
                          </span>
                        </div>
                      )}
                    </>
                  )}

                  {stillInPlayers.length > 0 && (
                    <div className="status-pills" style={{ alignItems: 'center', gap: 5 }}>
                      <span className="muted" style={{ fontSize: 11 }}>
                        {t('arena.waitingPassList')}
                      </span>
                      {stillInPlayers.map((p) => (
                        <span key={p.id} className="badge badge-accent">
                          <PlayerSup joinOrder={p.joinOrder} name={p.name} />
                        </span>
                      ))}
                    </div>
                  )}

                  {auction.passedPlayerIds.length > 0 && (
                    <div className="muted" style={{ fontSize: 11 }}>
                      {t('arena.passedList')}{' '}
                      {auction.passedPlayerIds.map((pid, idx) => (
                        <React.Fragment key={pid}>
                          {idx > 0 && ', '}
                          {renderSup(pid)}
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {!canBidOpen && prompt.lockReason && (
                    <div className="lock-box">
                      [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
                    </div>
                  )}
                </>
              );
            })()}

          {auction.kind === 'ONCE_AROUND' && (
            <>
              <div className="status-pills">
                <span className="badge badge-ink">{t('arena.highBid', { bid: auction.currentBid })}</span>
                <span className="badge">
                  {t('arena.leader')} {auction.highestBidderId ? renderSup(auction.highestBidderId) : t('app.none')}
                </span>
                <span className="badge badge-accent">
                  {t('arena.turnLabel')} {renderSup(auction.turnQueue[auction.queueIndex])}
                </span>
              </div>
              <div className="status-pills">
                {auction.turnQueue.map((pid, idx) => {
                  const act = auction.actions[pid];
                  const isCurr = idx === auction.queueIndex;
                  return (
                    <span key={pid} className={`badge ${isCurr ? 'badge-ink anim-spotlight-pulse' : ''}`}>
                      {idx + 1}. {renderSup(pid)}
                      {act ? (act.type === 'BID' ? ` ($${act.amount})` : ` ${t('arena.passTag')}`) : ''}
                    </span>
                  );
                })}
              </div>
              {activePlayer && (
                <>
                  <div className="quick-bids">
                    {[1, 5, 10, 20, 30].map((inc) => {
                      const next = auction.currentBid + inc;
                      return (
                        <button
                          key={inc}
                          type="button"
                          className="btn-sm"
                          disabled={
                            !prompt.canViewerAct ||
                            auction.turnQueue[auction.queueIndex] !== activePlayer.id ||
                            next > myCash
                          }
                          onClick={() =>
                            onAction({ type: 'ONCE_BID', playerId: activePlayer.id, amount: next })
                          }
                        >
                          {t('arena.bidAmountBtn', { amount: next })}
                        </button>
                      );
                    })}
                  </div>
                  <div className="bid-row">
                    <input
                      type="number"
                      step={1}
                      min={auction.currentBid + 1}
                      max={myCash}
                      value={bidInput}
                      disabled={
                        !prompt.canViewerAct ||
                        auction.turnQueue[auction.queueIndex] !== activePlayer.id
                      }
                      onChange={(e) => setBidInput(e.target.value)}
                    />
                    {(() => {
                      const parsedOnceBid = parseWholeDollar(bidInput);
                      const canSubmitOnceBid =
                        prompt.canViewerAct &&
                        auction.turnQueue[auction.queueIndex] === activePlayer.id &&
                        parsedOnceBid !== null &&
                        parsedOnceBid > auction.currentBid &&
                        parsedOnceBid <= myCash;
                      return (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={!canSubmitOnceBid}
                          onClick={() => {
                            if (parsedOnceBid === null) return;
                            onAction({
                              type: 'ONCE_BID',
                              playerId: activePlayer.id,
                              amount: parsedOnceBid,
                            });
                          }}
                        >
                          {auction.auctioneerId === activePlayer.id ? t('app.bidPayBank') : t('app.bid')}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      disabled={
                        !prompt.canViewerAct ||
                        auction.turnQueue[auction.queueIndex] !== activePlayer.id
                      }
                      onClick={() => onAction({ type: 'ONCE_PASS', playerId: activePlayer.id })}
                    >
                      {t('app.pass')}
                    </button>
                  </div>
                  {auction.auctioneerId === activePlayer.id && (
                    <div className="muted" style={{ fontSize: 11 }}>
                      {t('arena.selfBidOnceNote')}
                    </div>
                  )}
                </>
              )}
              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">
                [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
              )}
            </>
          )}

          {auction.kind === 'HIDDEN' && auction.rebid && (() => {
            const rebid = auction.rebid;
            const isTied = Boolean(activePlayer && rebid.tiedPlayerIds.includes(activePlayer.id));
            const isLeader = Boolean(activePlayer && rebid.highestBidderId === activePlayer.id);
            const hasPassed = Boolean(activePlayer && rebid.passedPlayerIds.includes(activePlayer.id));
            return (
              <>
                <div className="status-pills">
                  <span className="badge badge-alert">{t('arena.tieRebidMin', { min: rebid.minBid })}</span>
                  <span className="badge badge-ink">
                    {rebid.highestBidderId
                      ? t('arena.highLabel', { bid: rebid.currentBid })
                      : t('arena.tiedAtLabel', { bid: rebid.baseBid })}
                  </span>
                  <span className="badge">
                    {t('arena.leader')} {rebid.highestBidderId ? renderSup(rebid.highestBidderId) : t('app.none')}
                  </span>
                </div>
                {auction.revealedBids && (
                  <div className="status-pills">
                    {sortPlayersByRevealedBid(
                      state.players,
                      auction.revealedBids,
                      auction.auctioneerId
                    ).map((p) => {
                      const inTie = rebid.tiedPlayerIds.includes(p.id);
                      return (
                        <span key={p.id} className={`badge ${inTie ? 'badge-ink' : ''}`}>
                          <PlayerSup joinOrder={p.joinOrder} name={p.name} />: ${auction.revealedBids?.[p.id] ?? 0}
                          {rebid.passedPlayerIds.includes(p.id) ? ` ${t('arena.passTag')}` : ''}
                        </span>
                      );
                    })}
                  </div>
                )}
                {activePlayer && isTied && (
                  <>
                    <div className="quick-bids">
                      {[1, 5, 10].map((inc) => {
                        const next = rebid.currentBid + inc;
                        return (
                          <button
                            key={inc}
                            type="button"
                            className="btn-sm"
                            disabled={!prompt.canViewerAct || isLeader || next > myCash}
                            onClick={() =>
                              onAction({ type: 'HIDDEN_REBID', playerId: activePlayer.id, amount: next })
                            }
                          >
                            +${inc} (${next})
                          </button>
                        );
                      })}
                    </div>
                    <div className="bid-row">
                      <input
                        type="number"
                        step={1}
                        min={rebid.currentBid + 1}
                        max={myCash}
                        value={bidInput}
                        disabled={!prompt.canViewerAct || isLeader}
                        onChange={(e) => setBidInput(e.target.value)}
                      />
                      {(() => {
                        const parsedRebid = parseWholeDollar(bidInput);
                        const canSubmitRebid =
                          prompt.canViewerAct &&
                          !isLeader &&
                          parsedRebid !== null &&
                          parsedRebid > rebid.currentBid &&
                          parsedRebid <= myCash;
                        return (
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={!canSubmitRebid}
                            onClick={() => {
                              if (parsedRebid === null) return;
                              onAction({
                                type: 'HIDDEN_REBID',
                                playerId: activePlayer.id,
                                amount: parsedRebid,
                              });
                            }}
                          >
                            {t('app.rebid')}
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        disabled={!prompt.canViewerAct || isLeader || hasPassed}
                        onClick={() =>
                          onAction({ type: 'HIDDEN_REBID_PASS', playerId: activePlayer.id })
                        }
                      >
                        {hasPassed ? t('app.passed') : t('app.pass')}
                      </button>
                    </div>
                  </>
                )}
                {!prompt.canViewerAct && prompt.lockReason && (
                  <div className="lock-box">
                [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
                )}
              </>
            );
          })()}

          {auction.kind === 'HIDDEN' && !auction.rebid && (
            <>
              <div className="status-pills">
                {sortPlayersAlphabetically(state.players).map((p) => {
                  const locked = auction.submittedPlayerIds.includes(p.id);
                  return (
                    <span key={p.id} className={`badge ${locked ? 'badge-ink' : ''}`}>
                      <PlayerSup joinOrder={p.joinOrder} name={p.name} />: {locked ? t('arena.blindLockedState') : '...'}
                    </span>
                  );
                })}
              </div>
              {activePlayer && auction.submittedPlayerIds.includes(activePlayer.id) ? (
                <motion.div
                  key={`blind-locked-${auction.auctioneerId}`}
                  className="flex-row"
                  style={{ gap: 8, alignItems: 'center' }}
                  initial={{ opacity: 0, y: -16, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={SPRINGS.gavel}
                >
                  <span>
                    {t('arena.blindLockedMsg')}
                    {auction.mySubmittedBid !== null && peekBlindBid ? (
                      <>
                        {' '}
                        <strong>{t('arena.blindLockedAt', { amount: auction.mySubmittedBid })}</strong>
                      </>
                    ) : null}
                    {t('arena.blindWaitingOthers')}
                  </span>
                  {auction.mySubmittedBid !== null && (
                    <button
                      type="button"
                      className="btn-sm"
                      style={{ minHeight: 28, padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setPeekBlindBid((v) => !v)}
                    >
                      {peekBlindBid ? t('arena.hide') : t('arena.peek')}
                    </button>
                  )}
                </motion.div>
              ) : activePlayer ? (
                (() => {
                  const parsed = parseWholeDollar(hiddenInput);
                  const canLock =
                    prompt.canViewerAct &&
                    parsed !== null &&
                    parsed >= 0 &&
                    parsed <= myCash;
                  const nudgeHidden = (delta: number) => {
                    const base = parsed ?? 0;
                    const next = Math.max(0, Math.min(myCash, base + delta));
                    setHiddenInput(String(next));
                  };
                  return (
                    <>
                      <div className="quick-bids">
                        {[5, 10, 20, 30, 50].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className="btn-sm"
                            disabled={!prompt.canViewerAct || amt > myCash}
                            onClick={() => setHiddenInput(String(amt))}
                          >
                            ${amt}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={!prompt.canViewerAct}
                          onClick={() => nudgeHidden(-5)}
                        >
                          -$5
                        </button>
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={!prompt.canViewerAct}
                          onClick={() => nudgeHidden(5)}
                        >
                          +$5
                        </button>
                      </div>
                      <div className="bid-row">
                        <input
                          type="number"
                          step={1}
                          placeholder={t('arena.amountPlaceholder')}
                          min={0}
                          max={myCash}
                          value={hiddenInput}
                          disabled={!prompt.canViewerAct}
                          onChange={(e) => setHiddenInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={!canLock}
                          onClick={() => {
                            if (parsed === null) return;
                            onAction({
                              type: 'HIDDEN_SUBMIT_BID',
                              playerId: activePlayer.id,
                              amount: parsed,
                            });
                          }}
                        >
                          {t('arena.lockBlindBid')}
                        </button>
                        <button
                          type="button"
                          disabled={!prompt.canViewerAct}
                          onClick={() =>
                            onAction({
                              type: 'HIDDEN_SUBMIT_BID',
                              playerId: activePlayer.id,
                              amount: 0,
                            })
                          }
                        >
                          {t('arena.passZero')}
                        </button>
                      </div>
                    </>
                  );
                })()
              ) : null}
              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">
                [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
              )}
            </>
          )}

          {auction.kind === 'FIXED_PRICE' && (
            <>
              {auction.substep === 'SET_PRICE' ? (
                <>
                  {activePlayer && auction.auctioneerId === activePlayer.id ? (
                    (() => {
                      const minFixed = myCash > 0 ? 1 : 0;
                      const lotScale = auction.lotCards.length > 1 ? 2 : 1;
                      const parsed = parseWholeDollar(fixedInput);
                      const canSet =
                        prompt.canViewerAct &&
                        parsed !== null &&
                        parsed >= minFixed &&
                        parsed <= myCash;
                      const nudgeFixed = (delta: number) => {
                        const base = parsed ?? minFixed;
                        const next = Math.max(minFixed, Math.min(myCash, base + delta));
                        setFixedInput(String(next));
                      };
                      return (
                        <>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {cashHidden
                              ? t('arena.fixedSetHintHidden')
                              : t('arena.fixedSetHintVisible', { min: minFixed, max: myCash })}
                          </div>
                          <div className="quick-bids">
                            {myCash === 0 && (
                              <button
                                type="button"
                                className="btn-sm"
                                disabled={!prompt.canViewerAct}
                                onClick={() => setFixedInput('0')}
                              >
                                $0
                              </button>
                            )}
                            {[10, 20, 30, 40, 50].map((v) => {
                              const amt = v * lotScale;
                              return (
                                <button
                                  key={amt}
                                  type="button"
                                  className="btn-sm"
                                  disabled={!prompt.canViewerAct || amt > myCash}
                                  onClick={() => setFixedInput(String(amt))}
                                >
                                  ${amt}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              className="btn-sm"
                              disabled={!prompt.canViewerAct}
                              onClick={() => nudgeFixed(-5)}
                            >
                              -$5
                            </button>
                            <button
                              type="button"
                              className="btn-sm"
                              disabled={!prompt.canViewerAct}
                              onClick={() => nudgeFixed(5)}
                            >
                              +$5
                            </button>
                          </div>
                          <div className="bid-row">
                            <input
                              type="number"
                              step={1}
                              placeholder={t('arena.pricePlaceholder')}
                              min={minFixed}
                              max={myCash}
                              value={fixedInput}
                              disabled={!prompt.canViewerAct}
                              onChange={(e) => setFixedInput(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={!canSet}
                              onClick={() => {
                                if (parsed === null) return;
                                onAction({
                                  type: 'FIXED_SET_PRICE',
                                  playerId: activePlayer.id,
                                  price: parsed,
                                });
                              }}
                            >
                              {t('arena.setPrice')}
                            </button>
                          </div>
                        </>
                      );
                    })()
                  ) : (
                    <p style={{ margin: 0 }}>
                      <RichPlayerText
                        text={t('arena.waitingAuctioneerPrice', {
                          auctioneer: (() => {
                            const p = state.players.find((pl) => pl.id === auction.auctioneerId);
                            return p ? `[${p.joinOrder}] ${p.name}` : '—';
                          })(),
                        })}
                        players={state.players}
                      />
                    </p>
                  )}
                  {!prompt.canViewerAct && prompt.lockReason && (
                    <div className="lock-box">
                [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
                  )}
                </>
              ) : (
                <>
                  <div className="status-pills">
                    <span key={auction.price ?? 0} className="badge badge-ink anim-price-stamp">
                      {t('arena.fixedPriceBadge', { price: auction.price ?? 0 })}
                    </span>
                    <span className="badge badge-accent">
                      {t('arena.offeredTo')} {renderSup(auction.turnQueue[auction.queueIndex])}
                    </span>
                  </div>
                  <div className="status-pills">
                    {auction.turnQueue.map((pid, idx) => (
                      <span
                        key={pid}
                        className={`badge ${idx === auction.queueIndex ? 'badge-ink' : ''}`}
                      >
                        {renderSup(pid)}
                        {auction.passedPlayerIds.includes(pid) ? ` ${t('arena.passTag')}` : ''}
                      </span>
                    ))}
                  </div>
                  {activePlayer && (
                    <div className="flex-row">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={
                          !prompt.canViewerAct ||
                          auction.turnQueue[auction.queueIndex] !== activePlayer.id ||
                          auction.price === null ||
                          myCash < auction.price
                        }
                        onClick={() =>
                          onAction({ type: 'FIXED_BUY', playerId: activePlayer.id })
                        }
                      >
                        {t('arena.buyFor', { price: auction.price ?? 0 })}
                      </button>
                      <button
                        type="button"
                        disabled={
                          !prompt.canViewerAct ||
                          auction.turnQueue[auction.queueIndex] !== activePlayer.id
                        }
                        onClick={() =>
                          onAction({ type: 'FIXED_PASS', playerId: activePlayer.id })
                        }
                      >
                        {t('app.pass')}
                      </button>
                    </div>
                  )}
                  {!prompt.canViewerAct && prompt.lockReason && (
                    <div className="lock-box">
                [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      <PendingRosterBox prompt={prompt} players={state.players} />
    </section>
  );
};
