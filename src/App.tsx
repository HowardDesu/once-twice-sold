import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActionPromptBanner } from './components/ActionPromptBanner';
import { AuctionArena } from './components/AuctionArena';
import { BlindRevealModal } from './components/BlindRevealModal';
import { HandPanel } from './components/HandPanel';
import { HistoryLogPanel } from './components/HistoryLogPanel';
import { HotSeatBar } from './components/HotSeatBar';
import { LanguagePicker } from './components/LanguagePicker';
import { LastSaleCard } from './components/LastSaleCard';
import { LobbyView } from './components/LobbyView';
import { MarketBoard } from './components/MarketBoard';
import { PhoneControllerView } from './components/PhoneControllerView';
import { PlayerCard } from './components/PlayerChip';
import { PlayerStatusPanel } from './components/PlayerStatusPanel';
import { RoomGatewayView } from './components/RoomGatewayView';
import { RoundSummaryModal } from './components/RoundSummaryModal';
import { RulesGuideModal } from './components/RulesGuideModal';
import { SoundboardModal } from './components/SoundboardModal';
import { StageFxOverlay } from './components/StageFxOverlay';
import { ThemePicker } from './components/ThemePicker';
import { TvBoardView } from './components/TvBoardView';
import { ViewModeSwitcher } from './components/ViewModeSwitcher';
import { ArtistProvider } from './context/ArtistContext';
import { playModeConfirmPing, unlockAudio } from './hooks/useChime';
import { useGameAudio } from './hooks/useGameAudio';
import { useGameRoom } from './hooks/useGameRoom';
import { useUiTheme } from './hooks/useUiTheme';
import { useViewMode } from './hooks/useViewMode';
import {
  getLocalizedSfxModeLabel,
  getLocalizedSfxModeTitle,
  localizeNotice,
  TranslationKey,
} from './i18n';
import { useI18n } from './i18n/I18nContext';
import { shouldEnable3DShowpiece } from './shared/heroAnimations';
import { deriveActionPrompt } from './shared/prompts';
import {
  cycleSfxMode,
  getDefaultSfxMode,
  SfxMode,
} from './shared/sfxCues';
import { GameAction } from './shared/types';

type MobileTab = 'HAND' | 'PLAYERS' | 'LOG';

const SFX_STORAGE_KEY = 'modern-art-sfx-mode';

function readStoredSfxMode(): SfxMode | null {
  try {
    const val = window.localStorage.getItem(SFX_STORAGE_KEY);
    if (val === 'ALL' || val === 'MINE' || val === 'OFF') {
      return val;
    }
  } catch {
    // Ignore storage access errors (private browsing)
  }
  return null;
}

