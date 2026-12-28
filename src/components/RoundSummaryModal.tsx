import React from 'react';
import { motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { useI18n } from '../i18n/I18nContext';
import { computeGameAwards, formatShareableRecap } from '../shared/gameAwards';
import { MODAL_POP, SPRINGS, fireGameOverConfetti, prefersReducedMotion } from '../shared/motion';
import { SanitizedGameState } from '../shared/types';
import { HeroAnimationSlot } from './HeroAnimationSlot';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { TimerBar } from './TimerBar';

const AnimatedCashRollup: React.FC<{ value: number; prefix?: string; delayMs?: number }> = ({
  value,
  prefix = '',
  delayMs = 0,
}) => {
  const [display, setDisplay] = React.useState<number>(() =>
    prefersReducedMotion() || value === 0 ? value : 0
  );

  React.useEffect(() => {
    if (prefersReducedMotion() || value === 0) {
      setDisplay(value);
      return;
    }

    let rafId: number | null = null;
    let startTime: number | null = null;
    const duration = 680;
    const timeoutId = window.setTimeout(() => {
      const tick = (now: number) => {
        if (startTime === null) startTime = now;
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        setDisplay(Math.round(value * eased));
        if (t < 1) {
          rafId = window.requestAnimationFrame(tick);
        }
      };
      rafId = window.requestAnimationFrame(tick);
    }, delayMs);

    return () => {
      window.clearTimeout(timeoutId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [value, delayMs]);

  return (
    <>
      {prefix}
      {display}
    </>
  );
};

interface RoundSummaryModalProps {
  state: SanitizedGameState;
  isHost: boolean;
  canAdvance?: boolean;
  prefer3D?: boolean;
  onAdvance: () => void;
  onTogglePause?: () => void;
  onRematch?: () => void;
  onResetToLobby: () => void;
}

export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  state,
  isHost,
  prefer3D = false,
  onAdvance,
  onTogglePause,
  onRematch,
  onResetToLobby,
}) => {
  const { locale, t } = useI18n();
  const { artists, artistMap } = useArtists();
  const [copiedRecap, setCopiedRecap] = React.useState(false);
  const copyTimerRef = React.useRef<number | null>(null);
  const prevPhaseRef = React.useRef<SanitizedGameState['phase'] | null>(null);

  React.useEffect(() => {
    if (prevPhaseRef.current === null) {
      prevPhaseRef.current = state.phase;
      return;
    }
    if (state.phase === 'GAME_OVER' && prevPhaseRef.current !== 'GAME_OVER') {
      fireGameOverConfetti();
    }
    prevPhaseRef.current = state.phase;
  }, [state.phase]);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyRecap = async (text: string) => {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (copied) {
      setCopiedRecap(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedRecap(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  if (state.phase === 'ROUND_SUMMARY') {
    // Let SEASON_END_TRIGGER / SEASON_END beats finish playing before covering the table.
    if (state.activeTimer?.kind === 'BEAT') return null;

    const summary = state.roundSummaries[state.roundSummaries.length - 1];
    if (!summary) return null;

    const endReasonText =
      summary.endedReason === 'LIMIT_REACHED'
        ? t('summary.limitHit', { limit: state.config.fifthCardLimit })
        : t('summary.handsEmpty');
    const endedByPlayer = state.lastRoundEndedByPlayerId
      ? state.players.find((p) => p.id === state.lastRoundEndedByPlayerId)
      : undefined;

    return (
      <motion.div
        className="modal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        <motion.div
          className="modal-card"
          variants={MODAL_POP}
          initial="hidden"
          animate="visible"
        >
          <div className="season-end-hero">
            <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="badge badge-ink">{t('summary.seasonComplete', { round: summary.round })}</span>
              <span className="badge badge-alert">{endReasonText}</span>
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900, letterSpacing: '0.06em' }}>
              {t('summary.endOfSeason', { round: summary.round })}
            </h2>
            <div className="status-pills" style={{ perspective: 600 }}>
              {summary.rankings.length === 0 ? (
                <span className="badge">{t('summary.noArtistsRanked')}</span>
              ) : (
                summary.rankings.map((artistId, idx) => {
                  const artist = artistMap[artistId];
                  const tileVal = summary.roundTileValues[artistId];
                  return (
                    <motion.span
                      key={artistId}
                      className="badge"
                      style={{ borderLeft: `4px solid ${artist.accentColor}` }}
                      initial={{ opacity: 0, rotateY: -90, scale: 0.85 }}
                      animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                      transition={{ ...SPRINGS.snappy, delay: 0.08 + idx * 0.12 }}
                    >
                      #{idx + 1} {artist.name} (+${tileVal})
                    </motion.span>
                  );
                })
              )}
            </div>
            {state.unauctionedRoundEndCards.length > 0 && (
              <motion.div
                className="cliffhanger-strip"
                aria-label={t('summary.unauctionedAria')}
                initial={{ opacity: 0, y: -14, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ ...SPRINGS.gavel, delay: 0.28 }}
              >
                <div className="cliffhanger-cards">
                  {state.unauctionedRoundEndCards.map((c) => (
                    <PaintingCard
                      key={c.id}
                      card={c}
                      size="compact"
                      badgeText={t('summary.notAuctioned')}
                    />
                  ))}
                </div>
                <div className="cliffhanger-copy">
                  <motion.span
                    className="badge badge-alert"
                    initial={{ scale: 1.3, rotate: -6, opacity: 0 }}
                    animate={{ scale: 1, rotate: 0, opacity: 1 }}
                    transition={{ ...SPRINGS.gavel, delay: 0.36 }}
                    style={{ display: 'inline-block' }}
                  >
                    {t('summary.notAuctioned')}
                  </motion.span>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    {endedByPlayer ? (
                      <>
                        <PlayerSup
                          joinOrder={endedByPlayer.joinOrder}
                          name={endedByPlayer.name}
                        />{' '}
                        {t('summary.triggeredEnd')}{' '}
                      </>
                    ) : null}
                    {state.unauctionedRoundEndCards.length > 1
                      ? t('summary.notSoldPlural')
                      : t('summary.notSoldSingle')}
                  </div>
                </div>
              </motion.div>
            )}
          </div>

          <div className="market-scroll" style={{ marginBottom: 14 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>{t('summary.colArtist')}</th>
                  <th>{t('summary.colCount')}</th>
                  <th>{t('summary.colSeasonTile')}</th>
                  <th>{t('summary.colPayoutCard')}</th>
                </tr>
              </thead>
              <tbody>
                {artists.map((a) => {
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
            <span>{t('summary.collectorPayouts')}</span>
          </div>
          <div className="market-scroll" style={{ marginBottom: 16 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>{t('summary.colCollector')}</th>
                  {artists.map((a) => (
                    <th key={a.id}>{a.shortName}</th>
                  ))}
                  <th>{t('summary.colReceived')}</th>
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
                      {artists.map((a) => (
                        <td key={a.id}>{pp.paintingsByArtist[a.id] || '—'}</td>
                      ))}
                      <td style={{ fontWeight: 800 }}>
                        <AnimatedCashRollup value={pp.earned} prefix="+$" delayMs={180} />
                      </td>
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
                    ? t('summary.autoStartingNext', { round: summary.round + 1 })
                    : t('summary.autoRevealingFinal')
                }
                compact
              />
            </div>
          )}

          <div className="flex-row" style={{ justifyContent: 'space-between' }}>
            <span className="muted" style={{ fontSize: 11 }}>
              {!isHost
                ? summary.round < 4
                  ? t('summary.waitingHostNext', { round: summary.round + 1 })
                  : t('summary.waitingHostReveal')
                : summary.round < 4
                  ? t('summary.nextSeasonNote', {
                      round: summary.round + 1,
                      dealNote: summary.round === 3 ? t('summary.dealNone') : t('summary.dealFresh'),
                    })
                  : t('summary.readyReveal')}
            </span>
            <div className="flex-row" style={{ gap: 8 }}>
              {isHost && state.activeTimer?.kind === 'SEASON_SUMMARY' && onTogglePause && (
                <button
                  type="button"
                  className={state.activeTimer.paused ? 'btn-primary' : ''}
                  onClick={onTogglePause}
                >
                  {state.activeTimer.paused ? t('app.resume') : t('app.pause')}
                </button>
              )}
              <button
                type="button"
                className="btn-primary"
                disabled={!isHost}
                onClick={onAdvance}
              >
                {summary.round < 4
                  ? t('summary.startNextSeason', { round: summary.round + 1 })
                  : t('summary.showFinalResults')}
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  if (state.phase === 'GAME_OVER') {
    const standings = [...state.players].sort((a, b) => (b.cash ?? 0) - (a.cash ?? 0));
    const topCash = standings[0]?.cash ?? 0;
    const awards = computeGameAwards(state, locale);
    const recapText = formatShareableRecap(state, awards, locale);

    return (
      <motion.div
        className="modal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        <motion.div
          className="modal-card"
          variants={MODAL_POP}
          initial="hidden"
          animate="visible"
        >
          <div className="gameover-trophy-stage">
            <HeroAnimationSlot
              slotId="WINNER_TROPHY"
              prefer3D={prefer3D}
              loop
              width={prefer3D ? 164 : 116}
              height={prefer3D ? 164 : 116}
              fallback={
                <span className="gameover-trophy-fallback" aria-hidden="true">
                  🏆
                </span>
              }
            />
          </div>
          <div className="panel-header">
            <span>{t('summary.finalStandings')}</span>
            <span className="badge badge-ink">{t('summary.gameOver')}</span>
          </div>

          <div className="roster-list" style={{ marginBottom: 16 }}>
            {standings.map((p, idx) => {
              const isWinner = (p.cash ?? 0) === topCash;
              return (
                <motion.div
                  key={p.id}
                  className="roster-item"
                  style={isWinner ? { background: 'var(--surface-butter)', borderWidth: 2 } : undefined}
                  initial={{ opacity: 0, y: isWinner ? -12 : 12, scale: isWinner ? 0.92 : 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: isWinner ? 1.01 : 1 }}
                  transition={{ ...SPRINGS.snappy, delay: idx * 0.08 }}
                >
                  <div className="flex-row">
                    <PlayerCard joinOrder={p.joinOrder} name={p.name} active={isWinner} />
                    {isWinner && <span className="badge badge-accent">{t('summary.winner')}</span>}
                    <span className="muted" style={{ fontSize: 11 }}>
                      {t('summary.paintingsSold', { count: p.totalPaintingsSold })}
                    </span>
                  </div>
                  <strong style={{ fontSize: 16 }}>
                    <AnimatedCashRollup value={p.cash ?? 0} prefix="$" delayMs={idx * 80} />
                  </strong>
                </motion.div>
              );
            })}
          </div>

          {awards.length > 0 && (
            <section className="awards-section" aria-label={t('summary.awardsAria')}>
              <div className="panel-header">
                <span>{t('summary.tableAwards')}</span>
              </div>
              <div className="awards-grid">
                {awards.map((award, idx) => (
                  <motion.div
                    key={award.id}
                    className="award-card"
                    initial={{ opacity: 0, y: 12, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ ...SPRINGS.snappy, delay: 0.18 + idx * 0.08 }}
                  >
                    <div className="award-icon" aria-hidden="true">
                      {award.icon}
                    </div>
                    <div className="award-body">
                      <div className="award-title">{award.title}</div>
                      <div className="award-winner-row">
                        <PlayerSup joinOrder={award.joinOrder} name={award.playerName} />
                        <span className="award-stat">{award.stat}</span>
                      </div>
                      <div className="award-detail">{award.detail}</div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </section>
          )}

          <div className="flex-row" style={{ justifyContent: 'space-between', gap: 8 }}>
            <button type="button" onClick={() => void handleCopyRecap(recapText)}>
              {copiedRecap ? t('summary.copiedRecap') : t('summary.copyRecap')}
            </button>
            <div className="flex-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              {isHost ? (
                <>
                  <button type="button" onClick={onResetToLobby}>
                    {t('summary.returnToLobby')}
                  </button>
                  {onRematch && (
                    <button type="button" className="btn-primary" onClick={onRematch}>
                      {t('summary.rematch')}
                    </button>
                  )}
                </>
              ) : (
                <span className="muted">{t('summary.waitingHostReset')}</span>
              )}
            </div>
          </div>
        </motion.div>
      </motion.div>
    );
  }

  return null;
};
