import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo, getLocalizedSfxModeLabel, getLocalizedSfxModeTitle } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { BANNER_SLIDE, SPRINGS } from '../shared/motion';
import { ActionPrompt } from '../shared/prompts';
import { SfxMode } from '../shared/sfxCues';
import { GameAction, RoomMeta, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { ViewMode } from '../shared/viewMode';
import { unlockAudio } from '../hooks/useChime';
import { UiThemeId } from '../hooks/useUiTheme';
import { ActionPromptBanner } from './ActionPromptBanner';
import { AuctionArena } from './AuctionArena';
import { HandPanel } from './HandPanel';
import { HistoryLogPanel } from './HistoryLogPanel';
import { HotSeatBar } from './HotSeatBar';
import { LanguagePicker } from './LanguagePicker';
import { MarketBoard } from './MarketBoard';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { PlayerStatusPanel } from './PlayerStatusPanel';
import { ThemePicker } from './ThemePicker';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface PhoneControllerViewProps {
  state: SanitizedGameState;
  room: RoomMeta;
  roomCode?: string | null;
  activePlayer: SanitizedPlayerState | undefined;
  viewerPlayerId: string | null;
  prompt: ActionPrompt;
  connected: boolean;
  isHost: boolean;
  cashHidden: boolean;
  onToggleCashHidden: () => void;
  sfxMode: SfxMode;
  onCycleSfxMode: () => void;
  theme: UiThemeId;
  onSelectTheme: (theme: UiThemeId) => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onOpenRules: () => void;
  onOpenSoundboard: () => void;
  onSkipTimer: () => void;
  onTogglePause: () => void;
  onUndo: () => void;
  onResetToLobby: () => void;
  onSelectSeat: (id: string) => void;
  showHotSeatBar: boolean;
  activeSeatId: string | null;
  onAction: (action: GameAction) => void;
}

export const PhoneControllerView: React.FC<PhoneControllerViewProps> = ({
  state,
  activePlayer,
  viewerPlayerId,
  prompt,
  connected,
  isHost,
  room,
  roomCode,
  cashHidden,
  onToggleCashHidden,
  sfxMode,
  onCycleSfxMode,
  theme,
  onSelectTheme,
  viewMode,
  onChangeViewMode,
  onOpenRules,
  onOpenSoundboard,
  onSkipTimer,
  onTogglePause,
  onUndo,
  onResetToLobby,
  onSelectSeat,
  showHotSeatBar,
  activeSeatId,
  onAction,
}) => {
  const { locale, t } = useI18n();
  const { artists, artistMap } = useArtists();
  const [activeDrawer, setActiveDrawer] = useState<'MARKET' | 'LOG' | 'TABLE' | null>(null);

  const toggleDrawer = (tab: 'MARKET' | 'LOG' | 'TABLE') => {
    setActiveDrawer((cur) => (cur === tab ? null : tab));
  };

  const mySeasonCounts = activePlayer
    ? artists
        .map((a) => ({
          artist: a,
          count: activePlayer.roundPaintings.filter((c) => c.artist === a.id).length,
        }))
        .filter((x) => x.count > 0)
    : [];

  const isShowingSaleResult = Boolean(
    state.activeTimer?.kind === 'BEAT' &&
      state.announcement?.kind === 'BID_WINNER' &&
      state.lastAuctionResult &&
      state.lastAuctionResult.lotCards.length > 0
  );

  const hasLockedBlindBid = Boolean(
    state.auction?.kind === 'HIDDEN' &&
      activePlayer &&
      state.auction.submittedPlayerIds.includes(activePlayer.id)
  );

  const isSeatedOpenAuction = Boolean(state.auction?.kind === 'OPEN' && activePlayer);
  const showAuctionControls =
    isShowingSaleResult ||
    (state.auction !== null &&
      (prompt.canViewerAct || hasLockedBlindBid || isSeatedOpenAuction));

  const activeArtist =
    state.auction && state.auction.kind !== 'DOUBLE_OFFER'
      ? artistMap[state.auction.lotCards[0].artist]
      : state.auction?.kind === 'DOUBLE_OFFER'
        ? artistMap[state.auction.firstCard.artist]
        : null;

  return (
    <div className="controller-shell">
      <header className="top-bar controller-topbar">
        <div className="top-bar-group">
          <span className="badge badge-ink">{t('app.seasonBadge', { round: state.round })}</span>
          {roomCode && (
            <span className="badge badge-accent">{t('app.roomBadge', { code: roomCode })}</span>
          )}
          {!connected && <span className="badge badge-alert">{t('app.reconnecting')}</span>}
          {activePlayer && (
            <motion.button
              type="button"
              className="cash-pill"
              onClick={onToggleCashHidden}
              title={t('app.hideCashTitleShort')}
              whileTap={{ scale: 0.95 }}
              transition={SPRINGS.snappy}
            >
              <PlayerCard joinOrder={activePlayer.joinOrder} name={activePlayer.name} bare />
              <span>:</span>
              <span>
                {cashHidden ? '$•••' : activePlayer.cash !== null ? `$${activePlayer.cash}` : '—'}
              </span>
            </motion.button>
          )}
        </div>

        <div className="top-bar-group controller-topbar-actions">
          <ViewModeSwitcher viewMode={viewMode} onChange={onChangeViewMode} compact />
          <button
            type="button"
            className="btn-sm"
            onClick={onCycleSfxMode}
            aria-pressed={sfxMode !== 'OFF'}
            title={getLocalizedSfxModeTitle(sfxMode, locale)}
          >
            {getLocalizedSfxModeLabel(sfxMode, locale)}
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => {
              unlockAudio();
              onOpenSoundboard();
            }}
            title={t('app.openSoundboardTitle')}
          >
            🔊
          </button>
          <button type="button" className="btn-sm" onClick={onOpenRules} title={t('app.rules')}>
            📖
          </button>
          <LanguagePicker compact />
          <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
          {isHost && room.canUndo && (
            <button type="button" className="btn-sm" onClick={onUndo}>
              {t('app.undo')}
            </button>
          )}
          {isHost && state.activeTimer && !state.activeTimer.manualOnly && (
            <button
              type="button"
              className={`btn-sm ${state.activeTimer.paused ? 'btn-primary' : ''}`}
              onClick={onTogglePause}
            >
              {state.activeTimer.paused ? t('app.resume') : t('app.pause')}
            </button>
          )}
          {isHost && (
            <button
              type="button"
              className="btn-sm"
              onClick={() => {
                if (window.confirm(t('app.confirmLobby'))) {
                  onResetToLobby();
                }
              }}
            >
              {t('app.lobby')}
            </button>
          )}
        </div>
      </header>

      {showHotSeatBar && (
        <HotSeatBar
          state={state}
          activeSeatId={activeSeatId}
          cashHidden={cashHidden}
          onSelectSeat={onSelectSeat}
        />
      )}

      <main className="controller-main">
        <ActionPromptBanner
          prompt={prompt}
          players={state.players}
          announcement={state.announcement}
          activeTimer={state.activeTimer}
          canSkipTimer={isHost && Boolean(state.activeTimer && !state.activeTimer.manualOnly)}
          onSkipTimer={onSkipTimer}
        />

        <AnimatePresence mode="wait" initial={false}>
          {showAuctionControls ? (
            <motion.div
              key={
                isShowingSaleResult
                  ? 'sale-result'
                  : `auction-${state.auction?.kind ?? 'none'}`
              }
              variants={BANNER_SLIDE}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <AuctionArena
                state={state}
                activePlayer={activePlayer}
                prompt={prompt}
                cashHidden={cashHidden}
                isHost={isHost}
                viewerPlayerId={viewerPlayerId}
                onAction={onAction}
              />
            </motion.div>
          ) : (
            <motion.section
              key="tv-nudge"
              className="panel controller-tv-nudge"
              aria-live="polite"
              variants={BANNER_SLIDE}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <span className="badge badge-ink">{t('ctrl.lookUpTv')}</span>
              <div className="controller-tv-nudge-title">
                {prompt.pendingActors.length === 1 ? (
                  <>
                    {t('ctrl.waitingFor')}{' '}
                    <PlayerSup
                      joinOrder={prompt.pendingActors[0].joinOrder}
                      name={prompt.pendingActors[0].name}
                    />
                  </>
                ) : prompt.pendingActors.length > 1 ? (
                  t('ctrl.waitingOnCount', { count: prompt.pendingActors.length })
                ) : (
                  t('ctrl.inProgress')
                )}
              </div>
              {state.auction && activeArtist && (
                <div className="muted" style={{ fontSize: 12 }}>
                  {state.auction.kind === 'DOUBLE_OFFER'
                    ? t('ctrl.doubleOfferPrefix', { artist: activeArtist.name })
                    : `${getLocalizedAuctionInfo(state.auction.kind, locale).symbol} ${getLocalizedAuctionInfo(state.auction.kind, locale).name} · ${activeArtist.name}`}
                </div>
              )}
            </motion.section>
          )}
        </AnimatePresence>

        <HandPanel
          state={state}
          activePlayer={activePlayer}
          prompt={prompt}
          cashHidden={cashHidden}
          onAction={onAction}
        />

        {mySeasonCounts.length > 0 && (
          <div
            className="controller-my-paintings"
            aria-label={t('ctrl.mySeasonPaintings', { round: state.round })}
          >
            <span className="controller-my-paintings-label">
              {t('ctrl.mySeasonPaintings', { round: state.round })}
            </span>
            <div className="controller-my-paintings-chips">
              {mySeasonCounts.map(({ artist, count }) => (
                <span key={artist.id} className="tv-art-chip">
                  <span className="color-pip" style={{ background: artist.accentColor }} />
                  {artist.shortName} ×{count}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="controller-drawer-wrap">
          <div className="controller-drawer-tabs">
            <motion.button
              type="button"
              className={`btn-sm controller-drawer-tab ${activeDrawer === 'MARKET' ? 'is-active' : ''}`}
              aria-expanded={activeDrawer === 'MARKET'}
              onClick={() => toggleDrawer('MARKET')}
              whileTap={{ scale: 0.96 }}
              transition={SPRINGS.snappy}
            >
              {t('ctrl.tabMarket')}
            </motion.button>
            <motion.button
              type="button"
              className={`btn-sm controller-drawer-tab ${activeDrawer === 'LOG' ? 'is-active' : ''}`}
              aria-expanded={activeDrawer === 'LOG'}
              onClick={() => toggleDrawer('LOG')}
              whileTap={{ scale: 0.96 }}
              transition={SPRINGS.snappy}
            >
              <span>{t('ctrl.tabLog')}</span>
              {state.log.length > 0 && (
                <span className="controller-drawer-count">{state.log.length}</span>
              )}
            </motion.button>
            <motion.button
              type="button"
              className={`btn-sm controller-drawer-tab ${activeDrawer === 'TABLE' ? 'is-active' : ''}`}
              aria-expanded={activeDrawer === 'TABLE'}
              onClick={() => toggleDrawer('TABLE')}
              whileTap={{ scale: 0.96 }}
              transition={SPRINGS.snappy}
            >
              {t('ctrl.tabTable')}
            </motion.button>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {activeDrawer === 'MARKET' && (
              <motion.div
                key="controller-drawer-market"
                variants={BANNER_SLIDE}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <MarketBoard state={state} defaultExpanded />
              </motion.div>
            )}
            {activeDrawer === 'LOG' && (
              <motion.div
                key="controller-drawer-log"
                variants={BANNER_SLIDE}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <HistoryLogPanel log={state.log} players={state.players} />
              </motion.div>
            )}
            {activeDrawer === 'TABLE' && (
              <motion.div
                key="controller-drawer-table"
                variants={BANNER_SLIDE}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <PlayerStatusPanel
                  state={state}
                  activeSeatId={activeSeatId ?? viewerPlayerId}
                  cashHidden={cashHidden}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
};
