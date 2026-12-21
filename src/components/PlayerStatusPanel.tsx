import React from 'react';
import { ARTISTS } from '../shared/constants';
import { SanitizedGameState } from '../shared/types';

interface PlayerStatusPanelProps {
  state: SanitizedGameState;
  activeSeatId: string | null;
  hiddenOnMobile?: boolean;
}

export const PlayerStatusPanel: React.FC<PlayerStatusPanelProps> = ({
  state,
  activeSeatId,
  hiddenOnMobile,
}) => {
  return (
    <section
      className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}
      aria-label="Collectors status"
    >
      <div className="panel-header">
        <span>Collectors ({state.players.length})</span>
        <span className="badge">R{state.round}/4</span>
      </div>

      {state.players.map((p) => {
        const isTurn =
          state.phase === 'AWAITING_CARD_PLAY' && state.currentTurnPlayerId === p.id;
        const isAuctioneer =
          state.auction &&
          state.auction.kind !== 'DOUBLE_OFFER' &&
          state.auction.auctioneerId === p.id;
        const isMe = p.id === activeSeatId;

        return (
          <div key={p.id} className={`player-card ${isTurn ? 'active-turn' : ''}`}>
            <div className="player-card-head">
              <div className="flex-row" style={{ gap: 5 }}>
                <span className="badge">#{p.seatIndex + 1}</span>
                <span>{p.name}</span>
                {isMe && <span className="badge badge-ink">VIEW</span>}
                {isTurn && <span className="badge badge-accent">TURN</span>}
                {isAuctioneer && <span className="badge badge-accent">AUCT</span>}
                {!p.connected && <span className="badge badge-alert">OFF</span>}
              </div>
              <span className="badge">
                {p.cash !== null ? `$${p.cash}` : 'HIDDEN'}
              </span>
            </div>

            <div className="flex-row muted" style={{ fontSize: 10, marginBottom: 6 }}>
              <span>HAND: {p.handCount}</span>
              <span>·</span>
              <span>BOUGHT R{state.round}: {p.roundPaintings.length}</span>
              <span>·</span>
              <span>SOLD: {p.totalPaintingsSold}</span>
            </div>

            <div className="player-paintings-row">
              {ARTISTS.map((a) => {
                const count = p.roundPaintings.filter((c) => c.artist === a.id).length;
                if (count === 0) return null;
                return (
                  <span key={a.id} className="badge" style={{ background: '#fff' }}>
                    <span className="color-pip" style={{ background: a.accentColor }} />
                    {a.shortName}: {count}
                  </span>
                );
              })}
              {p.roundPaintings.length === 0 && (
                <span className="muted" style={{ fontSize: 10 }}>
                  No paintings this round.
                </span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
};
