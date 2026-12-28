import React from 'react';
import { motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { SPRINGS } from '../shared/motion';
import { Card } from '../shared/types';
import { ArtworkCanvas } from './ArtworkCanvas';

interface PaintingCardProps {
  card: Card;
  size?: 'compact' | 'normal' | 'large';
  onClick?: () => void;
  disabled?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  badgeText?: string;
}

export const PaintingCard: React.FC<PaintingCardProps> = ({
  card,
  size = 'normal',
  onClick,
  disabled,
  dimmed,
  highlighted,
  badgeText,
}) => {
  const { locale } = useI18n();
  const { artistMap } = useArtists();
  const artist = artistMap[card.artist];
  const auction = getLocalizedAuctionInfo(card.auctionType, locale);
  const classes = [
    'painting-card',
    size === 'large' ? 'large' : size === 'compact' ? 'compact' : '',
    onClick ? 'interactive' : '',
    dimmed ? 'dimmed' : '',
    highlighted ? 'highlighted' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <div className="card-meta-top">
        <span className="card-auction-tag">
          {auction.symbol} {auction.short}
        </span>
        <span className="muted">#{artist.boardOrder + 1}</span>
      </div>
      <ArtworkCanvas card={card} />
      <div className="card-artist-row">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span className="color-pip" style={{ background: artist.accentColor }} />
          {size === 'compact' ? artist.shortName : artist.name}
        </span>
        <span className="muted">{artist.baseCount}</span>
      </div>
      {size !== 'compact' && <div className="card-title">{badgeText || card.title}</div>}
    </>
  );

  if (onClick) {
    return (
      <motion.button
        type="button"
        className={classes}
        onClick={onClick}
        disabled={disabled}
        whileHover={disabled ? undefined : { y: -5, rotate: -1.2, scale: 1.02 }}
        whileTap={disabled ? undefined : { y: 1, rotate: 0, scale: 0.97 }}
        transition={SPRINGS.snappy}
      >
        {content}
      </motion.button>
    );
  }

  return <div className={classes}>{content}</div>;
};
