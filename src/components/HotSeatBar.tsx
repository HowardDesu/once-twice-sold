import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { SanitizedGameState } from '../shared/types';
import { PlayerCard } from './PlayerChip';

interface HotSeatBarProps {
  state: SanitizedGameState;
  activeSeatId: string | null;
  cashHidden?: boolean;
  onSelectSeat: (id: string) => void;
}

function seatNeedsAction(state: SanitizedGameState, playerId: string): boolean {
  if (state.phase === 'AWAITING_CARD_PLAY') {
    return state.currentTurnPlayerId === playerId;
  }
  const a = state.auction;
  if (!a) return false;
  if (a.kind === 'DOUBLE_OFFER') return a.offerTurnPlayerId === playerId;
  if (a.kind === 'OPEN') {
    return a.highestBidderId !== playerId && !a.passedPlayerIds.includes(playerId);
  }
  if (a.kind === 'ONCE_AROUND') {
    return a.turnQueue[a.queueIndex] === playerId;
  }
  if (a.kind === 'HIDDEN') {
    return !a.submittedPlayerIds.includes(playerId);
  }
  if (a.kind === 'FIXED_PRICE') {
    if (a.substep === 'SET_PRICE') return a.auctioneerId === playerId;
    return a.turnQueue[a.queueIndex] === playerId;
  }
  return false;
}

export const HotSeatBar: React.FC<HotSeatBarProps> = ({
  state,
  activeSeatId,
  cashHidden = false,
  onSelectSeat,
}) => {
  const { t } = useI18n();
  return (
    <div className="hotseat-bar" aria-label={t('hotseat.ariaLabel')}>
      <span className="badge badge-accent">{t('hotseat.label')}</span>
      {state.players.map((p) => {
        const needs = seatNeedsAction(state, p.id);
        const active = activeSeatId === p.id;
        return (
          <button
            key={p.id}
            type="button"
            className={`hotseat-btn ${active ? 'active' : ''} ${needs ? 'needs-action' : ''}`}
            onClick={() => onSelectSeat(p.id)}
          >
            {needs ? '* ' : ''}
            <PlayerCard
              joinOrder={p.joinOrder}
              name={p.name}
              bare
              suffix={!cashHidden && p.cash !== null ? `($${p.cash})` : undefined}
            />
          </button>
        );
      })}
    </div>
  );
};
