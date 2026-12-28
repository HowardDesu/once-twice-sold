import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { useI18n } from '../i18n/I18nContext';
import { SPRINGS } from '../shared/motion';
import { SanitizedGameState } from '../shared/types';
import { PlayerCard } from './PlayerChip';

interface PlayerStatusPanelProps {
  state: SanitizedGameState;
  activeSeatId: string | null;
  cashHidden?: boolean;
  isHost?: boolean;
  hostPlayerId?: string | null;
  onSetAutoPilot?: (playerId: string, enabled: boolean) => void;
  onTransferHost?: (playerId: string) => void;
  hiddenOnMobile?: boolean;
}

export const PlayerStatusPanel: React.FC<PlayerStatusPanelProps> = ({
  state,
  activeSeatId,
  cashHidden = false,
  isHost,
  hostPlayerId,
  onSetAutoPilot,
  onTransferHost,
  hiddenOnMobile,
}) => {
  const { t } = useI18n();
  const { artists } = useArtists();
  return (
    <section
      className={`panel ${hiddenOnMobile ? 'tab-hidden-mobile' : ''}`}
      aria-label={t('collectors.aria')}
    >
      <div className="panel-header">
        <span>{t('collectors.title', { count: state.players.length })}</span>
        <span className="badge">{t('app.seasonBadge', { round: state.round })}</span>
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
          <motion.div
            key={p.id}
            layout="position"
            animate={{ scale: isTurn ? 1.012 : 1 }}
            transition={{ layout: SPRINGS.snappy, scale: SPRINGS.snappy }}
            className={`player-card ${isTurn ? 'active-turn' : ''}`}
          >
            <div className="player-card-head">
              <div className="flex-row" style={{ gap: 6 }}>
                <PlayerCard joinOrder={p.joinOrder} name={p.name} active={isTurn} />
                {isMe && <span className="badge badge-ink">{t('app.view')}</span>}
                <AnimatePresence initial={false}>
                  {isTurn && (
                    <motion.span
                      key="turn-badge"
                      className="badge badge-accent"
                      initial={{ opacity: 0, scale: 0.72 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.72 }}
                      transition={SPRINGS.snappy}
                    >
                      {t('app.turn')}
                    </motion.span>
                  )}
                  {isAuctioneer && (
                    <motion.span
                      key="auct-badge"
                      className="badge badge-accent"
                      initial={{ opacity: 0, scale: 0.72 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.72 }}
                      transition={SPRINGS.snappy}
                    >
                      {t('app.auct')}
                    </motion.span>
                  )}
                </AnimatePresence>
                {!p.connected && <span className="badge badge-alert">{t('app.off')}</span>}
                {p.autoPilot && <span className="badge badge-accent">{t('app.auto')}</span>}
              </div>
              <div className="flex-row" style={{ gap: 5 }}>
                {isHost &&
                  onTransferHost &&
                  !p.isTestPlayer &&
                  p.connected &&
                  p.id !== hostPlayerId && (
                    <button
                      type="button"
                      className="btn-sm"
                      style={{ minHeight: 26, padding: '2px 7px', fontSize: 10 }}
                      title={t('lobby.makeHostTitle', { name: p.name })}
                      onClick={() => {
                        if (
                          window.confirm(
                            t('lobby.confirmTransferHost', {
                              joinOrder: p.joinOrder,
                              name: p.name,
                            })
                          )
                        ) {
                          onTransferHost(p.id);
                        }
                      }}
                    >
                      {t('lobby.makeHost')}
                    </button>
                  )}
                {isHost && onSetAutoPilot && !p.isTestPlayer && (!p.connected || p.autoPilot) && (
                  <button
                    type="button"
                    className="btn-sm"
                    style={{ minHeight: 26, padding: '2px 7px', fontSize: 10 }}
                    onClick={() => onSetAutoPilot(p.id, !p.autoPilot)}
                  >
                    {p.autoPilot ? t('collectors.release') : t('collectors.takeOver')}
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
                <div className="collector-stat-label">{t('collectors.hand')}</div>
              </div>
              <div className="collector-stat-box">
                <div className="collector-stat-val">{p.roundPaintings.length}</div>
                <div className="collector-stat-label">{t('collectors.bought')}</div>
              </div>
              <div className="collector-stat-box">
                <div className="collector-stat-val">{p.totalPaintingsSold}</div>
                <div className="collector-stat-label">{t('collectors.sold')}</div>
              </div>
            </div>

            <div className="collector-art-list">
              <AnimatePresence initial={false}>
                {artists.map((a) => {
                  const count = p.roundPaintings.filter((c) => c.artist === a.id).length;
                  if (count === 0) return null;
                  return (
                    <motion.span
                      key={a.id}
                      layout="position"
                      className="collector-art-chip"
                      style={{ borderLeftColor: a.accentColor }}
                      initial={{ opacity: 0, scale: 0.72, y: 4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.72 }}
                      transition={SPRINGS.gavel}
                    >
                      <span className="color-pip" style={{ background: a.accentColor }} />
                      <span>{a.name}</span>
                      <motion.span
                        key={count}
                        className="collector-art-count"
                        style={{ display: 'inline-block' }}
                        initial={{ scale: 1.5, opacity: 0.7 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={SPRINGS.gavel}
                      >
                        ×{count}
                      </motion.span>
                    </motion.span>
                  );
                })}
              </AnimatePresence>
              {p.roundPaintings.length === 0 && (
                <span className="muted" style={{ fontSize: 11 }}>
                  {t('collectors.noneBought')}
                </span>
              )}
            </div>
          </motion.div>
        );
      })}
    </section>
  );
};
