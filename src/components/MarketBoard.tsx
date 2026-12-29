import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { useI18n } from '../i18n/I18nContext';
import { getCumulativeArtistValue } from '../shared/engine';
import { EASE_OUT_EXPO, SPRINGS } from '../shared/motion';
import { SanitizedGameState } from '../shared/types';

interface MarketBoardProps {
  state: SanitizedGameState;
  defaultExpanded?: boolean;
}

export const MarketBoard: React.FC<MarketBoardProps> = ({ state, defaultExpanded }) => {
  const { t } = useI18n();
  const { artists } = useArtists();
  const limit = state.config.fifthCardLimit;
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    defaultExpanded ? false : typeof window !== 'undefined' && window.innerWidth < 768
  );

  return (
    <section className="panel" aria-label={t('market.aria')}>
      <div className="panel-header">
        <span>{t('market.title')}</span>
        <div className="flex-row" style={{ gap: 6 }}>
          <span className="badge">{t('market.deckCount', { count: state.deckCount })}</span>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
          >
            {collapsed ? t('market.showTable') : t('market.hideTable')}
          </button>
        </div>
      </div>

      <div className="market-compact-strip" aria-label={t('market.countsAria')}>
        {artists.map((a) => {
          const count = state.roundArtistCounts[a.id];
          const isHot = count >= limit - 1;
          return (
            <span
              key={a.id}
              className={`market-compact-pill ${isHot ? 'hot anim-market-hot' : ''}`}
            >
              <span className="color-pip" style={{ background: a.accentColor }} />
              <span>{a.shortName}</span>
              <motion.strong
                key={count}
                style={{ display: 'inline-block' }}
                initial={count > 0 ? { scale: 1.45, opacity: 0.7 } : false}
                animate={{ scale: 1, opacity: 1 }}
                transition={SPRINGS.snappy}
              >
                {count}/{limit}
              </motion.strong>
            </span>
          );
        })}
        <span className="market-compact-pill">{t('market.deckCount', { count: state.deckCount })}</span>
      </div>

      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            key="market-table-scroll"
            className="market-scroll"
            style={{ transformOrigin: 'top' }}
            initial={{ opacity: 0, y: -8, scaleY: 0.96 }}
            animate={{ opacity: 1, y: 0, scaleY: 1 }}
            exit={{ opacity: 0, y: -6, scaleY: 0.96 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
          >
            <table className="market-table">
              <thead>
                <tr>
                  <th>{t('market.metric')}</th>
                  {artists.map((a) => (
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
                  <th style={{ textAlign: 'left' }}>{t('market.seasonCount', { round: state.round })}</th>
                  {artists.map((a) => {
                    const count = state.roundArtistCounts[a.id];
                    const isHot = count >= limit - 1;
                    return (
                      <td key={a.id} className={isHot ? 'market-count-hot anim-market-hot' : ''}>
                        <motion.strong
                          key={count}
                          style={{ display: 'inline-block' }}
                          initial={count > 0 ? { scale: 1.45, opacity: 0.7 } : false}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={SPRINGS.snappy}
                        >
                          {count}/{limit}
                        </motion.strong>
                      </td>
                    );
                  })}
                </tr>
                {[0, 1, 2, 3].map((rIdx) => (
                  <tr key={rIdx}>
                    <th style={{ textAlign: 'left' }}>{t('app.seasonShort', { round: rIdx + 1 })}</th>
                    {artists.map((a) => {
                      const val = state.marketValues[a.id][rIdx];
                      const isCurrentRound = rIdx === state.round - 1;
                      return (
                        <td
                          key={a.id}
                          className={val > 0 ? 'market-val-active' : ''}
                          style={isCurrentRound && val === 0 ? { background: 'var(--current-row-bg, var(--surface-alt))' } : undefined}
                        >
                          {val > 0 ? (
                            <motion.span
                              key={val}
                              style={{ display: 'inline-block', transformPerspective: 240 }}
                              initial={{ opacity: 0, scale: 0.65, rotateX: -75 }}
                              animate={{ opacity: 1, scale: 1, rotateX: 0 }}
                              transition={SPRINGS.gavel}
                            >
                              ${val}
                            </motion.span>
                          ) : (
                            '—'
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <th style={{ textAlign: 'left' }}>{t('market.sum')}</th>
                  {artists.map((a) => {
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
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
