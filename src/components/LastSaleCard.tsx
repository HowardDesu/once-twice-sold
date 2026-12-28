import React from 'react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo, localizeSaleNote } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { sortPlayersByRevealedBid } from '../shared/engine';
import { SanitizedGameState } from '../shared/types';
import { PlayerCard, PlayerSup } from './PlayerChip';

interface LastSaleCardProps {
  state: SanitizedGameState;
  viewerPlayerId: string | null;
}

export const LastSaleCard: React.FC<LastSaleCardProps> = ({ state, viewerPlayerId }) => {
  const { locale, t } = useI18n();
  const { artistMap } = useArtists();
  const result = state.lastAuctionResult;
  if (!result || result.lotCards.length === 0) {
    return null;
  }

  const artist = artistMap[result.lotCards[0].artist];
  const auctionInfo = getLocalizedAuctionInfo(result.auctionType, locale);
  const winner = state.players.find((p) => p.id === result.winnerId);
  const seller = state.players.find((p) => p.id === result.auctioneerId);

  const isNoSale = result.price === 0 && result.winnerId === result.auctioneerId;
  const isViewerWinner = Boolean(viewerPlayerId && result.winnerId === viewerPlayerId && !isNoSale);
  const lotLabel =
    result.lotCards.length > 1 ? `${result.lotCards.length}× ${artist.name}` : artist.name;
  const titles = result.lotCards.map((c) => c.title).join(' + ');

  const statusText = isNoSale ? t('badge.noSale') : isViewerWinner ? t('arena.youWonBadge') : t('lastSale.label');
  const badgeClass = isNoSale
    ? 'badge'
    : isViewerWinner
      ? 'badge badge-ink'
      : 'badge badge-accent';

  return (
    <section
      className={`panel last-sale-card ${isViewerWinner ? 'is-you-won' : ''} ${isNoSale ? 'is-no-sale' : ''}`}
      style={{ borderLeftColor: artist.accentColor }}
      aria-label={t('lastSale.aria')}
    >
      <div className="last-sale-top">
        <div className="flex-row" style={{ gap: 6 }}>
          <span className={badgeClass}>{statusText}</span>
          <span className="badge">
            {auctionInfo.symbol} {auctionInfo.short}
          </span>
          <span className="muted last-sale-meta">
            {t('app.seasonShort', { round: result.round })}
          </span>
        </div>
        <span className="last-sale-price">
          {isNoSale ? t('lastSale.freeZero') : `$${result.price}`}
        </span>
      </div>

      <div className="last-sale-body">
        <span className="last-sale-winner">
          {winner ? <PlayerSup joinOrder={winner.joinOrder} name={winner.name} /> : '—'}
        </span>
        <span className="last-sale-verb">
          {isNoSale ? t('lastSale.took') : result.paidToBank ? t('lastSale.boughtOwn') : t('lastSale.won')}
        </span>
        <span className="last-sale-lot">
          <span className="color-pip" style={{ background: artist.accentColor }} />
          <strong>{lotLabel}</strong>
        </span>
        {!isNoSale && (
          <span className="last-sale-dest">
            →{' '}
            {result.paidToBank
              ? t('app.bank')
              : seller
                ? <PlayerSup joinOrder={seller.joinOrder} name={seller.name} />
                : '—'}
          </span>
        )}
      </div>

      {(titles || result.note) && (
        <div className="last-sale-sub">
          <span>{titles}</span>
          {result.note && <span> · {localizeSaleNote(result.note, locale)}</span>}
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
    </section>
  );
};