export const App: React.FC = () => {
  const room = useGameRoom();
  const uiTheme = useUiTheme();
  const { locale, t } = useI18n();
  const { viewMode, setViewMode } = useViewMode();
  const [cashHidden, setCashHidden] = useState(false);
  const [userSfxMode, setUserSfxMode] = useState<SfxMode | null>(() => readStoredSfxMode());
  const [mobileTab, setMobileTab] = useState<MobileTab>('HAND');
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tableShake, setTableShake] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );
  const tableShakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const prefer3D = shouldEnable3DShowpiece(viewMode, viewportWidth);

  const triggerTableShake = useCallback(() => {
    setTableShake(false);
    if (tableShakeTimerRef.current !== null) {
      window.clearTimeout(tableShakeTimerRef.current);
    }
    requestAnimationFrame(() => {
      setTableShake(true);
      tableShakeTimerRef.current = window.setTimeout(() => {
        setTableShake(false);
        tableShakeTimerRef.current = null;
      }, 420);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (tableShakeTimerRef.current !== null) {
        window.clearTimeout(tableShakeTimerRef.current);
      }
    };
  }, []);

  const sfxMode: SfxMode =
    userSfxMode ??
    (viewMode === 'TV'
      ? 'ALL'
      : getDefaultSfxMode(room.isHost, room.transport === 'OFFLINE'));

  const handleCycleSfxMode = () => {
    unlockAudio();
    const next = cycleSfxMode(sfxMode);
    setUserSfxMode(next);
    try {
      window.localStorage.setItem(SFX_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
    playModeConfirmPing(next);
  };

  // Auto-dismiss info toast after 3.5s
  useEffect(() => {
    if (!room.info) return;
    const t = window.setTimeout(() => room.clearNotice(), 3500);
    return () => clearTimeout(t);
  }, [room.info]);

  // Keep browser tab title localized and synced with active theme
  useEffect(() => {
    const themeLabel = t(`theme.${uiTheme.theme}.label` as TranslationKey);
    document.title = `${uiTheme.themeMeta.icon} ${t('app.title')} — ${themeLabel}`;
  }, [uiTheme.theme, uiTheme.themeMeta.icon, locale, t]);

  const activePlayer = room.state.players.find((p) => p.id === room.activeSeatId);
  const viewerPlayerId = room.activeSeatId ?? room.playerId;
  const hasTestPlayers = room.state.players.some((p) => p.isTestPlayer);
  const showHotSeatBar =
    room.isHost &&
    room.state.players.length > 0 &&
    (room.transport === 'OFFLINE' ||
      room.room.hotSeatEnabled ||
      (hasTestPlayers && !room.state.config.botAutoPlay));
  const isShowingSaleResult = Boolean(
    room.state.activeTimer?.kind === 'BEAT' &&
      room.state.announcement?.kind === 'BID_WINNER' &&
      room.state.lastAuctionResult &&
      room.state.lastAuctionResult.lotCards.length > 0
  );
  const prompt = deriveActionPrompt(
    room.state,
    room.room,
    viewerPlayerId,
    room.isHost,
    locale
  );

  useGameAudio({
    state: room.state,
    prompt,
    activeTimer: room.state.activeTimer,
    viewerPlayerId: viewMode === 'TV' ? null : viewerPlayerId,
    sfxMode,
    roomCode: room.roomCode,
    transport: room.transport,
    lobbyPlayerCount: room.room.players.length,
    easterEggActive: Boolean(room.room.easterEgg?.active),
  });

  const dispatchGameAction = (action: GameAction) => {
    const targetPlayerId = room.activeSeatId ?? room.playerId ?? action.playerId;
    room.sendGameAction({ ...action, playerId: targetPlayerId }, targetPlayerId);
  };

  return (
    <ArtistProvider
      overrides={room.room.easterEgg?.artists ?? room.state.artistOverrides}
      customArt={room.room.customArt}
    >
    <div className={`app-shell${tableShake ? ' stage-table-shake' : ''}`}>
      {room.transport === 'ONLINE' && !room.roomCode ? (
        <RoomGatewayView
          recentRoomCode={room.recentRoomCode}
          sfxMode={sfxMode}
          onCycleSfxMode={handleCycleSfxMode}
          onOpenSoundboard={() => setSoundboardOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          theme={uiTheme.theme}
          onSelectTheme={uiTheme.setTheme}
          onCreateRoom={room.createRoom}
          onEnterRoom={room.enterRoom}
          onChangeTransport={room.setTransport}
        />
      ) : viewMode === 'TV' ? (
        <>
          <TvBoardView
            state={room.state}
            room={room.room}
            roomCode={room.roomCode}
            onLeaveRoom={room.leaveRoom}
            prompt={prompt}
            connected={room.connected}
            transport={room.transport}
            isHost={room.isHost}
            theme={uiTheme.theme}
            onSelectTheme={uiTheme.setTheme}
            sfxMode={sfxMode}
            onCycleSfxMode={handleCycleSfxMode}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            onOpenRules={() => setRulesOpen(true)}
            onOpenSoundboard={() => setSoundboardOpen(true)}
            onSkipTimer={room.skipTimer}
            onTogglePause={room.togglePauseTimer}
            onUndo={room.undoLastAction}
            onResetToLobby={room.resetToLobby}
            onStartGame={room.startGame}
            onClaimHost={room.claimHost}
            onAction={dispatchGameAction}
          />
          {room.state.phase !== 'LOBBY' && (
            <>
              <RoundSummaryModal
                state={room.state}
                isHost={room.isHost}
                canAdvance={room.isHost}
                prefer3D={prefer3D}
                onAdvance={() =>
                  dispatchGameAction({
                    type: 'ADVANCE_ROUND',
                    playerId: room.activeSeatId ?? room.playerId ?? '',
                  })
                }
                onTogglePause={room.togglePauseTimer}
                onRematch={room.rematchGame}
                onResetToLobby={room.resetToLobby}
              />
              <BlindRevealModal state={room.state} viewerPlayerId={null} />
            </>
          )}
        </>
      ) : room.state.phase === 'LOBBY' ? (
        <LobbyView
          prompt={prompt}
          transport={room.transport}
          onChangeTransport={room.setTransport}
          roomCode={room.roomCode}
          onLeaveRoom={room.leaveRoom}
          connected={room.connected}
          playerId={room.playerId}
          isHost={room.isHost}
          room={room.room}
          sfxMode={sfxMode}
          onCycleSfxMode={handleCycleSfxMode}
          onOpenSoundboard={() => setSoundboardOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          theme={uiTheme.theme}
          onSelectTheme={uiTheme.setTheme}
          onJoin={room.joinRoom}
          onClaimHost={room.claimHost}
          onTransferHost={room.transferHost}
          onSetRoomPin={room.setRoomPin}
          onUpdateConfig={room.updateConfig}
          onAddTestPlayer={room.addTestPlayer}
          onRemovePlayer={room.removePlayer}
          onReorderPlayers={room.reorderPlayers}
          onReindexPlayers={room.reindexPlayers}
          onUploadArt={room.uploadArt}
          onClearArt={room.clearArt}
          onAssignArt={room.assignArt}
          onReloadEasterEggArt={room.reloadEasterEggArt}
          onStartGame={room.startGame}
        />
      ) : viewMode === 'CONTROLLER' ? (
        <>
          <PhoneControllerView
            state={room.state}
            room={room.room}
            roomCode={room.transport === 'ONLINE' ? room.roomCode : null}
            activePlayer={activePlayer}
            viewerPlayerId={viewerPlayerId}
            prompt={prompt}
            connected={room.connected}
            isHost={room.isHost}
            cashHidden={cashHidden}
            onToggleCashHidden={() => setCashHidden((v) => !v)}
            sfxMode={sfxMode}
            onCycleSfxMode={handleCycleSfxMode}
            theme={uiTheme.theme}
            onSelectTheme={uiTheme.setTheme}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            onOpenRules={() => setRulesOpen(true)}
            onOpenSoundboard={() => setSoundboardOpen(true)}
            onSkipTimer={room.skipTimer}
            onTogglePause={room.togglePauseTimer}
            onUndo={room.undoLastAction}
            onResetToLobby={room.resetToLobby}
            onSelectSeat={(id) => room.setActiveSeatId(id)}
            showHotSeatBar={showHotSeatBar}
            activeSeatId={room.activeSeatId}
            onAction={dispatchGameAction}
          />
          <RoundSummaryModal
            state={room.state}
            isHost={room.isHost}
            canAdvance={room.isHost}
            prefer3D={prefer3D}
            onAdvance={() =>
              dispatchGameAction({
                type: 'ADVANCE_ROUND',
                playerId: room.activeSeatId ?? room.playerId ?? '',
              })
            }
            onTogglePause={room.togglePauseTimer}
            onRematch={room.rematchGame}
            onResetToLobby={room.resetToLobby}
          />
          <BlindRevealModal state={room.state} viewerPlayerId={viewerPlayerId} />
        </>
      ) : (
        <>
          <header className="top-bar">
            <div className="top-bar-group top-bar-brand">
              <strong>
                <span aria-hidden="true">{uiTheme.themeMeta.icon} </span>{t('app.title')}
              </strong>
              <span className="badge badge-ink">{t('app.seasonBadge', { round: room.state.round })}</span>
              {room.transport === 'ONLINE' && room.roomCode && (
                <span className="badge badge-accent">{t('app.roomBadge', { code: room.roomCode })}</span>
              )}
              <span className="badge">
                {room.state.config.mode === 'STANDARD' ? t('app.modeStandard') : t('app.modeExpansion')}
              </span>
              {!room.connected && <span className="badge badge-alert">{t('app.reconnecting')}</span>}
            </div>
            <div className="top-bar-theme">
              <LanguagePicker compact />
              <ThemePicker theme={uiTheme.theme} onSelectTheme={uiTheme.setTheme} />
            </div>
            <div className="top-bar-group top-bar-controls">
              <ViewModeSwitcher viewMode={viewMode} onChange={setViewMode} compact />
              <button
                type="button"
                className="btn-sm"
                onClick={handleCycleSfxMode}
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
                  setSoundboardOpen(true);
                }}
                title={t('app.openSoundboardTitle')}
              >
                {t('app.testSfx')}
              </button>
              <button
                type="button"
                className="btn-sm"
                onClick={() => setRulesOpen(true)}
                title={t('app.openRulesTitle')}
              >
                {t('app.rulesIcon')}
              </button>
              {activePlayer && (
                <button
                  type="button"
                  className="cash-pill"
                  onClick={() => setCashHidden((v) => !v)}
                  title={t('app.hideCashTitle')}
                >
                  <PlayerCard joinOrder={activePlayer.joinOrder} name={activePlayer.name} bare />
                  <span>:</span>
                  <span>
                    {cashHidden ? '$•••' : activePlayer.cash !== null ? `$${activePlayer.cash}` : '—'}
                  </span>
                </button>
              )}
              {room.isHost && room.room.canUndo && (
                <button
                  type="button"
                  className="btn-sm"
                  onClick={room.undoLastAction}
                  title={t('app.undoTitle')}
                >
                  {t('app.undo')}
                </button>
              )}
              {room.isHost && room.state.activeTimer && !room.state.activeTimer.manualOnly && (
                <button
                  type="button"
                  className={`btn-sm ${room.state.activeTimer.paused ? 'btn-primary' : ''}`}
                  onClick={room.togglePauseTimer}
                  title={t('app.pauseTitle')}
                >
                  {room.state.activeTimer.paused ? t('app.resume') : t('app.pause')}
                </button>
              )}
              {room.isHost && (
                <button
                  type="button"
                  className="btn-sm"
                  onClick={() => {
                    unlockAudio();
                    if (window.confirm(t('app.confirmLobby'))) {
                      room.resetToLobby();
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
              state={room.state}
              activeSeatId={room.activeSeatId}
              cashHidden={cashHidden}
              onSelectSeat={(id) => room.setActiveSeatId(id)}
            />
          )}

          <main className="game-main">
            <ActionPromptBanner
              prompt={prompt}
              players={room.state.players}
              announcement={room.state.announcement}
              activeTimer={room.state.activeTimer}
              canSkipTimer={
                room.isHost &&
                Boolean(room.state.activeTimer && !room.state.activeTimer.manualOnly)
              }
              onSkipTimer={room.skipTimer}
            />

            <AuctionArena
              state={room.state}
              activePlayer={activePlayer}
              prompt={prompt}
              cashHidden={cashHidden}
              isHost={room.isHost}
              viewerPlayerId={viewerPlayerId}
              onAction={dispatchGameAction}
            />

            {!isShowingSaleResult && (
              <LastSaleCard state={room.state} viewerPlayerId={viewerPlayerId} />
            )}

            <MarketBoard state={room.state} />

            <div className="lower-grid">
              <HandPanel
                state={room.state}
                activePlayer={activePlayer}
                prompt={prompt}
                cashHidden={cashHidden}
                hiddenOnMobile={mobileTab !== 'HAND'}
                onAction={dispatchGameAction}
              />
              <PlayerStatusPanel
                state={room.state}
                activeSeatId={room.activeSeatId}
                cashHidden={cashHidden}
                isHost={room.isHost}
                hostPlayerId={room.room.hostPlayerId}
                onSetAutoPilot={room.setPlayerAutoPilot}
                onTransferHost={room.transport === 'ONLINE' ? room.transferHost : undefined}
                hiddenOnMobile={mobileTab !== 'PLAYERS'}
              />
              <HistoryLogPanel
                log={room.state.log}
                players={room.state.players}
                hiddenOnMobile={mobileTab !== 'LOG'}
              />
            </div>

            <nav className="mobile-tabs" aria-label={t('app.workspaceTabs')}>
              <button
                type="button"
                className={mobileTab === 'HAND' ? 'active' : ''}
                onClick={() => {
                  unlockAudio();
                  setMobileTab('HAND');
                }}
              >
                {t('tabs.hand', { count: activePlayer?.handCount ?? 0 })}
              </button>
              <button
                type="button"
                className={mobileTab === 'PLAYERS' ? 'active' : ''}
                onClick={() => {
                  unlockAudio();
                  setMobileTab('PLAYERS');
                }}
              >
                {t('tabs.collectors', { count: room.state.players.length })}
              </button>
              <button
                type="button"
                className={mobileTab === 'LOG' ? 'active' : ''}
                onClick={() => {
                  unlockAudio();
                  setMobileTab('LOG');
                }}
              >
                {t('tabs.log', { count: room.state.log.length })}
              </button>
            </nav>
          </main>

          <RoundSummaryModal
            state={room.state}
            isHost={room.isHost}
            canAdvance={room.isHost}
            prefer3D={prefer3D}
            onAdvance={() =>
              dispatchGameAction({
                type: 'ADVANCE_ROUND',
                playerId: room.activeSeatId ?? room.playerId ?? '',
              })
            }
            onTogglePause={room.togglePauseTimer}
            onRematch={room.rematchGame}
            onResetToLobby={room.resetToLobby}
          />
          <BlindRevealModal state={room.state} viewerPlayerId={viewerPlayerId} />
        </>
      )}

      <SoundboardModal
        open={soundboardOpen}
        onClose={() => setSoundboardOpen(false)}
        sfxMode={sfxMode}
        defaultPrefer3D={prefer3D}
        onCycleSfxMode={handleCycleSfxMode}
      />
      <RulesGuideModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        config={room.state.config}
      />

      {room.state.phase !== 'LOBBY' && (
        <StageFxOverlay
          state={room.state}
          viewerPlayerId={viewMode === 'TV' ? null : viewerPlayerId}
          prefer3D={prefer3D}
          onTableShake={triggerTableShake}
        />
      )}

      {(room.error || room.info) && (
        <div className={`toast-bar ${room.error ? 'error' : ''}`} role="status">
          <span>{localizeNotice(room.error || room.info || '', locale)}</span>
          <button
            type="button"
            className="btn-sm"
            style={{ minHeight: 28, padding: '2px 8px' }}
            onClick={room.clearNotice}
          >
            {t('app.ok')}
          </button>
        </div>
      )}
    </div>
    </ArtistProvider>
  );
};
