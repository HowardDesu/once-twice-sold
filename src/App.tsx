import React, { useEffect, useState } from 'react';
import { ActionPromptBanner } from './components/ActionPromptBanner';
import { AnnouncementOverlay } from './components/AnnouncementOverlay';
import { AuctionArena } from './components/AuctionArena';
import { HandPanel } from './components/HandPanel';
import { HistoryLogPanel } from './components/HistoryLogPanel';
import { HotSeatBar } from './components/HotSeatBar';
import { LobbyView } from './components/LobbyView';
import { MarketBoard } from './components/MarketBoard';
import { PlayerStatusPanel } from './components/PlayerStatusPanel';
import { RoundSummaryModal } from './components/RoundSummaryModal';
import { useGameRoom } from './hooks/useGameRoom';
import { deriveActionPrompt } from './shared/prompts';
import { GameAction } from './shared/types';

type MobileTab = 'HAND' | 'PLAYERS' | 'LOG';

export const App: React.FC = () => {
  const room = useGameRoom();
  const [cashHidden, setCashHidden] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [mobileTab, setMobileTab] = useState<MobileTab>('HAND');

  // Auto-dismiss info toast after 3.5s
  useEffect(() => {
    if (!room.info) return;
    const t = window.setTimeout(() => room.clearNotice(), 3500);
    return () => clearTimeout(t);
  }, [room.info]);

  const activePlayer = room.state.players.find((p) => p.id === room.activeSeatId);
  const showHotSeatBar =
    room.isHost && room.room.hotSeatEnabled && room.state.players.length > 0;
  const prompt = deriveActionPrompt(
    room.state,
    room.room,
    room.activeSeatId ?? room.playerId,
    room.isHost
  );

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
          onJoin={room.joinRoom}
          onClaimHost={room.claimHost}
          onUpdateConfig={room.updateConfig}
          onAddTestPlayer={room.addTestPlayer}
          onRemovePlayer={room.removePlayer}
          onUploadArt={room.uploadArt}
          onClearArt={room.clearArt}
          onStartGame={room.startGame}
        />
      ) : (
        <>
          <header className="top-bar">
            <div className="top-bar-group">
              <strong>MODERN ART</strong>
              <span className="badge badge-ink">S{room.state.round}/4</span>
              <span className="badge">{room.state.config.mode}</span>
              {!room.connected && <span className="badge badge-alert">RECONNECTING</span>}
            </div>
            <div className="top-bar-group">
              <button
                type="button"
                className="btn-sm"
                onClick={() => setSfxEnabled((v) => !v)}
                aria-pressed={sfxEnabled}
                title="Toggle lo-fi announcement chimes"
              >
                {sfxEnabled ? 'SFX ON' : 'SFX OFF'}
              </button>
              {activePlayer && (
                <button
                  type="button"
                  className="cash-pill"
                  onClick={() => setCashHidden((v) => !v)}
                  title="Tap to hide/show cash for couch play"
                >
                  <span>[{activePlayer.joinOrder}] {activePlayer.name}:</span>
                  <span>
                    {cashHidden ? '$•••' : activePlayer.cash !== null ? `$${activePlayer.cash}` : '—'}
                  </span>
                </button>
              )}
              {room.isHost && (
                <button
                  type="button"
                  className="btn-sm"
                  onClick={() => {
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
              onSelectSeat={(id) => room.setActiveSeatId(id)}
            />
          )}

          <main className="game-main">
            <ActionPromptBanner
              prompt={prompt}
              activeTimer={room.state.activeTimer}
              canSkipTimer={room.isHost && Boolean(room.state.activeTimer)}
              onSkipTimer={room.skipTimer}
            />

            <AuctionArena
              state={room.state}
              activePlayer={activePlayer}
              prompt={prompt}
              onAction={dispatchGameAction}
            />

            <MarketBoard state={room.state} />

            <div className="lower-grid">
              <HandPanel
                state={room.state}
                activePlayer={activePlayer}
                prompt={prompt}
                hiddenOnMobile={mobileTab !== 'HAND'}
                onAction={dispatchGameAction}
              />
              <PlayerStatusPanel
                state={room.state}
                activeSeatId={room.activeSeatId}
                hiddenOnMobile={mobileTab !== 'PLAYERS'}
              />
              <HistoryLogPanel
                log={room.state.log}
                hiddenOnMobile={mobileTab !== 'LOG'}
              />
            </div>

            <nav className="mobile-tabs" aria-label="Workspace tabs">
              <button
                type="button"
                className={mobileTab === 'HAND' ? 'active' : ''}
                onClick={() => setMobileTab('HAND')}
              >
                Hand ({activePlayer?.hand.length ?? 0})
              </button>
              <button
                type="button"
                className={mobileTab === 'PLAYERS' ? 'active' : ''}
                onClick={() => setMobileTab('PLAYERS')}
              >
                Collectors ({room.state.players.length})
              </button>
              <button
                type="button"
                className={mobileTab === 'LOG' ? 'active' : ''}
                onClick={() => setMobileTab('LOG')}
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
            onResetToLobby={room.resetToLobby}
          />
        </>
      )}

      <AnnouncementOverlay
        announcement={room.state.announcement}
        activeTimer={room.state.activeTimer}
        beatQueueLength={room.state.beatQueueLength}
        isHost={room.isHost}
        sfxEnabled={sfxEnabled}
        onSkip={room.skipTimer}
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
