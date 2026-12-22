import React from 'react';
import { ARTIST_MAP } from '../shared/constants';
import { Card } from '../shared/types';

interface ArtworkCanvasProps {
  card: Card;
}

/**
 * Renders either the Host's uploaded image OR a deterministic colored
 * geometric Bauhaus/Rothko-style placeholder framed like a cozy tabletop card.
 */
export const ArtworkCanvas: React.FC<ArtworkCanvasProps> = ({ card }) => {
  if (card.customImageUrl) {
    return (
      <img
        src={card.customImageUrl}
        alt={card.title}
        className="card-frame"
        style={{ objectFit: 'cover' }}
        loading="lazy"
      />
    );
  }

  const artist = ARTIST_MAP[card.artist];
  const s = card.artSeed;
  const shiftA = ((s * 17) % 34) - 17;
  const shiftB = ((s * 29) % 40) - 20;
  const shiftC = (s * 13) % 24;

  return (
    <svg
      viewBox="0 0 120 160"
      className="card-frame"
      aria-label={`${artist.name} — ${card.title}`}
      role="img"
    >
      <rect width="120" height="160" fill={artist.secondaryColor} />
      {card.artist === 'lite_metal' && (
        <>
          <rect x="0" y={18 + shiftC} width="120" height="44" rx="4" fill={artist.accentColor} />
          <circle cx={62 + shiftA} cy={88 + shiftB / 2} r={28 + (s % 8)} fill="var(--ink, #3d2b1f)" />
          <rect x={16 - shiftA / 3} y="12" width="14" height="136" rx="6" fill="var(--surface, #fffdf7)" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
          <line x1="0" y1="126" x2="120" y2={92 + shiftA} stroke="var(--ink, #3d2b1f)" strokeWidth="4" strokeLinecap="round" />
        </>
      )}
      {card.artist === 'yoko' && (
        <>
          <rect x="10" y="12" width="100" height={52 + (s % 16)} rx="8" fill={artist.accentColor} opacity="0.94" />
          <rect x="10" y={78 + shiftA / 4} width="100" height="42" rx="8" fill="#a16207" />
          <rect x="10" y="128" width="100" height="20" rx="6" fill="var(--ink, #3d2b1f)" />
          <circle cx={60 + shiftB / 2} cy={42 + shiftC / 2} r="14" fill="#fef3c7" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
        </>
      )}
      {card.artist === 'christin_p' && (
        <>
          <rect x="0" y="0" width="60" height={80 + shiftA} rx="4" fill={artist.accentColor} />
          <rect x="60" y="0" width="60" height="54" rx="4" fill="var(--ink, #3d2b1f)" />
          <rect x="60" y="54" width="60" height="106" rx="4" fill="#d1fae5" stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
          <circle cx="30" cy={118 + shiftB / 3} r="22" fill="var(--surface, #fffdf7)" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
          <rect x={72 + (s % 10)} y="80" width="28" height="56" rx="8" fill={artist.accentColor} stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
        </>
      )}
      {card.artist === 'karl_gitter' && (
        <>
          <polygon points={`0,160 ${120},${20 + shiftC} 120,160`} fill={artist.accentColor} />
          <polygon points={`0,0 ${90 + shiftA},0 0,${110 + shiftB / 2}`} fill="#1e3a8a" opacity="0.88" />
          <line x1="0" y1="30" x2="120" y2="140" stroke="var(--ink, #3d2b1f)" strokeWidth="5" strokeLinecap="round" />
          <line x1={20 + shiftC} y1="0" x2={100 - shiftA / 2} y2="160" stroke="var(--surface, #fffdf7)" strokeWidth="4" strokeLinecap="round" />
          <rect x={44 + shiftA / 3} y="62" width="32" height="32" rx="7" fill="var(--surface, #fffdf7)" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
        </>
      )}
      {card.artist === 'krypto' && (
        <>
          <rect x="0" y="0" width="120" height="160" fill="#ede9fe" />
          <circle cx="60" cy="80" r="54" fill={artist.accentColor} stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
          <circle cx={60 + shiftA / 2} cy={80 + shiftB / 3} r="34" fill="var(--ink, #3d2b1f)" />
          <circle cx={60 - shiftA / 3} cy={80 - shiftB / 4} r="16" fill="#fde047" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
          <rect x="14" y={18 + shiftC} width="92" height="8" rx="4" fill="var(--ink, #3d2b1f)" />
          <rect x="14" y={134 - shiftC} width="92" height="8" rx="4" fill="var(--surface, #fffdf7)" stroke="var(--ink, #3d2b1f)" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
};
