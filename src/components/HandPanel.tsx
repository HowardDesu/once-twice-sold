import React, { useMemo, useState } from 'react';
import { ARTISTS, ARTIST_MAP } from '../shared/constants';
import { ActionPrompt } from '../shared/prompts';
import { ArtistId, GameAction, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { PaintingCard } from './PaintingCard';

interface HandPanelProps {
  state: SanitizedGameState;
  activePlayer: SanitizedPlayerState | undefined;
  prompt: ActionPrompt;
  hiddenOnMobile?: boolean;
  onAction: (action: GameAction) => void;
}

export const HandPanel: React.FC<HandPanelProps> = ({
  state,
  activePlayer,
  prompt,
  hiddenOnMobile,
  onAction,
}) => {
  const [filter, setFilter] = useState<'ALL' | ArtistId>('ALL');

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
      const orderDiff = ARTIST_MAP[a.artist].boardOrder - ARTIST_MAP[b.artist].boardOrder;
      if (orderDiff !== 0) return orderDiff;
      return a.auctionType.localeCompare(b.auctionType);
    });
    if (filter === 'ALL') return base;
    return base.filter((c) => c.artist === filter);
  }, [activePlayer, filter]);

  if (!activePlayer) {
    return (
      <section className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}>
        <div className="panel-header">
          <span>Your Hand</span>
        </div>
        <p className="muted">Join a seat to view cards.</p>
      </section>
    );
  }

  return (
    <section className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`} aria-label="Player hand">
      <div className="panel-header">
        <span>
          Hand // {activePlayer.name} ({activePlayer.hand.length})
        </span>
        {isMyCardPlayTurn && <span className="badge badge-ink">TAP CARD TO SELL</span>}
        {isLockedCardPlay && <span className="badge">[LOCKED]</span>}
        {isMyDoubleOffer && <span className="badge badge-accent">PAIR OR PASS</span>}
        {isWaitingDouble && <span className="badge">[WAITING]</span>}
      </div>

      {isLockedCardPlay && prompt.lockReason && (
        <div className="prompt-lock-line" style={{ marginBottom: 8 }}>
          [LOCKED] {prompt.lockReason}
        </div>
      )}

      <div className="filter-pills">
        <button
          type="button"
          className={`btn-sm ${filter === 'ALL' ? 'btn-primary' : ''}`}
          onClick={() => setFilter('ALL')}
        >
          All ({activePlayer.hand.length})
        </button>
        {ARTISTS.map((a) => {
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

      {sortedHand.length === 0 ? (
        <div className="muted" style={{ padding: '14px 4px' }}>
          No cards in hand.
        </div>
      ) : (
        <div className="hand-grid">
          {sortedHand.map((card) => {
            const eligibleForDouble = Boolean(
              isMyDoubleOffer &&
                doubleAuction &&
                card.artist === doubleAuction.firstCard.artist &&
                card.auctionType !== 'DOUBLE'
            );
            const interactive = isMyCardPlayTurn || eligibleForDouble;
            const dimmed =
              isLockedCardPlay || isWaitingDouble || (isMyDoubleOffer && !eligibleForDouble);
            const handlePlay = () => {
              if (isMyCardPlayTurn) {
                onAction({ type: 'PLAY_CARD', playerId: activePlayer.id, cardId: card.id });
              } else if (eligibleForDouble) {
                onAction({
                  type: 'OFFER_DOUBLE_SECOND',
                  playerId: activePlayer.id,
                  cardId: card.id,
                });
              }
            };
            return (
              <PaintingCard
                key={card.id}
                card={card}
                onClick={interactive ? handlePlay : undefined}
                dimmed={dimmed}
                highlighted={eligibleForDouble}
              />
            );
          })}
        </div>
      )}
    </section>
  );
};
