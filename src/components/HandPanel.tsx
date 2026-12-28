import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { getCumulativeArtistValue } from '../shared/engine';
import { EASE_OUT_EXPO, SPRINGS } from '../shared/motion';
import { ActionPrompt } from '../shared/prompts';
import { ArtistId, GameAction, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { PaintingCard } from './PaintingCard';
import { RichPlayerText } from './PlayerChip';

interface HandPanelProps {
  state: SanitizedGameState;
  activePlayer: SanitizedPlayerState | undefined;
  prompt: ActionPrompt;
  cashHidden?: boolean;
  hiddenOnMobile?: boolean;
  onAction: (action: GameAction) => void;
}

export const HandPanel: React.FC<HandPanelProps> = ({
  state,
  activePlayer,
  prompt,
  cashHidden = false,
  hiddenOnMobile,
  onAction,
}) => {
  const { locale, t } = useI18n();
  const { artists, artistMap } = useArtists();
  const [filter, setFilter] = useState<'ALL' | ArtistId>('ALL');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [dealing, setDealing] = useState(false);
  const [dealCycle, setDealCycle] = useState(0);
  const prevRoundRef = useRef<number>(state.round);
  const prevHandLenRef = useRef<number>(activePlayer?.hand.length ?? 0);
  const prevPlayerIdRef = useRef<string | null>(activePlayer?.id ?? null);
  const dealTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const playerId = activePlayer?.id ?? null;
    const handLen = activePlayer?.hand.length ?? 0;

    if (prevPlayerIdRef.current !== playerId) {
      prevPlayerIdRef.current = playerId;
      prevRoundRef.current = state.round;
      prevHandLenRef.current = handLen;
      return;
    }

    const roundChanged = state.round !== prevRoundRef.current;
    const handJumped = handLen - prevHandLenRef.current >= 3;
    prevRoundRef.current = state.round;
    prevHandLenRef.current = handLen;

    if (state.phase === 'LOBBY') {
      return;
    }

    if ((roundChanged && handLen > 0) || handJumped) {
      setDealing(true);
      setDealCycle((c) => c + 1);
      if (dealTimerRef.current !== null) {
        window.clearTimeout(dealTimerRef.current);
      }
      dealTimerRef.current = window.setTimeout(() => {
        setDealing(false);
        dealTimerRef.current = null;
      }, 700);
    }
  }, [state.round, state.phase, activePlayer?.id, activePlayer?.hand.length]);

  useEffect(() => {
    return () => {
      if (dealTimerRef.current !== null) {
        window.clearTimeout(dealTimerRef.current);
        dealTimerRef.current = null;
      }
    };
  }, []);

  const isMyCardPlayTurn = Boolean(
    prompt.canViewerAct &&
      activePlayer &&
      state.phase === 'AWAITING_CARD_PLAY' &&
      state.currentTurnPlayerId === activePlayer.id
  );
  const isLockedCardPlay = state.phase === 'AWAITING_CARD_PLAY' && !prompt.canViewerAct;

  const doubleAuction =
    state.phase === 'AUCTION_DOUBLE_OFFER' && state.auction?.kind === 'DOUBLE_OFFER'
      ? state.auction
      : null;
  const isMyDoubleOffer = Boolean(
    prompt.canViewerAct &&
      activePlayer &&
      doubleAuction &&
      doubleAuction.offerTurnPlayerId === activePlayer.id
  );
  const isWaitingDouble = state.phase === 'AUCTION_DOUBLE_OFFER' && !prompt.canViewerAct;

  const sortedHand = useMemo(() => {
    if (!activePlayer) return [];
    const base = [...activePlayer.hand].sort((a, b) => {
      const orderDiff = artistMap[a.artist].boardOrder - artistMap[b.artist].boardOrder;
      if (orderDiff !== 0) return orderDiff;
      return a.auctionType.localeCompare(b.auctionType);
    });
    if (filter === 'ALL') return base;
    return base.filter((c) => c.artist === filter);
  }, [activePlayer, filter, artistMap]);

  useEffect(() => {
    if (!selectedCardId) return;
    if (!isMyCardPlayTurn && !isMyDoubleOffer) {
      setSelectedCardId(null);
      return;
    }
    const stillVisible = sortedHand.some((c) => c.id === selectedCardId);
    if (!stillVisible) {
      setSelectedCardId(null);
    }
  }, [selectedCardId, isMyCardPlayTurn, isMyDoubleOffer, state.phase, activePlayer?.id, sortedHand]);

  if (!activePlayer) {
    return (
      <section className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}>
        <div className="panel-header">
          <span>{t('hand.yourHand')}</span>
        </div>
        <p className="muted">{t('hand.joinToView')}</p>
      </section>
    );
  }

  const isHandHidden = activePlayer.hand.length === 0 && activePlayer.handCount > 0;
  const selectedCard = selectedCardId
    ? sortedHand.find((c) => c.id === selectedCardId) ?? null
    : null;
  const selectedArtist = selectedCard ? artistMap[selectedCard.artist] : null;
  const selectedAuction = selectedCard ? getLocalizedAuctionInfo(selectedCard.auctionType, locale) : null;
  const selectedArtistCount = selectedCard ? state.roundArtistCounts[selectedCard.artist] : 0;
  const selectedArtistValue = selectedCard
    ? getCumulativeArtistValue(state.marketValues, selectedCard.artist, state.round)
    : 0;
  const limit = state.config.fifthCardLimit;
  const isSeasonEnding = Boolean(selectedCard && selectedArtistCount >= limit - 1);
  const isLowCashFixedPrice = Boolean(
    selectedCard &&
      selectedCard.auctionType === 'FIXED_PRICE' &&
      !isSeasonEnding &&
      activePlayer.cash !== null &&
      activePlayer.cash < 15
  );

  const handleConfirmPlay = () => {
    if (!selectedCard) return;
    if (isMyCardPlayTurn) {
      onAction({ type: 'PLAY_CARD', playerId: activePlayer.id, cardId: selectedCard.id });
    } else if (isMyDoubleOffer) {
      onAction({
        type: 'OFFER_DOUBLE_SECOND',
        playerId: activePlayer.id,
        cardId: selectedCard.id,
      });
    }
    setSelectedCardId(null);
  };

  return (
    <section className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`} aria-label={t('hand.aria')}>
      <div className="panel-header">
        <span>
          {t('hand.title', { name: activePlayer.name, count: activePlayer.handCount })}
        </span>
        {isMyCardPlayTurn && <span className="badge badge-ink">{t('hand.selectCard')}</span>}
        {isLockedCardPlay && <span className="badge">[{t('app.locked')}]</span>}
        {isMyDoubleOffer && <span className="badge badge-accent">{t('hand.pairOrPass')}</span>}
        {isWaitingDouble && <span className="badge">{t('hand.waiting')}</span>}
      </div>

      {isLockedCardPlay && prompt.lockReason && (
        <div className="lock-box" style={{ marginBottom: 8 }}>
          [{t('app.locked')}] <RichPlayerText text={prompt.lockReason} players={state.players} />
        </div>
      )}

      {!isHandHidden && (
        <div className="filter-pills">
          <button
            type="button"
            className={`btn-sm ${filter === 'ALL' ? 'btn-primary' : ''}`}
            onClick={() => setFilter('ALL')}
          >
            {t('hand.allCount', { count: activePlayer.hand.length })}
          </button>
          {artists.map((a) => {
            const count = activePlayer.hand.filter((c) => c.artist === a.id).length;
            if (count === 0) return null;
            return (
              <button
                key={a.id}
                type="button"
                className={`btn-sm ${filter === a.id ? 'btn-primary' : ''}`}
                onClick={() => setFilter(a.id)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <span className="color-pip" style={{ background: a.accentColor }} />
                {a.shortName} ({count})
              </button>
            );
          })}
        </div>
      )}

      <AnimatePresence initial={false}>
        {selectedCard && selectedArtist && selectedAuction && (
          <motion.div
            key={selectedCard.id}
            className={`hand-confirm-bar ${isSeasonEnding ? 'is-danger' : ''}`}
            role="region"
            aria-label={t('hand.confirmAria')}
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98, transition: { duration: 0.14, ease: EASE_OUT_EXPO } }}
            transition={SPRINGS.snappy}
          >
            <div className="flex-row" style={{ justifyContent: 'space-between', gap: 6 }}>
              <div className="flex-row" style={{ gap: 6 }}>
                <span className="color-pip" style={{ background: selectedArtist.accentColor }} />
                <strong>{selectedArtist.name}</strong>
                <span className="muted" style={{ fontSize: 12 }}>
                  {selectedCard.title}
                </span>
                <span className="badge badge-ink">
                  {selectedAuction.symbol} {selectedAuction.name}
                </span>
              </div>
              {isSeasonEnding && (
                <span className="badge badge-alert">{t('hand.endsSeasonWarn')}</span>
              )}
            </div>
            <div style={{ fontSize: 12 }}>{selectedAuction.hint}</div>
            {isLowCashFixedPrice && (
              <div className="hand-confirm-warn" role="alert">
                {cashHidden
                  ? t('hand.lowCashHidden')
                  : activePlayer.cash === 0
                    ? t('hand.lowCashZero')
                    : t('hand.lowCashAmt', { cash: activePlayer.cash ?? 0 })}
              </div>
            )}
            <div className="muted" style={{ fontSize: 11 }}>
              {t('hand.metaLine', {
                count: selectedArtistCount,
                limit,
                value: selectedArtistValue,
              })}
              {isSeasonEnding && isMyDoubleOffer ? t('hand.neitherDoubleSold') : ''}
            </div>
            <div className="flex-row" style={{ gap: 8 }}>
              <button
                type="button"
                className={isSeasonEnding ? 'btn-sm btn-danger' : 'btn-sm btn-primary'}
                onClick={handleConfirmPlay}
              >
                {isMyDoubleOffer
                  ? t('hand.pairTakeOver')
                  : isSeasonEnding
                    ? t('hand.endSeasonBtn')
                    : t('hand.playCard')}
              </button>
              <button
                type="button"
                className="btn-sm"
                onClick={() => setSelectedCardId(null)}
              >
                {t('app.cancel')}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {isHandHidden ? (
        <div className="muted" style={{ padding: '14px 4px' }}>
          {t('hand.hiddenCards', { count: activePlayer.handCount })}
        </div>
      ) : sortedHand.length === 0 ? (
        <div className="muted" style={{ padding: '14px 4px' }}>
          {t('hand.empty')}
        </div>
      ) : (
        <div className="hand-grid" key={`hand-grid-${dealCycle}`}>
          <AnimatePresence mode="popLayout" initial={dealCycle > 0}>
            {sortedHand.map((card, idx) => {
              const eligibleForDouble = Boolean(
                isMyDoubleOffer &&
                  doubleAuction &&
                  card.artist === doubleAuction.firstCard.artist &&
                  card.auctionType !== 'DOUBLE'
              );
              const interactive = isMyCardPlayTurn || eligibleForDouble;
              const dimmed =
                isLockedCardPlay || isWaitingDouble || (isMyDoubleOffer && !eligibleForDouble);
              const handleSelect = () => {
                setSelectedCardId((prev) => (prev === card.id ? null : card.id));
              };
              return (
                <motion.div
                  key={card.id}
                  layout
                  className={eligibleForDouble ? 'anim-card-shimmer' : undefined}
                  style={{ display: 'inline-flex', borderRadius: 'var(--card-radius)' }}
                  initial={
                    dealing
                      ? { x: -20, y: -24, scale: 0.85, rotate: -6, opacity: 0 }
                      : { opacity: 0, y: 16, scale: 0.9 }
                  }
                  animate={{ x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.86, transition: { duration: 0.16, ease: EASE_OUT_EXPO } }}
                  transition={
                    dealing
                      ? { ...SPRINGS.card, delay: Math.min(idx, 10) * 0.042 }
                      : SPRINGS.card
                  }
                >
                  <PaintingCard
                    card={card}
                    onClick={interactive ? handleSelect : undefined}
                    dimmed={dimmed}
                    highlighted={eligibleForDouble || card.id === selectedCardId}
                  />
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
};
