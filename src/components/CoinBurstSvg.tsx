import React, { useId } from 'react';

export interface CoinBurstSvgProps {
  amount: number;
  label?: string;
  secondaryLabel?: string;
  accentColor?: string;
  variant?: 'SALE' | 'PAYOUT';
}

interface CoinTrajectory {
  dx: number;
  dy: number;
  peakY: number;
  delayMs: number;
  rotDeg: number;
  scale: number;
}

const SALE_COINS: CoinTrajectory[] = [
  { dx: -135, dy: 28, peakY: -78, delayMs: 0, rotDeg: 720, scale: 0.92 },
  { dx: -95, dy: 16, peakY: -102, delayMs: 45, rotDeg: 620, scale: 1.05 },
  { dx: -52, dy: 8, peakY: -116, delayMs: 90, rotDeg: 810, scale: 0.88 },
  { dx: -12, dy: 2, peakY: -124, delayMs: 120, rotDeg: 700, scale: 1.08 },
  { dx: 30, dy: -2, peakY: -118, delayMs: 155, rotDeg: 760, scale: 0.94 },
  { dx: 72, dy: 6, peakY: -106, delayMs: 195, rotDeg: 660, scale: 1.04 },
  { dx: 112, dy: 18, peakY: -86, delayMs: 235, rotDeg: 780, scale: 0.9 },
  { dx: 146, dy: 30, peakY: -66, delayMs: 270, rotDeg: 640, scale: 0.98 },
];

const PAYOUT_COINS: CoinTrajectory[] = [
  { dx: -158, dy: 52, peakY: -122, delayMs: 0, rotDeg: 720, scale: 1.02 },
  { dx: -112, dy: 66, peakY: -146, delayMs: 55, rotDeg: 820, scale: 0.9 },
  { dx: -64, dy: 44, peakY: -162, delayMs: 95, rotDeg: 640, scale: 1.12 },
  { dx: -18, dy: 58, peakY: -172, delayMs: 135, rotDeg: 760, scale: 0.96 },
  { dx: 26, dy: 46, peakY: -166, delayMs: 165, rotDeg: 700, scale: 1.08 },
  { dx: 74, dy: 64, peakY: -150, delayMs: 205, rotDeg: 840, scale: 0.92 },
  { dx: 122, dy: 48, peakY: -130, delayMs: 245, rotDeg: 680, scale: 1.04 },
  { dx: 164, dy: 58, peakY: -104, delayMs: 285, rotDeg: 750, scale: 0.94 },
];

export const CoinBurstSvg: React.FC<CoinBurstSvgProps> = ({
  amount,
  label,
  secondaryLabel,
  accentColor = '#f5b942',
  variant = 'SALE',
}) => {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeAmount = Math.max(0, Math.round(amount));
  const coins = variant === 'PAYOUT' ? PAYOUT_COINS : SALE_COINS;

  const rimGradId = `coin-rim-${uid}`;
  const faceGradId = `coin-face-${uid}`;

  return (
    <div
      className={`coin-burst-layer ${variant === 'PAYOUT' ? 'coin-burst-layer--payout' : 'coin-burst-layer--sale'}`}
      style={{ '--coin-accent': accentColor } as React.CSSProperties}
      aria-hidden="true"
    >
      {/* 8 Spinning gold SVG coins arcing across the stage */}
      <div className="coin-burst-coins">
        {coins.map((coin, idx) => (
          <span
            key={idx}
            className="coin-burst-coin"
            style={
              {
                '--coin-dx': `${coin.dx}px`,
                '--coin-dy': `${coin.dy}px`,
                '--coin-peak-y': `${coin.peakY}px`,
                '--coin-delay': `${coin.delayMs}ms`,
                '--coin-rot': `${coin.rotDeg}deg`,
                '--coin-scale': coin.scale,
              } as React.CSSProperties
            }
          >
            <svg
              viewBox="0 0 40 40"
              width="34"
              height="34"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient id={`${rimGradId}-${idx}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fff3b0" />
                  <stop offset="48%" stopColor="#f5b942" />
                  <stop offset="100%" stopColor="#a46109" />
                </linearGradient>
                <radialGradient id={`${faceGradId}-${idx}`} cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#fff8cc" />
                  <stop offset="42%" stopColor="#facc15" />
                  <stop offset="85%" stopColor="#d97706" />
                  <stop offset="100%" stopColor="#92400e" />
                </radialGradient>
              </defs>
              <circle
                cx="20"
                cy="20"
                r="17.5"
                fill={`url(#${rimGradId}-${idx})`}
                stroke="#4a2b04"
                strokeWidth="2.4"
              />
              <circle
                cx="20"
                cy="20"
                r="13.2"
                fill={`url(#${faceGradId}-${idx})`}
                stroke="#854d0e"
                strokeWidth="1.5"
              />
              <path
                d="M11 13.5 C14.5 9.5 22 8.5 27.5 11.5"
                stroke="#ffffff"
                strokeOpacity="0.65"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <text
                x="20"
                y="25.5"
                textAnchor="middle"
                fontSize="15.5"
                fontWeight="900"
                fill="#5c3100"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                $
              </text>
            </svg>
          </span>
        ))}
      </div>

      {/* Public cash delta badges (NEVER reads or shows any hidden cash balance) */}
      {variant === 'SALE' ? (
        <div className="coin-burst-badges">
          <span className="coin-burst-delta coin-burst-delta--minus">-${safeAmount}</span>
          <span className="coin-burst-delta coin-burst-delta--plus">+${safeAmount}</span>
        </div>
      ) : (
        <div className="coin-burst-payout-wrap">
          {label && <span className="coin-burst-label coin-burst-label--payout">{label}</span>}
          <span className="coin-burst-delta coin-burst-delta--payout">+${safeAmount}</span>
          {secondaryLabel && <span className="coin-burst-secondary">{secondaryLabel}</span>}
        </div>
      )}

      {variant === 'SALE' && (label || secondaryLabel) && (
        <div className="coin-burst-caption">
          {label && <span className="coin-burst-label">{label}</span>}
          {secondaryLabel && <span className="coin-burst-secondary">{secondaryLabel}</span>}
        </div>
      )}
    </div>
  );
};
