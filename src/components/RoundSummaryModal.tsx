import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ARTISTS, ARTIST_MAP } from '../shared/constants';
import { computeGameAwards, formatShareableRecap } from '../shared/gameAwards';
import { SanitizedGameState } from '../shared/types';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { TimerBar } from './TimerBar';

interface RoundSummaryModalProps {
  state: SanitizedGameState;
  isHost: boolean;
  canAdvance?: boolean;
  onAdvance: () => void;
  onTogglePause?: () => void;
  onRematch?: () => void;
  onResetToLobby: () => void;
}

export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  state,
  isHost,
  onAdvance,
  onTogglePause,
  onRematch,
  onResetToLobby,
}) => {
  const { locale, t } = useI18n();
  const [copiedRecap, setCopiedRecap] = React.useState(false);
  const copyTimerRef = React.useRef<number | null>(null);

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
      <div className="modal-backdrop">
        <div className="modal-card">
          <div className="season-end-hero">
            <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="badge badge-ink">{t('summary.seasonComplete', { round: summary.round })}</span>
              <span className="badge badge-alert">{endReasonText}</span>
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900, letterSpacing: '0.06em' }}>
              {t('summary.endOfSeason', { round: summary.round })}
            </h2>
            <div className="status-pills">
              {summary.rankings.length === 0 ? (
                <span className="badge">{t('summary.noArtistsRanked')}</span>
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
            {state.unauctionedRoundEndCards.length > 0 && (
              <div className="cliffhanger-strip" aria-label={t('summary.unauctionedAria')}>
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
                  <span className="badge badge-alert">{t('summary.notAuctioned')}</span>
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
              </div>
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
            <span>{t('summary.collectorPayouts')}</span>
          </div>
          <div className="market-scroll" style={{ marginBottom: 16 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>{t('summary.colCollector')}</th>
                  {ARTISTS.map((a) => (
                    <th key={a.id}>{a.shortName}</th>
                  ))}
                  <th>{t('summary.colReceived')}</th>
                  <th>{t('summary.colCash')}</th>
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
                      <td>
                        {state.config.publicCash && pp.endingCash !== null
                          ? `$${pp.endingCash}`
                          : '•••'}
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
        </div>
      </div>
    );
  }

  if (state.phase === 'GAME_OVER') {
    const standings = [...state.players].sort((a, b) => (b.cash ?? 0) - (a.cash ?? 0));
    const topCash = standings[0]?.cash ?? 0;
    const awards = computeGameAwards(state, locale);
    const recapText = formatShareableRecap(state, awards, locale);

    return (
      <div className="modal-backdrop">
        <div className="modal-card">
          <div className="panel-header">
            <span>{t('summary.finalStandings')}</span>
            <span className="badge badge-ink">{t('summary.gameOver')}</span>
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
                    {isWinner && <span className="badge badge-accent">{t('summary.winner')}</span>}
                    <span className="muted" style={{ fontSize: 11 }}>
                      {t('summary.paintingsSold', { count: p.totalPaintingsSold })}
                    </span>
                  </div>
                  <strong style={{ fontSize: 16 }}>${p.cash ?? 0}</strong>
                </div>
              );
            })}
          </div>

          {awards.length > 0 && (
            <section className="awards-section" aria-label={t('summary.awardsAria')}>
              <div className="panel-header">
                <span>{t('summary.tableAwards')}</span>
              </div>
              <div className="awards-grid">
                {awards.map((award) => (
                  <div key={award.id} className="award-card">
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
                  </div>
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
        </div>
      </div>
    );
  }

  return null;
};
