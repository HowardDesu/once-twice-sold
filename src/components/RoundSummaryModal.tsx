import React from 'react';
import { ARTISTS } from '../shared/constants';
import { SanitizedGameState } from '../shared/types';

interface RoundSummaryModalProps {
  state: SanitizedGameState;
  isHost: boolean;
  canAdvance: boolean;
  onAdvance: () => void;
  onResetToLobby: () => void;
}

export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  state,
  isHost,
  canAdvance,
  onAdvance,
  onResetToLobby,
}) => {
  if (state.phase === 'ROUND_SUMMARY') {
    const summary = state.roundSummaries[state.roundSummaries.length - 1];
    if (!summary) return null;

    return (
      <div className="modal-backdrop">
        <div className="modal-card">
          <div className="panel-header">
            <span>Round {summary.round} Valuation Complete</span>
            <span className="badge badge-ink">
              {summary.endedReason === 'LIMIT_REACHED'
                ? `${state.config.fifthCardLimit}TH CARD HIT`
                : 'HANDS EMPTY'}
            </span>
          </div>

          <div className="market-scroll" style={{ marginBottom: 14 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>Artist</th>
                  <th>Count</th>
                  <th>Round Tile</th>
                  <th>Payout / Card</th>
                </tr>
              </thead>
              <tbody>
                {ARTISTS.map((a) => {
                  const tile = summary.roundTileValues[a.id];
                  const payout = summary.payoutPerCard[a.id];
                  return (
                    <tr key={a.id}>
                      <td>
                        <div className="market-artist-cell">
                          <span className="color-pip" style={{ background: a.accentColor }} />
                          <span>{a.name}</span>
                        </div>
                      </td>
                      <td>{summary.artistCounts[a.id]}</td>
                      <td className={tile > 0 ? 'market-val-active' : ''}>
                        {tile > 0 ? `+$${tile}` : '—'}
                      </td>
                      <td style={{ fontWeight: 800 }}>
                        {payout > 0 ? `$${payout}` : '$0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="panel-header">
            <span>Collector Payouts</span>
          </div>
          <div className="market-scroll" style={{ marginBottom: 16 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>Collector</th>
                  {ARTISTS.map((a) => (
                    <th key={a.id}>{a.shortName}</th>
                  ))}
                  <th>Earned</th>
                  <th>Cash</th>
                </tr>
              </thead>
              <tbody>
                {summary.playerPayouts.map((pp) => (
                  <tr key={pp.playerId}>
                    <td style={{ fontWeight: 800, textAlign: 'left' }}>{pp.playerName}</td>
                    {ARTISTS.map((a) => (
                      <td key={a.id}>{pp.paintingsByArtist[a.id] || '—'}</td>
                    ))}
                    <td style={{ fontWeight: 800 }}>+${pp.earned}</td>
                    <td>{state.config.publicCash || state.round === 4 ? `$${pp.endingCash}` : '•••'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex-row" style={{ justifyContent: 'space-between' }}>
            <span className="muted" style={{ fontSize: 11 }}>
              {summary.round < 4
                ? `Next: Round ${summary.round + 1} (${summary.round === 3 ? 'no new cards dealt' : 'fresh deal'}).`
                : 'Ready to reveal final wealth standings!'}
            </span>
            <button
              type="button"
              className="btn-primary"
              disabled={!canAdvance}
              onClick={onAdvance}
            >
              {summary.round < 4 ? `Start Round ${summary.round + 1}` : 'Show Final Results'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === 'GAME_OVER') {
    const standings = [...state.players].sort((a, b) => (b.cash ?? 0) - (a.cash ?? 0));
    const topCash = standings[0]?.cash ?? 0;

    return (
      <div className="modal-backdrop">
        <div className="modal-card">
          <div className="panel-header">
            <span>Final Gallery Standings</span>
            <span className="badge badge-ink">GAME OVER</span>
          </div>

          <div className="roster-list" style={{ marginBottom: 16 }}>
            {standings.map((p, idx) => {
              const isWinner = (p.cash ?? 0) === topCash;
              return (
                <div
                  key={p.id}
                  className="roster-item"
                  style={isWinner ? { background: '#fef9c3', borderWidth: 2 } : undefined}
                >
                  <div className="flex-row">
                    <span className={`badge ${isWinner ? 'badge-ink' : ''}`}>#{idx + 1}</span>
                    <strong>{p.name}</strong>
                    {isWinner && <span className="badge badge-accent">WINNER</span>}
                    <span className="muted" style={{ fontSize: 11 }}>
                      ({p.totalPaintingsSold} paintings sold)
                    </span>
                  </div>
                  <strong style={{ fontSize: 16 }}>${p.cash ?? 0}</strong>
                </div>
              );
            })}
          </div>

          <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
            {isHost ? (
              <button type="button" className="btn-primary" onClick={onResetToLobby}>
                Return to Lobby
              </button>
            ) : (
              <span className="muted">Waiting for Host to reset gallery.</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
};
