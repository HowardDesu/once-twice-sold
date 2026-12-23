import React from 'react';

export interface PlayerCardProps {
  joinOrder: number;
  name: string;
  leadingDot?: boolean;
  active?: boolean;
  bare?: boolean;
  suffix?: React.ReactNode;
  className?: string;
}

export const PlayerCard: React.FC<PlayerCardProps> = ({
  joinOrder,
  name,
  leadingDot = false,
  active = false,
  bare = false,
  suffix,
  className = '',
}) => {
  const classes = bare
    ? `player-card-inline ${className}`.trim()
    : `player-card-pill ${active ? 'is-active' : ''} ${className}`.trim();

  return (
    <span className={classes}>
      {leadingDot && <span className="pending-dot" aria-hidden="true" />}
      <span className="player-id-pill">P{joinOrder}</span>
      <span className="player-card-name">{name}</span>
      {suffix !== undefined && suffix !== null && suffix !== '' && (
        <span className="player-card-suffix">{suffix}</span>
      )}
    </span>
  );
};

export interface PlayerSupProps {
  joinOrder: number;
  name: string;
  className?: string;
}

export const PlayerSup: React.FC<PlayerSupProps> = ({ joinOrder, name, className = '' }) => (
  <span className={`player-mention ${className}`.trim()}>
    <span className="player-mention-name">{name}</span>
    <sup className="player-sup">P{joinOrder}</sup>
  </span>
);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface RichPlayerTextProps {
  text: string;
  players?: Array<{ joinOrder: number; name: string }>;
}

export const RichPlayerText: React.FC<RichPlayerTextProps> = ({ text, players }) => {
  if (!players || players.length === 0 || !text.includes('[')) {
    return <>{text}</>;
  }

  const uniqueNames = Array.from(
    new Set(players.map((p) => p.name.trim()).filter((n) => n.length > 0))
  ).sort((a, b) => b.length - a.length);

  if (uniqueNames.length === 0) {
    return <>{text}</>;
  }

  const pattern = new RegExp(
    `\\[(\\d+)\\]\\s+(${uniqueNames.map(escapeRegex).join('|')})(?![A-Za-z0-9])`,
    'gi'
  );

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const order = Number(match[1]);
    const matchedName = match[2];
    nodes.push(<PlayerSup key={`ps-${keyIdx++}`} joinOrder={order} name={matchedName} />);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex === 0) {
    return <>{text}</>;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return <>{nodes}</>;
};
