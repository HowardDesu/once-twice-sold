import React, { useId } from 'react';
import { BEE_ACCESSORY_PALETTE, BeeAccessoryKind } from '../shared/roundTableLayout';
import { TvShoutTone } from '../shared/tvShoutEvents';

export type BeeMood =
  | 'idle'
  | 'active'
  | 'shouting'
  | 'seller'
  | 'leader'
  | 'locked'
  | 'passed'
  | 'winner'
  | 'offline';

export interface GeminiBeeAvatarProps {
  seatIndex: number;
  joinOrder: number;
  mood: BeeMood;
  isSeller?: boolean;
  isLeader?: boolean;
  isShouting?: boolean;
  shoutTone?: TvShoutTone;
  reducedMotion?: boolean;
  size?: number;
}

function renderAccessory(
  accessory: BeeAccessoryKind,
  color: string,
  crownVisible: boolean
): React.ReactNode {
  switch (accessory) {
    case 'beret':
      return (
        <g transform={crownVisible ? 'translate(-8, 1) rotate(-26 24 20)' : 'rotate(-16 25 18)'}>
          <ellipse cx="23" cy="18.5" rx="9" ry="4.2" fill={color} stroke="#3b2314" strokeWidth="1.2" />
          <path d="M22.5 14.3 C22.5 12.2 24 12.2 24.4 14.2" fill="none" stroke="#3b2314" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      );
    case 'bowtie':
      return (
        <g transform="translate(32, 43.2)">
          <path d="M0 0 L-6.8 -3.6 L-6.8 3.6 Z" fill={color} stroke="#3b2314" strokeWidth="1.1" strokeLinejoin="round" />
          <path d="M0 0 L6.8 -3.6 L6.8 3.6 Z" fill={color} stroke="#3b2314" strokeWidth="1.1" strokeLinejoin="round" />
          <circle cx="0" cy="0" r="2.1" fill="#fef3c7" stroke="#3b2314" strokeWidth="1" />
        </g>
      );
    case 'monocle':
      return (
        <g>
          <circle cx="38" cy="29.5" r="5" fill="#e0f2fe" fillOpacity="0.32" stroke={color} strokeWidth="1.6" />
          <path d="M43 30.5 Q45.5 36.5 42.5 42.5" fill="none" stroke={color} strokeWidth="1.1" strokeLinecap="round" />
        </g>
      );
    case 'scarf':
      return (
        <g>
          <path
            d="M17.5 40.5 Q32 45.2 46.5 40.5 L45.5 44.8 Q32 49.4 18.5 44.8 Z"
            fill={color}
            stroke="#3b2314"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M38.5 44 L41.5 52.2 L45.5 51.2 L43 43.2 Z"
            fill={color}
            stroke="#3b2314"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <line x1="25" y1="44.2" x2="25" y2="46.6" stroke="#fef9c3" strokeWidth="1" opacity="0.65" />
          <line x1="32" y1="45" x2="32" y2="47.4" stroke="#fef9c3" strokeWidth="1" opacity="0.65" />
        </g>
      );
    case 'cap':
      return (
        <g transform={crownVisible ? 'translate(-6, 1.5) rotate(-18 24 19)' : 'rotate(-6 32 18)'}>
          <path
            d="M18.5 21 C19.5 13.5 34.5 13.5 36.5 20.5 Z"
            fill={color}
            stroke="#3b2314"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M16.5 20.5 L27.5 20.8 L15 23.2 C14 22.8 14.5 21 16.5 20.5 Z"
            fill={color}
            stroke="#3b2314"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'glasses':
      return (
        <g>
          <circle cx="26" cy="29.5" r="4.9" fill="#e0f2fe" fillOpacity="0.22" stroke={color} strokeWidth="1.6" />
          <circle cx="38" cy="29.5" r="4.9" fill="#e0f2fe" fillOpacity="0.22" stroke={color} strokeWidth="1.6" />
          <line x1="30.9" y1="29.3" x2="33.1" y2="29.3" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'ribbon':
      return (
        <g transform="translate(20.5, 19.5) rotate(-22)">
          <path d="M0 0 L-5.2 -3.2 L-4.5 2.8 Z" fill={color} stroke="#3b2314" strokeWidth="1" strokeLinejoin="round" />
          <path d="M0 0 L5.2 -3.2 L4.5 2.8 Z" fill={color} stroke="#3b2314" strokeWidth="1" strokeLinejoin="round" />
          <circle cx="0" cy="0" r="1.7" fill="#fef08a" stroke="#3b2314" strokeWidth="0.9" />
        </g>
      );
    case 'tophat':
      return (
        <g transform={crownVisible ? 'translate(10, 1.5) rotate(22 39 19)' : 'translate(10, 0) rotate(14 32 18)'}>
          <rect x="26.5" y="10" width="11" height="8.5" rx="1.6" fill={color} stroke="#3b2314" strokeWidth="1.1" />
          <rect x="26.5" y="15.2" width="11" height="2.6" fill="#fbbf24" />
          <ellipse cx="32" cy="18.6" rx="8.2" ry="2.2" fill={color} stroke="#3b2314" strokeWidth="1.1" />
        </g>
      );
    case 'bandana':
      return (
        <g>
          <path
            d="M17.8 24 Q32 20.4 46.2 24 L45.2 26.8 Q32 23.4 18.8 26.8 Z"
            fill={color}
            stroke="#3b2314"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <circle cx="17.2" cy="25" r="2.1" fill={color} stroke="#3b2314" strokeWidth="1" />
          <path d="M16 26.4 L12.5 29.8 L15.2 30.8 Z" fill={color} stroke="#3b2314" strokeWidth="0.9" strokeLinejoin="round" />
        </g>
      );
    case 'flower':
      return (
        <g transform="translate(42.5, 19.5)">
          <circle cx="0" cy="-3.2" r="2.3" fill={color} stroke="#3b2314" strokeWidth="0.8" />
          <circle cx="3" cy="-1" r="2.3" fill={color} stroke="#3b2314" strokeWidth="0.8" />
          <circle cx="1.9" cy="2.6" r="2.3" fill={color} stroke="#3b2314" strokeWidth="0.8" />
          <circle cx="-1.9" cy="2.6" r="2.3" fill={color} stroke="#3b2314" strokeWidth="0.8" />
          <circle cx="-3" cy="-1" r="2.3" fill={color} stroke="#3b2314" strokeWidth="0.8" />
          <circle cx="0" cy="0" r="1.9" fill="#fde047" stroke="#3b2314" strokeWidth="0.8" />
        </g>
      );
  }
}

export const GeminiBeeAvatar: React.FC<GeminiBeeAvatarProps> = ({
  seatIndex,
  joinOrder,
  mood,
  isSeller = false,
  isLeader = false,
  isShouting = false,
  shoutTone,
  reducedMotion = false,
  size = 54,
}) => {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const bodyGradId = `${uid}-body`;
  const wingGradId = `${uid}-wing`;
  const starGradId = `${uid}-star`;
  const crownGradId = `${uid}-crown`;
  const clipBodyId = `${uid}-clip`;

  const paletteIndex = ((seatIndex % BEE_ACCESSORY_PALETTE.length) + BEE_ACCESSORY_PALETTE.length) % BEE_ACCESSORY_PALETTE.length;
  const { accessory, color: accessoryColor } = BEE_ACCESSORY_PALETTE[paletteIndex];

  const effectiveShouting = isShouting || mood === 'shouting';
  const isGavelShout = Boolean(isShouting && shoutTone === 'gavel');
  const showCrown = isLeader || mood === 'leader' || mood === 'winner';
  const showGavel = isSeller || mood === 'seller';
  const showPaddle = mood === 'active' || mood === 'shouting';
  const showSparkles = mood === 'winner';

  const classes = [
    'gemini-bee-avatar',
    `is-mood-${mood}`,
    effectiveShouting ? 'is-shouting' : '',
    isGavelShout ? 'is-gavel-shout' : '',
    showGavel ? 'is-seller' : '',
    showCrown ? 'is-leader' : '',
    mood === 'winner' ? 'is-winner' : '',
    reducedMotion ? 'is-reduced' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} style={{ width: size, height: size }} aria-hidden="true">
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={bodyGradId} cx="42%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#fff3a1" />
            <stop offset="52%" stopColor="#facc15" />
            <stop offset="100%" stopColor="#d97706" />
          </radialGradient>
          <linearGradient id={wingGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
            <stop offset="60%" stopColor="#bae6fd" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.52" />
          </linearGradient>
          <linearGradient id={starGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="50%" stopColor="#818cf8" />
            <stop offset="100%" stopColor="#fde047" />
          </linearGradient>
          <linearGradient id={crownGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="55%" stopColor="#facc15" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
          <clipPath id={clipBodyId}>
            <ellipse cx="32" cy="36.5" rx="17" ry="18.2" />
          </clipPath>
        </defs>

        {/* Ground drop shadow */}
        <ellipse cx="32" cy="58.6" rx="14.5" ry="3.4" fill="#1e1b18" opacity="0.2" />

        {/* Wings (flutter via CSS) */}
        <g className="bee-wing bee-wing-left">
          <ellipse
            cx="15"
            cy="27"
            rx="11.5"
            ry="6.6"
            transform="rotate(-24 15 27)"
            fill={`url(#${wingGradId})`}
            stroke="#60a5fa"
            strokeWidth="1.2"
          />
          <ellipse
            cx="14"
            cy="25.5"
            rx="6"
            ry="2.2"
            transform="rotate(-24 14 25.5)"
            fill="#ffffff"
            opacity="0.55"
          />
        </g>
        <g className="bee-wing bee-wing-right">
          <ellipse
            cx="49"
            cy="27"
            rx="11.5"
            ry="6.6"
            transform="rotate(24 49 27)"
            fill={`url(#${wingGradId})`}
            stroke="#60a5fa"
            strokeWidth="1.2"
          />
          <ellipse
            cx="50"
            cy="25.5"
            rx="6"
            ry="2.2"
            transform="rotate(24 50 25.5)"
            fill="#ffffff"
            opacity="0.55"
          />
        </g>

        {/* Stinger nub */}
        <path
          d="M29.4 53.5 L32 58.2 L34.6 53.5 Z"
          fill="#3b2314"
          stroke="#27160c"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />

        {/* Antennae */}
        <path d="M27.5 20.5 Q24.2 13 20.5 13.8" fill="none" stroke="#3b2314" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="20" cy="13.8" r="2.2" fill="#3b2314" />
        <path d="M36.5 20.5 Q39.8 13 43.5 13.8" fill="none" stroke="#3b2314" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="44" cy="13.8" r="2.2" fill="#3b2314" />

        {/* Chubby honey bee body */}
        <ellipse
          cx="32"
          cy="36.5"
          rx="17"
          ry="18.2"
          fill={`url(#${bodyGradId})`}
          stroke="#3b2314"
          strokeWidth="2"
        />

        {/* Espresso stripes clipped inside the body */}
        <g clipPath={`url(#${clipBodyId})`}>
          <path d="M13 38.5 Q32 42.5 51 38.5 L51 43.4 Q32 47.4 13 43.4 Z" fill="#3b2314" />
          <path d="M13 47.5 Q32 51.2 51 47.5 L51 52.8 Q32 56.2 13 52.8 Z" fill="#3b2314" />
          {/* Soft tummy highlight */}
          <ellipse cx="26" cy="26.5" rx="7.5" ry="4" transform="rotate(-18 26 26.5)" fill="#ffffff" opacity="0.32" />
        </g>

        {/* Body outline crisp cap over stripes */}
        <ellipse cx="32" cy="36.5" rx="17" ry="18.2" fill="none" stroke="#3b2314" strokeWidth="2" />

        {/* Gemini 4-point diamond star crest badge on forehead */}
        <g className="bee-gemini-crest">
          <circle cx="32" cy="21.5" r="4.8" fill="#1e1b4b" fillOpacity="0.88" stroke="#fef08a" strokeWidth="0.9" />
          <path
            d="M32 16.9 C32.3 19.6 33.9 21.2 36.6 21.5 C33.9 21.8 32.3 23.4 32 26.1 C31.7 23.4 30.1 21.8 27.4 21.5 C30.1 21.2 31.7 19.6 32 16.9 Z"
            fill={`url(#${starGradId})`}
          />
          <circle cx="32" cy="21.5" r="1" fill="#ffffff" />
        </g>

        {/* Rosy cheeks */}
        {mood !== 'offline' && (
          <g opacity={mood === 'shouting' ? 0.72 : 0.45}>
            <ellipse cx="21.5" cy="34" rx="2.9" ry="1.8" fill="#fb7185" />
            <ellipse cx="42.5" cy="34" rx="2.9" ry="1.8" fill="#fb7185" />
          </g>
        )}

        {/* Mood-reactive eyes & mouth */}
        {mood === 'idle' && (
          <g>
            <circle cx="26" cy="29.8" r="2.7" fill="#27160c" />
            <circle cx="25.2" cy="28.8" r="0.9" fill="#ffffff" />
            <circle cx="38" cy="29.8" r="2.7" fill="#27160c" />
            <circle cx="37.2" cy="28.8" r="0.9" fill="#ffffff" />
            <path d="M27.8 34.4 Q32 37.8 36.2 34.4" fill="none" stroke="#27160c" strokeWidth="1.7" strokeLinecap="round" />
          </g>
        )}

        {mood === 'active' && (
          <g>
            <circle cx="26" cy="29.6" r="3.2" fill="#27160c" />
            <circle cx="25" cy="28.4" r="1.2" fill="#ffffff" />
            <circle cx="27.2" cy="30.6" r="0.55" fill="#ffffff" />
            <circle cx="38" cy="29.6" r="3.2" fill="#27160c" />
            <circle cx="37" cy="28.4" r="1.2" fill="#ffffff" />
            <circle cx="39.2" cy="30.6" r="0.55" fill="#ffffff" />
            <path d="M27 33.8 Q32 39.2 37 33.8 Z" fill="#9f1239" stroke="#27160c" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M29.2 36.4 Q32 35.1 34.8 36.4 Q32 38.2 29.2 36.4 Z" fill="#fb7185" />
          </g>
        )}

        {mood === 'shouting' && (
          <g>
            <circle cx="26" cy="29.2" r="3.2" fill="#27160c" />
            <circle cx="25" cy="28.1" r="1.2" fill="#ffffff" />
            <circle cx="38" cy="29.2" r="3.2" fill="#27160c" />
            <circle cx="37" cy="28.1" r="1.2" fill="#ffffff" />
            <ellipse cx="32" cy="35.6" rx="4.2" ry="3.4" fill="#9f1239" stroke="#27160c" strokeWidth="1.5" />
            <path d="M29.5 36.8 Q32 35.4 34.5 36.8 Q32 38.6 29.5 36.8 Z" fill="#fb7185" />
          </g>
        )}

        {mood === 'seller' && (
          <g>
            <circle cx="26" cy="29.8" r="2.7" fill="#27160c" />
            <circle cx="25.2" cy="28.8" r="0.9" fill="#ffffff" />
            <circle cx="38" cy="29.8" r="2.7" fill="#27160c" />
            <circle cx="37.2" cy="28.8" r="0.9" fill="#ffffff" />
            <path d="M23.2 25.8 L28.2 26.8" stroke="#27160c" strokeWidth="1.3" strokeLinecap="round" />
            <path d="M40.8 25.8 L35.8 26.8" stroke="#27160c" strokeWidth="1.3" strokeLinecap="round" />
            <path d="M27.6 34.8 Q32.5 37.8 37.2 33.8" fill="none" stroke="#27160c" strokeWidth="1.8" strokeLinecap="round" />
          </g>
        )}

        {mood === 'leader' && (
          <g>
            <circle cx="26" cy="29.8" r="2.9" fill="#27160c" />
            <circle cx="25" cy="28.7" r="1.1" fill="#ffffff" />
            <circle cx="38" cy="29.8" r="2.9" fill="#27160c" />
            <circle cx="37" cy="28.7" r="1.1" fill="#ffffff" />
            <path d="M27.4 34.2 Q32 38.4 36.6 34.2" fill="none" stroke="#27160c" strokeWidth="1.8" strokeLinecap="round" />
          </g>
        )}

        {mood === 'winner' && (
          <g>
            <path d="M22.8 30.8 Q26 26.6 29.2 30.8" fill="none" stroke="#27160c" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M34.8 30.8 Q38 26.6 41.2 30.8" fill="none" stroke="#27160c" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M27 33.8 Q32 39.6 37 33.8 Z" fill="#9f1239" stroke="#27160c" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M29.4 36.5 Q32 35.1 34.6 36.5 Q32 38.4 29.4 36.5 Z" fill="#fb7185" />
          </g>
        )}

        {mood === 'locked' && (
          <g>
            <circle cx="26" cy="29.8" r="2.7" fill="#27160c" />
            <circle cx="25.2" cy="28.8" r="0.9" fill="#ffffff" />
            <path d="M35 30 Q38 27.6 41 30" fill="none" stroke="#27160c" strokeWidth="2" strokeLinecap="round" />
            {/* Cheeky zipped/secret smile */}
            <path d="M27.8 35.2 L36.2 35.2" stroke="#27160c" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M30 33.8 L30 36.6 M32 33.8 L32 36.6 M34 33.8 L34 36.6" stroke="#27160c" strokeWidth="1.1" strokeLinecap="round" />
          </g>
        )}

        {mood === 'passed' && (
          <g>
            <path d="M23.2 29.2 L28.8 30.2" stroke="#27160c" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M24.2 30.6 A2 1.8 0 0 0 28 31.1" fill="#27160c" />
            <path d="M40.8 29.2 L35.2 30.2" stroke="#27160c" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M36 31.1 A2 1.8 0 0 0 39.8 30.6" fill="#27160c" />
            <path d="M28.6 35.8 Q30.3 34.4 32 35.6 Q33.7 36.8 35.4 35.2" fill="none" stroke="#27160c" strokeWidth="1.5" strokeLinecap="round" />
            {/* Blue sweat drop */}
            <path
              d="M44.6 24.4 C46.4 27.2 46.8 29.4 44.6 29.8 C42.4 29.4 42.8 27.2 44.6 24.4 Z"
              fill="#38bdf8"
              stroke="#0369a1"
              strokeWidth="0.9"
            />
          </g>
        )}

        {mood === 'offline' && (
          <g>
            <path d="M23.2 29.8 Q26 32.2 28.8 29.8" fill="none" stroke="#27160c" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M35.2 29.8 Q38 32.2 40.8 29.8" fill="none" stroke="#27160c" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M29.4 35.6 L34.6 35.6" stroke="#27160c" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        )}

        {/* Per-seat accessory */}
        {renderAccessory(accessory, accessoryColor, showCrown)}

        {/* Sparkling gold crown for leader / winner */}
        {showCrown && (
          <g className="bee-crown">
            <path
              d="M23 15.8 L24.6 8.2 L29 12.2 L32 6.8 L35 12.2 L39.4 8.2 L41 15.8 Z"
              fill={`url(#${crownGradId})`}
              stroke="#78350f"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            <circle cx="24.6" cy="8.2" r="1.2" fill="#ef4444" />
            <circle cx="32" cy="6.8" r="1.4" fill="#38bdf8" />
            <circle cx="39.4" cy="8.2" r="1.2" fill="#10b981" />
          </g>
        )}

        {/* Raised auction paddle on left side (active / shouting) */}
        {showPaddle && (
          <g className="bee-paddle">
            <rect x="8.2" y="34" width="2.2" height="12" rx="1" fill="#92400e" stroke="#3b2314" strokeWidth="0.8" />
            <circle cx="9.3" cy="28.2" r="7.4" fill="#fffbeb" stroke="#d97706" strokeWidth="1.6" />
            <text
              x="9.3"
              y="30.6"
              textAnchor="middle"
              fontSize="6.6"
              fontWeight="800"
              fill="#78350f"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              {`P${joinOrder}`}
            </text>
          </g>
        )}

        {/* Wooden auctioneer gavel on right side (seller) */}
        {showGavel && (
          <g className={`bee-gavel${isGavelShout ? ' is-swinging' : ''}`}>
            <line
              x1="48"
              y1="44"
              x2="54.2"
              y2="30"
              stroke="#78350f"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <rect
              x="49"
              y="24.5"
              width="11"
              height="6"
              rx="1.8"
              transform="rotate(24 54.5 27.5)"
              fill="#b45309"
              stroke="#451a03"
              strokeWidth="1.2"
            />
            <line
              x1="51.2"
              y1="26"
              x2="53.6"
              y2="31"
              stroke="#fcd34d"
              strokeWidth="1"
              opacity="0.7"
            />
          </g>
        )}

        {/* Winner sparkles */}
        {showSparkles && (
          <g className="bee-sparkles">
            <path d="M10 14 L11.1 17.1 L14.2 18.2 L11.1 19.3 L10 22.4 L8.9 19.3 L5.8 18.2 L8.9 17.1 Z" fill="#facc15" />
            <path d="M54 12 L54.9 14.6 L57.5 15.5 L54.9 16.4 L54 19 L53.1 16.4 L50.5 15.5 L53.1 14.6 Z" fill="#38bdf8" />
            <path d="M53 45 L53.8 47 L55.8 47.8 L53.8 48.6 L53 50.6 L52.2 48.6 L50.2 47.8 L52.2 47 Z" fill="#fb7185" />
          </g>
        )}
      </svg>
    </div>
  );
};
