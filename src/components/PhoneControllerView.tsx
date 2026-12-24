import React, { useState } from 'react';
import { ARTIST_MAP, AUCTION_LABELS } from '../shared/constants';
import { ActionPrompt } from '../shared/prompts';
import { formatSfxModeLabel, getSfxModeTitle, SfxMode } from '../shared/sfxCues';
import { GameAction, RoomMeta, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { ViewMode } from '../shared/viewMode';
import { unlockAudio } from '../hooks/useChime';
import { UiThemeId } from '../hooks/useUiTheme';
import { ActionPromptBanner } from './ActionPromptBanner';
import { AuctionArena } from './AuctionArena';
import { HandPanel } from './HandPanel';
import { HotSeatBar } from './HotSeatBar';
import { MarketBoard } from './MarketBoard';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { ThemePicker } from './ThemePicker';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface PhoneControllerViewProps {
  state: SanitizedGameState;
  room: RoomMeta;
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
  const [marketOpen, setMarketOpen] = useState(false);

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

  const showAuctionControls =
    isShowingSaleResult ||
    (state.auction !== null && (prompt.canViewerAct || hasLockedBlindBid));

  const activeArtist =
    state.auction && state.auction.kind !== 'DOUBLE_OFFER'
      ? ARTIST_MAP[state.auction.lotCards[0].artist]
      : state.auction?.kind === 'DOUBLE_OFFER'
        ? ARTIST_MAP[state.auction.firstCard.artist]
        : null;

  return (
    <div className="controller-shell">
      <header className="top-bar controller-topbar">
        <div className="top-bar-group">
          <span className="badge badge-ink">S{state.round}/4</span>
          {!connected && <span className="badge badge-alert">RECONNECTING</span>}
          {activePlayer && (
            <button
              type="button"
              className="cash-pill"
              onClick={onToggleCashHidden}
              title="Tap to hide/show cash"
            >
              <PlayerCard joinOrder={activePlayer.joinOrder} name={activePlayer.name} bare />
              <span>:</span>
              <span>
                {cashHidden ? '$•••' : activePlayer.cash !== null ? `$${activePlayer.cash}` : '—'}
              </span>
            </button>
          )}
        </div>

        <div className="top-bar-group controller-topbar-actions">
          <ViewModeSwitcher viewMode={viewMode} onChange={onChangeViewMode} compact />
          <button
            type="button"
            className="btn-sm"
            onClick={onCycleSfxMode}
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
              onOpenSoundboard();
            }}
            title="SFX Soundboard"
          >
            🔊
          </button>
          <button type="button" className="btn-sm" onClick={onOpenRules} title="Rules">
            📖
          </button>
          <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
          {isHost && room.canUndo && (
            <button type="button" className="btn-sm" onClick={onUndo}>
              Undo
            </button>
          )}
          {isHost && state.activeTimer && !state.activeTimer.manualOnly && (
            <button
              type="button"
              className={`btn-sm ${state.activeTimer.paused ? 'btn-primary' : ''}`}
              onClick={onTogglePause}
            >
              {state.activeTimer.paused ? 'Resume' : 'Pause'}
            </button>
          )}
          {isHost && (
            <button
              type="button"
              className="btn-sm"
              onClick={() => {
                if (window.confirm('Return all collectors to the Lobby?')) {
                  onResetToLobby();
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

        {showAuctionControls ? (
          <AuctionArena
            state={state}
            activePlayer={activePlayer}
            prompt={prompt}
            cashHidden={cashHidden}
            isHost={isHost}
            viewerPlayerId={viewerPlayerId}
            onAction={onAction}
          />
        ) : (
          <section className="panel controller-tv-nudge" aria-live="polite">
            <span className="badge badge-ink">📺 LOOK UP AT THE TV</span>
            <div className="controller-tv-nudge-title">
              {prompt.pendingActors.length === 1 ? (
                <>
                  Waiting for{' '}
                  <PlayerSup
                    joinOrder={prompt.pendingActors[0].joinOrder}
                    name={prompt.pendingActors[0].name}
                  />
                </>
              ) : prompt.pendingActors.length > 1 ? (
                `Waiting on ${prompt.pendingActors.length} collectors`
              ) : (
                'Auction in progress on the Big Screen'
              )}
            </div>
            {state.auction && activeArtist && (
              <div className="muted" style={{ fontSize: 12 }}>
                {state.auction.kind === 'DOUBLE_OFFER'
                  ? `⇄ Double Offer · ${activeArtist.name}`
                  : `${AUCTION_LABELS[state.auction.kind].symbol} ${AUCTION_LABELS[state.auction.kind].name} · ${activeArtist.name}`}
              </div>
            )}
          </section>
        )}

        <HandPanel
          state={state}
          activePlayer={activePlayer}
          prompt={prompt}
          cashHidden={cashHidden}
          onAction={onAction}
        />

        <div className="controller-peek-wrap">
          <button
            type="button"
            className="btn-sm controller-peek-toggle"
            aria-expanded={marketOpen}
            onClick={() => setMarketOpen((v) => !v)}
          >
            {marketOpen ? '▲ Hide Market Board' : '📊 Peek Market Board'}
          </button>
          {marketOpen && <MarketBoard state={state} />}
        </div>
      </main>
    </div>
  );
};
