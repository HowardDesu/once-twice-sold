import React, { useState } from 'react';
import { ARTISTS } from '../shared/constants';
import { getCumulativeArtistValue } from '../shared/engine';
import { SanitizedGameState } from '../shared/types';

interface MarketBoardProps {
  state: SanitizedGameState;
}

export const MarketBoard: React.FC<MarketBoardProps> = ({ state }) => {
  const limit = state.config.fifthCardLimit;
  const [collapsed, setCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );

  return (
    <section className="panel" aria-label="Market valuation board">
      <div className="panel-header">
        <span>Market Board // Ties Break Left → Right</span>
        <div className="flex-row" style={{ gap: 6 }}>
          <span className="badge">DECK: {state.deckCount}</span>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
          >
            {collapsed ? '[SHOW TABLE]' : '[HIDE TABLE]'}
          </button>
        </div>
      </div>

      <div className="market-compact-strip" aria-label="Season painting counts">
        {ARTISTS.map((a) => {
          const count = state.roundArtistCounts[a.id];
          const isHot = count >= limit - 1;
          return (
            <span key={a.id} className={`market-compact-pill ${isHot ? 'hot' : ''}`}>
              <span className="color-pip" style={{ background: a.accentColor }} />
              <span>{a.shortName}</span>
              <strong>
                {count}/{limit}
              </strong>
            </span>
          );
        })}
        <span className="market-compact-pill">DECK: {state.deckCount}</span>
      </div>

      {!collapsed && (
        <div className="market-scroll">
          <table className="market-table">
            <thead>
              <tr>
                <th>Metric</th>
                {ARTISTS.map((a) => (
                  <th key={a.id}>
                    <div className="market-artist-cell">
                      <span className="color-pip" style={{ background: a.accentColor }} />
                      <span>{a.shortName}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 9, fontWeight: 400 }}>
                      #{a.boardOrder + 1} · {a.baseCount * state.config.deckMultiplier}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th style={{ textAlign: 'left' }}>S{state.round} COUNT</th>
                {ARTISTS.map((a) => {
                  const count = state.roundArtistCounts[a.id];
                  const isHot = count >= limit - 1;
                  return (
                    <td key={a.id} className={isHot ? 'market-count-hot' : ''}>
                      <strong>
                        {count}/{limit}
                      </strong>
                    </td>
                  );
                })}
              </tr>
              {[0, 1, 2, 3].map((rIdx) => (
                <tr key={rIdx}>
                  <th style={{ textAlign: 'left' }}>S{rIdx + 1}</th>
                  {ARTISTS.map((a) => {
                    const val = state.marketValues[a.id][rIdx];
                    const isCurrentRound = rIdx === state.round - 1;
                    return (
                      <td
                        key={a.id}
                        className={val > 0 ? 'market-val-active' : ''}
                        style={isCurrentRound && val === 0 ? { background: 'var(--current-row-bg, var(--surface-alt))' } : undefined}
                      >
                        {val > 0 ? `$${val}` : '—'}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <th style={{ textAlign: 'left' }}>SUM</th>
                {ARTISTS.map((a) => {
                  const total = getCumulativeArtistValue(state.marketValues, a.id, state.round);
                  return (
                    <td key={a.id} style={{ fontWeight: 800, background: 'var(--surface-alt)' }}>
                      ${total}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
