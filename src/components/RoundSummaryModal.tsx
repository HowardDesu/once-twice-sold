import React from 'react';
import { ARTISTS, ARTIST_MAP } from '../shared/constants';
import { SanitizedGameState } from '../shared/types';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { TimerBar } from './TimerBar';

interface RoundSummaryModalProps {
  state: SanitizedGameState;
  isHost: boolean;
  canAdvance?: boolean;
  onAdvance: () => void;
  onResetToLobby: () => void;
}

export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  state,
  isHost,
  onAdvance,
  onResetToLobby,
}) => {
  if (state.phase === 'ROUND_SUMMARY') {
    const summary = state.roundSummaries[state.roundSummaries.length - 1];
    if (!summary) return null;

    const endReasonText =
      summary.endedReason === 'LIMIT_REACHED'
        ? `${state.config.fifthCardLimit}TH CARD HIT`
        : 'HANDS EMPTY';

    return (
      <div className="modal-backdrop">
        <div className="modal-card">
          <div className="season-end-hero">
            <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="badge badge-ink">SEASON {summary.round}/4 COMPLETE</span>
              <span className="badge badge-alert">{endReasonText}</span>
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900, letterSpacing: '0.06em' }}>
              END OF SEASON {summary.round}!
            </h2>
            <div className="status-pills">
              {summary.rankings.length === 0 ? (
                <span className="badge">NO ARTISTS RANKED</span>
              ) : (
                summary.rankings.map((artistId, idx) => {
                  const artist = ARTIST_MAP[artistId];
                  const tileVal = summary.roundTileValues[artistId];
                  return (
                    <span
                      key={artistId}
                      className="badge"
                      style={{ borderLeft: `4px solid ${artist.accentColor}` }}
                    >
                      #{idx + 1} {artist.name} (+${tileVal})
                    </span>
                  );
                })
              )}
            </div>
          </div>

          <div className="market-scroll" style={{ marginBottom: 14 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>Artist</th>
                  <th>Count</th>
                  <th>Season Tile</th>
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
                {summary.playerPayouts.map((pp) => {
                  const player = state.players.find((p) => p.id === pp.playerId);
                  return (
                    <tr key={pp.playerId}>
                      <td style={{ fontWeight: 800, textAlign: 'left' }}>
                        {player ? (
                          <PlayerSup joinOrder={player.joinOrder} name={player.name} />
                        ) : (
                          pp.playerName
                        )}
                      </td>
                      {ARTISTS.map((a) => (
                        <td key={a.id}>{pp.paintingsByArtist[a.id] || '—'}</td>
                      ))}
                      <td style={{ fontWeight: 800 }}>+${pp.earned}</td>
                      <td>{state.config.publicCash || state.round === 4 ? `$${pp.endingCash}` : '•••'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {state.activeTimer?.kind === 'SEASON_SUMMARY' && (
            <div style={{ marginBottom: 12 }}>
              <TimerBar
                timer={state.activeTimer}
                labelOverride={
                  summary.round < 4
                    ? `AUTO-STARTING SEASON ${summary.round + 1} IN`
                    : 'REVEALING FINAL RESULTS IN'
                }
                compact
              />
            </div>
          )}

          <div className="flex-row" style={{ justifyContent: 'space-between' }}>
            <span className="muted" style={{ fontSize: 11 }}>
              {!isHost
                ? summary.round < 4
                  ? `WAITING FOR HOST TO START SEASON ${summary.round + 1}`
                  : 'WAITING FOR HOST TO REVEAL RESULTS'
                : summary.round < 4
                  ? `Next: Season ${summary.round + 1} (${summary.round === 3 ? 'no new cards dealt' : 'fresh deal'}).`
                  : 'Ready to reveal final wealth standings!'}
            </span>
            <button
              type="button"
              className="btn-primary"
              disabled={!isHost}
              onClick={onAdvance}
            >
              {summary.round < 4 ? `Start Season ${summary.round + 1}` : 'Show Final Results'}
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
            {standings.map((p) => {
              const isWinner = (p.cash ?? 0) === topCash;
              return (
                <div
                  key={p.id}
                  className="roster-item"
                  style={isWinner ? { background: 'var(--surface-butter)', borderWidth: 2 } : undefined}
                >
                  <div className="flex-row">
                    <PlayerCard joinOrder={p.joinOrder} name={p.name} active={isWinner} />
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
