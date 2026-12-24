import React from 'react';
import { ARTISTS } from '../shared/constants';
import { SanitizedGameState } from '../shared/types';
import { PlayerCard } from './PlayerChip';

interface PlayerStatusPanelProps {
  state: SanitizedGameState;
  activeSeatId: string | null;
  cashHidden?: boolean;
  isHost?: boolean;
  onSetAutoPilot?: (playerId: string, enabled: boolean) => void;
  hiddenOnMobile?: boolean;
}

export const PlayerStatusPanel: React.FC<PlayerStatusPanelProps> = ({
  state,
  activeSeatId,
  cashHidden = false,
  isHost,
  onSetAutoPilot,
  hiddenOnMobile,
}) => {
  return (
    <section
      className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}
      aria-label="Collectors status"
    >
      <div className="panel-header">
        <span>Collectors ({state.players.length})</span>
        <span className="badge">S{state.round}/4</span>
      </div>

      {state.players.map((p) => {
        const isTurn =
          state.phase === 'AWAITING_CARD_PLAY' && state.currentTurnPlayerId === p.id;
        const isAuctioneer =
          state.auction &&
          state.auction.kind !== 'DOUBLE_OFFER' &&
          state.auction.auctioneerId === p.id;
        const isMe = p.id === activeSeatId;
        const showBalance =
          isMe || state.phase === 'GAME_OVER' || Boolean(state.config.publicCash);

        return (
          <div key={p.id} className={`player-card ${isTurn ? 'active-turn' : ''}`}>
            <div className="player-card-head">
              <div className="flex-row" style={{ gap: 6 }}>
                <PlayerCard joinOrder={p.joinOrder} name={p.name} active={isTurn} />
                {isMe && <span className="badge badge-ink">VIEW</span>}
                {isTurn && <span className="badge badge-accent">TURN</span>}
                {isAuctioneer && <span className="badge badge-accent">AUCT</span>}
                {!p.connected && <span className="badge badge-alert">OFF</span>}
                {p.autoPilot && <span className="badge badge-accent">AUTO</span>}
              </div>
              <div className="flex-row" style={{ gap: 5 }}>
                {isHost && onSetAutoPilot && !p.isTestPlayer && (!p.connected || p.autoPilot) && (
                  <button
                    type="button"
                    className="btn-sm"
                    style={{ minHeight: 26, padding: '2px 7px', fontSize: 10 }}
                    onClick={() => onSetAutoPilot(p.id, !p.autoPilot)}
                  >
                    {p.autoPilot ? 'Release' : 'Take Over'}
                  </button>
                )}
                {showBalance && p.cash !== null && (
                  <span className="badge collector-cash">
                    {isMe && cashHidden ? '$•••' : `$${p.cash}`}
                  </span>
                )}
              </div>
            </div>

            <div className="collector-stats-grid">
              <div className="collector-stat-box">
                <div className="collector-stat-val">{p.handCount}</div>
                <div className="collector-stat-label">HAND</div>
              </div>
              <div className="collector-stat-box">
                <div className="collector-stat-val">{p.roundPaintings.length}</div>
                <div className="collector-stat-label">BOUGHT</div>
              </div>
              <div className="collector-stat-box">
                <div className="collector-stat-val">{p.totalPaintingsSold}</div>
                <div className="collector-stat-label">SOLD</div>
              </div>
            </div>

            <div className="collector-art-list">
              {ARTISTS.map((a) => {
                const count = p.roundPaintings.filter((c) => c.artist === a.id).length;
                if (count === 0) return null;
                return (
                  <span
                    key={a.id}
                    className="collector-art-chip"
                    style={{ borderLeftColor: a.accentColor }}
                  >
                    <span className="color-pip" style={{ background: a.accentColor }} />
                    <span>{a.name}</span>
                    <span className="collector-art-count">×{count}</span>
                  </span>
                );
              })}
              {p.roundPaintings.length === 0 && (
                <span className="muted" style={{ fontSize: 11 }}>
                  None bought this season.
                </span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
};
