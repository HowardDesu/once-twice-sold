import React, { useEffect, useState } from 'react';
import { ActionPromptBanner } from './components/ActionPromptBanner';
import { AuctionArena } from './components/AuctionArena';
import { BlindRevealModal } from './components/BlindRevealModal';
import { HandPanel } from './components/HandPanel';
import { HistoryLogPanel } from './components/HistoryLogPanel';
import { HotSeatBar } from './components/HotSeatBar';
import { LastSaleCard } from './components/LastSaleCard';
import { LobbyView } from './components/LobbyView';
import { MarketBoard } from './components/MarketBoard';
import { PlayerCard } from './components/PlayerChip';
import { PlayerStatusPanel } from './components/PlayerStatusPanel';
import { RoundSummaryModal } from './components/RoundSummaryModal';
import { RulesGuideModal } from './components/RulesGuideModal';
import { SoundboardModal } from './components/SoundboardModal';
import { ThemePicker } from './components/ThemePicker';
import { playModeConfirmPing, unlockAudio } from './hooks/useChime';
import { useGameAudio } from './hooks/useGameAudio';
import { useGameRoom } from './hooks/useGameRoom';
import { useUiTheme } from './hooks/useUiTheme';
import { deriveActionPrompt } from './shared/prompts';
import {
  cycleSfxMode,
  formatSfxModeLabel,
  getDefaultSfxMode,
  getSfxModeTitle,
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
  const [cashHidden, setCashHidden] = useState(false);
  const [userSfxMode, setUserSfxMode] = useState<SfxMode | null>(() => readStoredSfxMode());
  const [mobileTab, setMobileTab] = useState<MobileTab>('HAND');
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  const sfxMode: SfxMode =
    userSfxMode ?? getDefaultSfxMode(room.isHost, room.transport === 'OFFLINE');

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

  const activePlayer = room.state.players.find((p) => p.id === room.activeSeatId);
  const viewerPlayerId = room.activeSeatId ?? room.playerId;
  const hasTestPlayers = room.state.players.some((p) => p.isTestPlayer);
  const showHotSeatBar =
    room.isHost &&
    room.state.players.length > 0 &&
    (room.transport === 'OFFLINE' || room.room.hotSeatEnabled || hasTestPlayers);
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
    room.isHost
  );

  useGameAudio({
    state: room.state,
    prompt,
    activeTimer: room.state.activeTimer,
    viewerPlayerId,
    sfxMode,
  });

  const dispatchGameAction = (action: GameAction) => {
    const targetPlayerId = room.activeSeatId ?? room.playerId ?? action.playerId;
    room.sendGameAction({ ...action, playerId: targetPlayerId }, targetPlayerId);
  };

  return (
    <div className="app-shell">
      {room.state.phase === 'LOBBY' ? (
        <LobbyView
          prompt={prompt}
          transport={room.transport}
          onChangeTransport={room.setTransport}
          connected={room.connected}
          playerId={room.playerId}
          isHost={room.isHost}
          room={room.room}
          sfxMode={sfxMode}
          onCycleSfxMode={handleCycleSfxMode}
          onOpenSoundboard={() => setSoundboardOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          theme={uiTheme.theme}
          onSelectTheme={uiTheme.setTheme}
          onJoin={room.joinRoom}
          onClaimHost={room.claimHost}
          onUpdateConfig={room.updateConfig}
          onAddTestPlayer={room.addTestPlayer}
          onRemovePlayer={room.removePlayer}
          onReorderPlayers={room.reorderPlayers}
          onUploadArt={room.uploadArt}
          onClearArt={room.clearArt}
          onStartGame={room.startGame}
        />
      ) : (
        <>
          <header className="top-bar">
            <div className="top-bar-group top-bar-brand">
              <strong>
                <span aria-hidden="true">{uiTheme.themeMeta.icon} </span>ONCE, TWICE, SOLD!
              </strong>
              <span className="badge badge-ink">S{room.state.round}/4</span>
              <span className="badge">{room.state.config.mode}</span>
              {!room.connected && <span className="badge badge-alert">RECONNECTING</span>}
            </div>
            <div className="top-bar-theme">
              <ThemePicker theme={uiTheme.theme} onSelectTheme={uiTheme.setTheme} />
            </div>
            <div className="top-bar-group top-bar-controls">
              <button
                type="button"
                className="btn-sm"
                onClick={handleCycleSfxMode}
                aria-pressed={sfxMode !== 'OFF'}
                title={getSfxModeTitle(sfxMode)}
              >
                {formatSfxModeLabel(sfxMode)}
              </button>
              <button
                type="button"
                className="btn-sm"
                onClick={() => {
                  unlockAudio();
                  setSoundboardOpen(true);
                }}
                title="Open SFX Soundboard"
              >
                🔊 Test
              </button>
              <button
                type="button"
                className="btn-sm"
                onClick={() => setRulesOpen(true)}
                title="How to play & auction rules"
              >
                📖 Rules
              </button>
              {activePlayer && (
                <button
                  type="button"
                  className="cash-pill"
                  onClick={() => setCashHidden((v) => !v)}
                  title="Tap to hide/show cash for couch play"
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
                  title="Undo last action (Host)"
                >
                  Undo
                </button>
              )}
              {room.isHost && room.state.activeTimer && !room.state.activeTimer.manualOnly && (
                <button
                  type="button"
                  className={`btn-sm ${room.state.activeTimer.paused ? 'btn-primary' : ''}`}
                  onClick={room.togglePauseTimer}
                  title="Pause or resume game timer (Host)"
                >
                  {room.state.activeTimer.paused ? 'Resume' : 'Pause'}
                </button>
              )}
              {room.isHost && (
                <button
                  type="button"
                  className="btn-sm"
                  onClick={() => {
                    unlockAudio();
                    if (window.confirm('Return all collectors to the Lobby?')) {
                      room.resetToLobby();
                    }
                  }}
                >
                  Lobby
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
                onSetAutoPilot={room.setPlayerAutoPilot}
                hiddenOnMobile={mobileTab !== 'PLAYERS'}
              />
              <HistoryLogPanel
                log={room.state.log}
                players={room.state.players}
                hiddenOnMobile={mobileTab !== 'LOG'}
              />
            </div>

            <nav className="mobile-tabs" aria-label="Workspace tabs">
              <button
                type="button"
                className={mobileTab === 'HAND' ? 'active' : ''}
                onClick={() => {
                  unlockAudio();
                  setMobileTab('HAND');
                }}
              >
                Hand ({activePlayer?.hand.length ?? 0})
              </button>
              <button
                type="button"
                className={mobileTab === 'PLAYERS' ? 'active' : ''}
                onClick={() => {
                  unlockAudio();
                  setMobileTab('PLAYERS');
                }}
              >
                Collectors ({room.state.players.length})
              </button>
              <button
                type="button"
                className={mobileTab === 'LOG' ? 'active' : ''}
                onClick={() => {
                  unlockAudio();
                  setMobileTab('LOG');
                }}
              >
                Log ({room.state.log.length})
              </button>
            </nav>
          </main>

          <RoundSummaryModal
            state={room.state}
            isHost={room.isHost}
            canAdvance={room.isHost}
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
        onCycleSfxMode={handleCycleSfxMode}
      />
      <RulesGuideModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        config={room.state.config}
      />

      {(room.error || room.info) && (
        <div className={`toast-bar ${room.error ? 'error' : ''}`} role="status">
          <span>{room.error || room.info}</span>
          <button
            type="button"
            className="btn-sm"
            style={{ minHeight: 28, padding: '2px 8px' }}
            onClick={room.clearNotice}
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
};
