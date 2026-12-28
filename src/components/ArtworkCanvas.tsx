import React from 'react';
import { useArtists } from '../context/ArtistContext';
import { Card } from '../shared/types';

interface ArtworkCanvasProps {
  card: Card;
}

/**
 * Renders either the Host's uploaded image OR a deterministic colored
 * geometric Bauhaus/Rothko-style placeholder framed like a cozy tabletop card.
 */
export const ArtworkCanvas: React.FC<ArtworkCanvasProps> = ({ card }) => {
  const { getArtist, getCustomArtUrl } = useArtists();
  const artist = getArtist(card.artist);
  const imageUrl =
    card.customImageUrl ?? (card.customArtId ? getCustomArtUrl(card.customArtId) : undefined);

  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={card.title}
        className="card-frame"
        style={{
          objectFit: 'cover',
          border: `3px solid ${artist.accentColor}`,
          boxShadow: `inset 0 0 0 2px ${artist.accentColor}`,
        }}
        loading="lazy"
      />
    );
  }

  const s = card.artSeed;
  const shiftA = ((s * 17) % 34) - 17;
  const shiftB = ((s * 29) % 40) - 20;
  const shiftC = (s * 13) % 24;

  if (card.artPack === 'museum_motifs') {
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
            <polygon
              points={`60,12 72,48 110,44 80,68 98,106 62,84 28,112 40,72 10,48 48,48`}
              fill={artist.accentColor}
              stroke="var(--ink, #3d2b1f)"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <polygon
              points={`${62 + shiftA / 4},28 ${44 + shiftA / 4},78 ${60 + shiftA / 4},78 ${50 + shiftA / 4},132 ${82 + shiftA / 4},68 ${64 + shiftA / 4},68`}
              fill="#fde047"
              stroke="var(--ink, #3d2b1f)"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <rect x="0" y="136" width="120" height="24" fill="var(--ink, #3d2b1f)" opacity="0.2" />
          </>
        )}
        {card.artist === 'yoko' && (
          <>
            <rect width="120" height="160" fill="#fef3c7" />
            <circle cx={60 + shiftA / 2} cy={46 + shiftC / 2} r="24" fill="#dc2626" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
            <rect x={14 + shiftB / 3} y="24" width="32" height="10" rx="5" fill="#fffdf7" stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <path
              d={`M0,${98 + shiftC / 4} Q30,${72} 60,${96 + shiftC / 4} T120,${90} L120,160 L0,160 Z`}
              fill={artist.accentColor}
              stroke="var(--ink, #3d2b1f)"
              strokeWidth="2.5"
            />
            <path
              d={`M0,124 Q35,104 70,126 T120,118 L120,160 L0,160 Z`}
              fill="#1d4ed8"
              opacity="0.82"
              stroke="var(--ink, #3d2b1f)"
              strokeWidth="2"
            />
          </>
        )}
        {card.artist === 'christin_p' && (
          <>
            <rect width="120" height="160" fill="#ecfdf5" />
            <rect x="56" y="76" width="8" height="84" rx="4" fill="#047857" stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <ellipse cx="38" cy="118" rx="18" ry="9" transform="rotate(-24 38 118)" fill={artist.accentColor} stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <ellipse cx="82" cy="126" rx="18" ry="9" transform="rotate(24 82 126)" fill={artist.accentColor} stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <ellipse
                key={deg}
                cx={60 + Math.cos(((deg + shiftC) * Math.PI) / 180) * 24}
                cy={58 + Math.sin(((deg + shiftC) * Math.PI) / 180) * 24}
                rx="13"
                ry="13"
                fill="#fde047"
                stroke="var(--ink, #3d2b1f)"
                strokeWidth="2"
              />
            ))}
            <circle cx="60" cy="58" r="16" fill="#92400e" stroke="var(--ink, #3d2b1f)" strokeWidth="2.5" />
          </>
        )}
        {card.artist === 'karl_gitter' && (
          <>
            <rect width="120" height="160" fill="#1e3a8a" />
            <circle cx={90 - shiftC / 2} cy="30" r="15" fill="#fef08a" />
            <circle cx={84 - shiftC / 2} cy="27" r="13" fill="#1e3a8a" />
            <rect x="8" y={78 + shiftC / 4} width="28" height="82" fill={artist.accentColor} stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <rect x="38" y={54 - shiftC / 4} width="34" height="106" fill="#60a5fa" stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <rect x="74" y={88 + shiftA / 4} width="38" height="72" fill="#93c5fd" stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <rect x="46" y="70" width="6" height="8" fill="#fef08a" />
            <rect x="58" y="70" width="6" height="8" fill="#fef08a" />
            <rect x="46" y="90" width="6" height="8" fill="#fef08a" />
            <rect x="16" y="96" width="6" height="8" fill="#fef08a" />
            <rect x="86" y="106" width="8" height="8" fill="#fef08a" />
          </>
        )}
        {card.artist === 'krypto' && (
          <>
            <rect width="120" height="160" fill="#2e1065" />
            <ellipse cx="60" cy="40" rx="40" ry="9" transform="rotate(-14 60 40)" fill="none" stroke="#fde047" strokeWidth="4" />
            <circle cx="60" cy="40" r="18" fill={artist.accentColor} stroke="#fffdf7" strokeWidth="2" />
            <path
              d="M14,108 Q60,64 106,108 Q60,152 14,108 Z"
              fill="#fffdf7"
              stroke="var(--ink, #3d2b1f)"
              strokeWidth="2.5"
            />
            <circle cx={60 + shiftA / 4} cy="108" r="15" fill={artist.accentColor} stroke="var(--ink, #3d2b1f)" strokeWidth="2" />
            <circle cx={60 + shiftA / 4} cy="108" r="7" fill="#18181b" />
            <circle cx={24 + shiftC} cy="24" r="3" fill="#fde047" />
            <circle cx={102 - shiftC / 2} cy="66" r="2.5" fill="#fffdf7" />
          </>
        )}
      </svg>
    );
  }

  if (card.artPack === 'arcade_sprites') {
    return (
      <svg
        viewBox="0 0 12 16"
        className="card-frame"
        shapeRendering="crispEdges"
        aria-label={`${artist.name} — ${card.title}`}
        role="img"
      >
        <rect width="12" height="16" fill={artist.secondaryColor} />
        {card.artist === 'lite_metal' && (
          <>
            <rect x="2" y="10" width="8" height="3" fill={artist.accentColor} />
            <rect x="2" y="6" width="2" height="4" fill="#fde047" />
            <rect x="5" y="4" width="2" height="6" fill="#fde047" />
            <rect x="8" y="6" width="2" height="4" fill="#fde047" />
            <rect x="2" y="9" width="8" height="2" fill="#fde047" />
            <rect x="5" y="11" width="2" height="1" fill="#fffdf7" />
          </>
        )}
        {card.artist === 'yoko' && (
          <>
            <rect x="7" y="2" width="3" height="3" fill="#dc2626" />
            <rect x="1" y="5" width="10" height="1" fill={artist.accentColor} />
            <rect x="2" y="7" width="8" height="1" fill={artist.accentColor} />
            <rect x="3" y="6" width="1" height="8" fill="#991b1b" />
            <rect x="8" y="6" width="1" height="8" fill="#991b1b" />
            <rect x="0" y="13" width="12" height="3" fill="#065f46" />
          </>
        )}
        {card.artist === 'christin_p' && (
          <>
            <rect x="5" y="8" width="2" height="5" fill="#047857" />
            <rect x="2" y="5" width="3" height="3" fill={artist.accentColor} />
            <rect x="7" y="4" width="3" height="3" fill={artist.accentColor} />
            <rect x="4" y="12" width="4" height="2" fill="#92400e" />
            <rect x="5" y="6" width="2" height="2" fill="#fef08a" />
          </>
        )}
        {card.artist === 'karl_gitter' && (
          <>
            <rect x="0" y="0" width="12" height="16" fill="#172554" />
            <rect x="5" y="2" width="2" height="2" fill="#f8fafc" />
            <rect x="4" y="4" width="4" height="6" fill={artist.accentColor} />
            <rect x="5" y="6" width="2" height="2" fill="#bae6fd" />
            <rect x="2" y="8" width="2" height="3" fill="#ef4444" />
            <rect x="8" y="8" width="2" height="3" fill="#ef4444" />
            <rect x="5" y="10" width="2" height="3" fill="#fde047" />
            <rect x="2" y="3" width="1" height="1" fill="#fde047" />
            <rect x="9" y="12" width="1" height="1" fill="#f8fafc" />
          </>
        )}
        {card.artist === 'krypto' && (
          <>
            <rect x="0" y="0" width="12" height="16" fill="#1e1b4b" />
            <rect x="4" y="3" width="4" height="2" fill="#e9d5ff" />
            <rect x="3" y="5" width="6" height="4" fill={artist.accentColor} />
            <rect x="4" y="9" width="4" height="2" fill="#6d28d9" />
            <rect x="5" y="11" width="2" height="2" fill="#4c1d95" />
            <rect x="4" y="5" width="2" height="2" fill="#fffdf7" />
          </>
        )}
      </svg>
    );
  }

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
