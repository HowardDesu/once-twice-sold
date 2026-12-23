import React from 'react';
import { ARTIST_MAP, AUCTION_LABELS } from '../shared/constants';
import { SanitizedGameState } from '../shared/types';
import { PlayerCard, PlayerSup } from './PlayerChip';

interface LastSaleCardProps {
  state: SanitizedGameState;
  viewerPlayerId: string | null;
}

export const LastSaleCard: React.FC<LastSaleCardProps> = ({ state, viewerPlayerId }) => {
  const result = state.lastAuctionResult;
  if (!result || result.lotCards.length === 0) {
    return null;
  }

  const artist = ARTIST_MAP[result.lotCards[0].artist];
  const auctionInfo = AUCTION_LABELS[result.auctionType];
  const winner = state.players.find((p) => p.id === result.winnerId);
  const seller = state.players.find((p) => p.id === result.auctioneerId);

  const isViewerWinner = Boolean(viewerPlayerId && result.winnerId === viewerPlayerId && result.price > 0);
  const isNoSale = result.price === 0;
  const lotLabel =
    result.lotCards.length > 1 ? `${result.lotCards.length}× ${artist.name}` : artist.name;
  const titles = result.lotCards.map((c) => c.title).join(' + ');

  const statusText = isNoSale ? 'NO SALE' : isViewerWinner ? 'YOU WON!' : 'LAST SALE';
  const badgeClass = isNoSale
    ? 'badge'
    : isViewerWinner
      ? 'badge badge-ink'
      : 'badge badge-accent';

  return (
    <section
      className={`panel last-sale-card ${isViewerWinner ? 'is-you-won' : ''} ${isNoSale ? 'is-no-sale' : ''}`}
      style={{ borderLeftColor: artist.accentColor }}
      aria-label="Last auction result"
    >
      <div className="last-sale-top">
        <div className="flex-row" style={{ gap: 6 }}>
          <span className={badgeClass}>{statusText}</span>
          <span className="badge">
            {auctionInfo.symbol} {auctionInfo.short}
          </span>
          <span className="muted last-sale-meta">S{result.round}</span>
        </div>
        <span className="last-sale-price">
          {isNoSale ? 'FREE ($0)' : `$${result.price}`}
        </span>
      </div>

      <div className="last-sale-body">
        <span className="last-sale-winner">
          {winner ? <PlayerSup joinOrder={winner.joinOrder} name={winner.name} /> : '—'}
        </span>
        <span className="last-sale-verb">
          {isNoSale ? 'took' : result.paidToBank ? 'bought own' : 'won'}
        </span>
        <span className="last-sale-lot">
          <span className="color-pip" style={{ background: artist.accentColor }} />
          <strong>{lotLabel}</strong>
        </span>
        {!isNoSale && (
          <span className="last-sale-dest">
            →{' '}
            {result.paidToBank
              ? 'Bank'
              : seller
                ? <PlayerSup joinOrder={seller.joinOrder} name={seller.name} />
                : '—'}
          </span>
        )}
      </div>

      {(titles || result.note) && (
        <div className="last-sale-sub">
          <span>{titles}</span>
          {result.note && <span> · {result.note}</span>}
        </div>
      )}

      {result.hiddenBidsRevealed && (
        <div className="last-sale-bids" aria-label="Revealed blind bids">
          <span className="last-sale-bids-label">BIDS:</span>
          {state.players.map((p) => {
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
    </section>
  );
};
