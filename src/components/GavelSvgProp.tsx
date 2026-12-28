import React, { useId } from 'react';

export interface GavelSvgPropProps {
  mode: 'ONCE' | 'TWICE' | 'SLAM';
  accentColor?: string;
  size?: number;
}

const SPARK_ANGLES = [-155, -128, -98, -66, -34, -14, 16, 164];

export const GavelSvgProp: React.FC<GavelSvgPropProps> = ({
  mode,
  accentColor = '#f5b942',
  size = 164,
}) => {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  const woodHeadGrad = `gavel-head-${uid}`;
  const woodHandleGrad = `gavel-handle-${uid}`;
  const blockTopGrad = `gavel-block-top-${uid}`;
  const blockSideGrad = `gavel-block-side-${uid}`;
  const brassGrad = `gavel-brass-${uid}`;
  const glowGrad = `gavel-glow-${uid}`;

  const modeClass =
    mode === 'SLAM'
      ? 'gavel-prop--slam'
      : mode === 'TWICE'
        ? 'gavel-prop--twice'
        : 'gavel-prop--once';

  const glowColor = mode === 'TWICE' ? '#ef4444' : mode === 'SLAM' ? '#f59e0b' : accentColor;

  return (
    <div
      className={`gavel-prop ${modeClass}`}
      style={
        {
          width: size,
          height: Math.round(size * 0.82),
          '--gavel-accent': accentColor,
          '--gavel-glow': glowColor,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 220 180"
        width="100%"
        height="100%"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="gavel-prop-svg"
      >
        <defs>
          <linearGradient id={woodHeadGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#9c5e34" />
            <stop offset="40%" stopColor="#6f3b1e" />
            <stop offset="85%" stopColor="#4c2512" />
            <stop offset="100%" stopColor="#3a1b0c" />
          </linearGradient>

          <linearGradient id={woodHandleGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#b07043" />
            <stop offset="45%" stopColor="#7a4222" />
            <stop offset="100%" stopColor="#472310" />
          </linearGradient>

          <linearGradient id={blockTopGrad} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#7c4524" />
            <stop offset="45%" stopColor="#a46337" />
            <stop offset="100%" stopColor="#633418" />
          </linearGradient>

          <linearGradient id={blockSideGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#5c2f16" />
            <stop offset="100%" stopColor="#34180a" />
          </linearGradient>

          <linearGradient id={brassGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fff1a8" />
            <stop offset="38%" stopColor="#f5b942" />
            <stop offset="78%" stopColor="#b87616" />
            <stop offset="100%" stopColor="#f7d274" />
          </linearGradient>

          <radialGradient id={glowGrad} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={glowColor} stopOpacity="0.55" />
            <stop offset="65%" stopColor={glowColor} stopOpacity="0.18" />
            <stop offset="100%" stopColor={glowColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Grounded ambient aura / urgent rim glow behind sounding block */}
        <ellipse
          cx="82"
          cy="132"
          rx="62"
          ry="24"
          fill={`url(#${glowGrad})`}
          className="gavel-prop-glow"
        />

        {/* Sounding Block */}
        <g className="gavel-prop-block">
          {/* Drop shadow for readability on all 8 themes */}
          <ellipse cx="82" cy="146" rx="54" ry="12" fill="rgba(22, 13, 8, 0.34)" />
          {/* Block side cylinder */}
          <path
            d="M36 124 L36 138 C36 146 56.6 151 82 151 C107.4 151 128 146 128 138 L128 124 Z"
            fill={`url(#${blockSideGrad})`}
            stroke="#24130a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {/* Brass trim band around block */}
          <path
            d="M36 130 C36 138 56.6 143 82 143 C107.4 143 128 138 128 130"
            stroke={`url(#${brassGrad})`}
            strokeWidth="2.8"
            fill="none"
          />
          {/* Block top bevel */}
          <ellipse
            cx="82"
            cy="124"
            rx="46"
            ry="12.5"
            fill={`url(#${blockTopGrad})`}
            stroke="#24130a"
            strokeWidth="3"
          />
          {/* Recessed strike plate */}
          <ellipse
            cx="82"
            cy="123"
            rx="34"
            ry="8.2"
            fill="#4d2612"
            fillOpacity="0.45"
            stroke="#2b160b"
            strokeWidth="1.6"
          />
          {/* Subtle wood sheen on block top */}
          <path
            d="M54 119 C66 115 92 115 106 119"
            stroke="#ffdcb8"
            strokeOpacity="0.32"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        {/* Ripple rings on impact */}
        <g className="gavel-prop-ripples" transform="translate(82 122)">
          <ellipse
            cx="0"
            cy="0"
            rx="24"
            ry="8"
            stroke={glowColor}
            strokeWidth={mode === 'TWICE' ? 3.2 : 2.6}
            className="gavel-prop-ripple gavel-prop-ripple--1"
          />
          <ellipse
            cx="0"
            cy="0"
            rx="24"
            ry="8"
            stroke={mode === 'TWICE' ? '#fca5a5' : '#fff2b2'}
            strokeWidth="2"
            className="gavel-prop-ripple gavel-prop-ripple--2"
          />
        </g>

        {/* Radiating impact sparks for SLAM */}
        {mode === 'SLAM' && (
          <g className="gavel-prop-sparks" transform="translate(82 118)">
            {SPARK_ANGLES.map((deg, idx) => {
              const rad = (deg * Math.PI) / 180;
              const dist = idx % 2 === 0 ? 58 : 44;
              const tx = Math.round(Math.cos(rad) * dist);
              const ty = Math.round(Math.sin(rad) * dist * 0.78);
              return (
                <g
                  key={deg}
                  className="gavel-prop-spark"
                  style={
                    {
                      '--spark-tx': `${tx}px`,
                      '--spark-ty': `${ty}px`,
                      '--spark-delay': `${idx * 18}ms`,
                    } as React.CSSProperties
                  }
                >
                  <line
                    x1={Math.round(Math.cos(rad) * 8)}
                    y1={Math.round(Math.sin(rad) * 6)}
                    x2={Math.round(Math.cos(rad) * 20)}
                    y2={Math.round(Math.sin(rad) * 15)}
                    stroke={idx % 2 === 0 ? '#fff3a1' : '#ff6b6b'}
                    strokeWidth={idx % 2 === 0 ? 3.2 : 2.5}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={Math.round(Math.cos(rad) * 22)}
                    cy={Math.round(Math.sin(rad) * 16)}
                    r={idx % 3 === 0 ? 2.6 : 1.8}
                    fill={idx % 2 === 0 ? '#facc15' : '#fffdf7'}
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Pivoting Gavel Arm (handle + head) */}
        <g className="gavel-prop-arm">
          {/* Turned Handle */}
          <path
            d="M84 91 L176 96 C183 96.4 188 99.6 188 104 C188 108.4 183 111.6 176 112 L84 107 Z"
            fill={`url(#${woodHandleGrad})`}
            stroke="#24130a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {/* Handle sheen highlight */}
          <path
            d="M92 95.5 L174 99.5"
            stroke="#f5cba7"
            strokeOpacity="0.4"
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Brass grip collar near pommel */}
          <rect
            x="160"
            y="95"
            width="8"
            height="17.5"
            rx="2.5"
            transform="rotate(2.8 164 104)"
            fill={`url(#${brassGrad})`}
            stroke="#24130a"
            strokeWidth="2"
          />
          {/* Turned pommel cap */}
          <ellipse
            cx="185"
            cy="104"
            rx="6"
            ry="9.5"
            fill={`url(#${woodHeadGrad})`}
            stroke="#24130a"
            strokeWidth="2.8"
          />

          {/* Gavel Head (aligned to slam face-down onto block) */}
          <g transform="translate(82 99) rotate(-4)">
            {/* Center barrel */}
            <rect
              x="-20"
              y="-34"
              width="40"
              height="68"
              rx="10"
              fill={`url(#${woodHeadGrad})`}
              stroke="#24130a"
              strokeWidth="3"
            />
            {/* Top striking rim & cap */}
            <rect
              x="-23"
              y="-40"
              width="46"
              height="12"
              rx="5"
              fill={`url(#${woodHeadGrad})`}
              stroke="#24130a"
              strokeWidth="3"
            />
            {/* Bottom striking rim & cap */}
            <rect
              x="-23"
              y="28"
              width="46"
              height="12"
              rx="5"
              fill={`url(#${woodHeadGrad})`}
              stroke="#24130a"
              strokeWidth="3"
            />
            {/* Upper brass band */}
            <rect
              x="-21"
              y="-24"
              width="42"
              height="8.5"
              rx="2"
              fill={`url(#${brassGrad})`}
              stroke="#24130a"
              strokeWidth="2.2"
            />
            {/* Lower brass band */}
            <rect
              x="-21"
              y="15.5"
              width="42"
              height="8.5"
              rx="2"
              fill={`url(#${brassGrad})`}
              stroke="#24130a"
              strokeWidth="2.2"
            />
            {/* Glossy wood specular streak */}
            <rect
              x="-11"
              y="-14"
              width="6"
              height="28"
              rx="3"
              fill="#f8d8be"
              fillOpacity="0.28"
            />
            {/* Handle ferrule inset */}
            <circle
              cx="14"
              cy="0"
              r="5.5"
              fill={`url(#${brassGrad})`}
              stroke="#24130a"
              strokeWidth="2"
            />
          </g>
        </g>
      </svg>
    </div>
  );
};
