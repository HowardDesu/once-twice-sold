import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ARTISTS, ARTIST_MAP, AUCTION_LABELS } from '../shared/constants';
import { ActionPrompt, sortPlayersAlphabetically } from '../shared/prompts';
import { formatSfxModeLabel, getSfxModeTitle, SfxMode } from '../shared/sfxCues';
import { GameAction, RoomMeta, SanitizedGameState } from '../shared/types';
import { buildControllerJoinUrl, ViewMode } from '../shared/viewMode';
import { unlockAudio } from '../hooks/useChime';
import { TransportMode } from '../hooks/useGameRoom';
import { getUiThemeMeta, UiThemeId } from '../hooks/useUiTheme';
import { ActionPromptBanner } from './ActionPromptBanner';
import { LastSaleCard } from './LastSaleCard';
import { MarketBoard } from './MarketBoard';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { ThemePicker } from './ThemePicker';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface TvBoardViewProps {
  state: SanitizedGameState;
  room: RoomMeta;
  prompt: ActionPrompt;
  connected: boolean;
  transport: TransportMode;
  isHost: boolean;
  theme: UiThemeId;
  onSelectTheme: (theme: UiThemeId) => void;
  sfxMode: SfxMode;
  onCycleSfxMode: () => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onOpenRules: () => void;
  onOpenSoundboard: () => void;
  onSkipTimer: () => void;
  onTogglePause: () => void;
  onUndo: () => void;
  onResetToLobby: () => void;
  onStartGame: () => void;
  onClaimHost: (pin: string) => void;
  onAction: (action: GameAction) => void;
}

export const TvBoardView: React.FC<TvBoardViewProps> = ({
  state,
  room,
  prompt,
  connected,
  transport,
  isHost,
  theme,
  onSelectTheme,
  sfxMode,
  onCycleSfxMode,
  viewMode,
  onChangeViewMode,
  onOpenRules,
  onOpenSoundboard,
  onSkipTimer,
  onTogglePause,
  onUndo,
  onResetToLobby,
  onStartGame,
  onClaimHost,
  onAction,
}) => {
  const themeMeta = getUiThemeMeta(theme);
  const [joinUrl, setJoinUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');

  useEffect(() => {
    if (transport !== 'ONLINE' || typeof window === 'undefined') return;
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      setJoinUrl(window.location.origin);
      return;
    }
    let cancelled = false;
    fetch('/api/lan-url')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { url?: string | null } | null) => {
        if (!cancelled && data?.url) {
          setJoinUrl(data.url);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [transport]);

  const controllerJoinUrl = buildControllerJoinUrl(joinUrl || 'http://localhost:5173');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(controllerJoinUrl, {
      width: 300,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: themeMeta.qrDark,
        light: themeMeta.qrLight,
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [controllerJoinUrl, themeMeta.qrDark, themeMeta.qrLight]);

  const renderSup = (id: string | null | undefined): React.ReactNode => {
    const p = state.players.find((pl) => pl.id === id);
    return p ? <PlayerSup joinOrder={p.joinOrder} name={p.name} /> : '—';
  };

  const canStart =
    room.players.length >= room.minPlayers && room.players.length <= room.maxPlayers;

  const isShowingSaleResult = Boolean(
    state.activeTimer?.kind === 'BEAT' &&
      state.announcement?.kind === 'BID_WINNER' &&
      state.lastAuctionResult &&
      state.lastAuctionResult.lotCards.length > 0
  );

  const tvTopBar = (
    <header className="tv-topbar">
      <div className="tv-topbar-brand">
        <span className="tv-brand-title">
          <span aria-hidden="true">{themeMeta.icon} </span>ONCE, TWICE, SOLD!
        </span>
        {state.phase !== 'LOBBY' ? (
          <span className="badge badge-ink tv-season-badge">S{state.round} / 4</span>
        ) : (
          <span className={`badge ${connected ? 'badge-ink' : 'badge-alert'}`}>
            {transport === 'OFFLINE' ? 'OFFLINE' : connected ? 'LIVE TV STAGE' : 'RECONNECTING'}
          </span>
        )}
        <span className="badge">{state.config.mode}</span>
      </div>

      <div className="tv-topbar-controls">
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
          title="Open SFX Soundboard"
        >
          🔊 SFX
        </button>
        <button type="button" className="btn-sm" onClick={onOpenRules} title="Game Rules">
          📖 Rules
        </button>
        <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
        {state.phase !== 'LOBBY' && isHost && room.canUndo && (
          <button type="button" className="btn-sm" onClick={onUndo}>
            Undo
          </button>
        )}
        {state.phase !== 'LOBBY' && isHost && state.activeTimer && !state.activeTimer.manualOnly && (
          <button
            type="button"
            className={`btn-sm ${state.activeTimer.paused ? 'btn-primary' : ''}`}
            onClick={onTogglePause}
          >
            {state.activeTimer.paused ? 'Resume' : 'Pause'}
          </button>
        )}
        {state.phase !== 'LOBBY' && isHost && (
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
  );

  // =========================================================================
  // TV LOBBY STAGE (Jackbox-style scan-to-join hero screen)
  // =========================================================================
  if (state.phase === 'LOBBY') {
    return (
      <div className="tv-shell">
        {tvTopBar}
        <div className="tv-lobby-grid">
          <section className="panel tv-qr-card" aria-label="Scan to join as phone controller">
            <span className="badge badge-accent tv-kicker-badge">
              📱 SCAN TO JOIN AS CONTROLLER
            </span>
            <h1 className="tv-lobby-heading">Grab your phone!</h1>
            <div className="tv-qr-frame">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code to join at ${controllerJoinUrl}`}
                  className="tv-qr-img"
                />
              ) : (
                <div className="tv-qr-placeholder">Generating QR…</div>
              )}
            </div>
            <div className="tv-join-url">{controllerJoinUrl}</div>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Friends automatically open in <strong>Phone Controller</strong> mode. Your secret hand &amp; cash stay private on your phone!
            </p>
          </section>

          <section className="panel tv-roster-panel" aria-label="Seated collectors">
            <div className="panel-header">
              <span style={{ fontSize: 16 }}>COLLECTORS IN ROOM</span>
              <span className="badge badge-ink">
                {room.players.length} / {room.maxPlayers} SEATED
              </span>
            </div>

            <div className="tv-collector-lobby-grid">
              {room.players.length === 0 ? (
                <div className="tv-empty-slot">Waiting for players to scan in…</div>
              ) : (
                room.players.map((p, idx) => (
                  <div key={p.id} className={`tv-lobby-seat ${p.connected ? '' : 'is-offline'}`}>
                    <PlayerCard joinOrder={p.joinOrder} name={p.name} active={idx === 0} />
                    <div className="flex-row" style={{ gap: 6 }}>
                      {idx === 0 && <span className="badge badge-ink">1ST</span>}
                      {p.isHost && <span className="badge badge-accent">HOST</span>}
                      {p.isTestPlayer && <span className="badge">BOT</span>}
                      {!p.connected && !p.isTestPlayer && <span className="badge badge-alert">OFF</span>}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="tv-lobby-settings-summary">
              <span>
                Mode: <strong>{room.config.mode}</strong> ({room.minPlayers}–{room.maxPlayers}P)
              </span>
              <span>
                Start Cash: <strong>${room.config.startingCash}</strong>
              </span>
              <span>
                Season Limit: <strong>{room.config.fifthCardLimit} cards</strong>
              </span>
              <span>
                Pacing:{' '}
                <strong>{room.config.timersEnabled ? `Timed (${room.config.timerSpeed})` : 'Relaxed'}</strong>
              </span>
            </div>

            <div className="tv-lobby-host-bar">
              {isHost ? (
                <button
                  type="button"
                  className="btn-primary tv-start-btn"
                  disabled={!canStart}
                  onClick={() => {
                    unlockAudio();
                    onStartGame();
                  }}
                >
                  {canStart
                    ? `🔨 Open Season 1 (${room.players.length} Collectors)`
                    : `Need ${room.minPlayers - room.players.length} more collector(s)`}
                </button>
              ) : (
                <div className="flex-row" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span className="muted" style={{ fontSize: 13 }}>
                    Start the game from the Host phone, or unlock Host here.
                  </span>
                  {!pinOpen ? (
                    <button type="button" className="btn-sm" onClick={() => setPinOpen(true)}>
                      Host PIN
                    </button>
                  ) : (
                    <form
                      className="flex-row"
                      style={{ gap: 6 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        onClaimHost(pinInput);
                        setPinInput('');
                        setPinOpen(false);
                      }}
                    >
                      <input
                        type="password"
                        placeholder="PIN"
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        style={{ width: 90, minHeight: 34 }}
                      />
                      <button type="submit" className="btn-sm btn-primary">
                        Unlock
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TV LIVE STAGE (Spectator-safe — NEVER shows hands or hidden cash!)
  // =========================================================================
  const limit = state.config.fifthCardLimit;
  const auction = state.auction;

  return (
    <div className="tv-shell">
      {tvTopBar}

      {/* Live 5-Artist Table Counter Strip */}
      <section className="tv-artist-strip" aria-label="Season painting counts">
        {ARTISTS.map((a) => {
          const count = state.roundArtistCounts[a.id] ?? 0;
          const isDanger = count >= limit - 1;
          return (
            <div
              key={a.id}
              className={`tv-artist-pill ${isDanger ? 'is-danger' : ''}`}
              style={{ borderTop: `6px solid ${a.accentColor}` }}
            >
              <div className="tv-artist-pill-top">
                <span className="color-pip" style={{ background: a.accentColor }} />
                <strong>{a.name}</strong>
              </div>
              <div className="tv-artist-pill-count">
                <span>
                  {count} / {limit}
                </span>
                {isDanger && <span className="badge badge-alert">🔥 1 LEFT</span>}
              </div>
            </div>
          );
        })}
      </section>

      <div className="tv-stage-grid">
        {/* Main Stage (Left ~64%) */}
        <main className="tv-main-stage">
          <div className="tv-prompt-scale">
            <ActionPromptBanner
              prompt={prompt}
              players={state.players}
              announcement={state.announcement}
              activeTimer={state.activeTimer}
              canSkipTimer={isHost && Boolean(state.activeTimer && !state.activeTimer.manualOnly)}
              onSkipTimer={onSkipTimer}
            />
          </div>

          {isShowingSaleResult && state.lastAuctionResult ? (
            (() => {
              const result = state.lastAuctionResult!;
              const artist = ARTIST_MAP[result.lotCards[0].artist];
              const auctionInfo = AUCTION_LABELS[result.auctionType];
              const winner = state.players.find((p) => p.id === result.winnerId);
              const seller = state.players.find((p) => p.id === result.auctioneerId);
              const nextPlayer = state.players.find((p) => p.id === state.currentTurnPlayerId);
              const isNoSale = result.price === 0;
              return (
                <section
                  className={`panel tv-stage-card tv-sold-stage ${isNoSale ? 'is-no-sale' : 'is-sold'}`}
                  style={{ borderLeft: `10px solid ${artist.accentColor}` }}
                >
                  <div className="tv-stage-eyebrow">
                    <span className={`badge ${isNoSale ? '' : 'badge-accent'}`}>
                      {isNoSale ? 'NO SALE' : '🔨 SOLD!'}
                    </span>
                    <span className="badge">
                      {auctionInfo.symbol} {auctionInfo.name}
                    </span>
                  </div>

                  <div className="tv-easel-hero">
                    <div className="tv-easel-cards">
                      {result.lotCards.map((c) => (
                        <PaintingCard key={c.id} card={c} size="large" highlighted />
                      ))}
                    </div>

                    <div className="tv-bid-callout">
                      <div className="tv-bid-number">
                        {isNoSale ? '$0' : `$${result.price}`}
                      </div>
                      <div className="tv-bid-sub">
                        <span className="muted">WINNER</span>
                        {winner ? (
                          <PlayerCard joinOrder={winner.joinOrder} name={winner.name} active />
                        ) : (
                          '—'
                        )}
                      </div>
                      <div className="tv-bid-sub">
                        <span className="muted">PAID TO</span>
                        {isNoSale ? (
                          <strong>Free (Auctioneer keeps)</strong>
                        ) : result.paidToBank ? (
                          <strong>Bank</strong>
                        ) : seller ? (
                          <PlayerCard joinOrder={seller.joinOrder} name={seller.name} />
                        ) : (
                          '—'
                        )}
                      </div>
                      {result.hiddenBidsRevealed && (
                        <div className="last-sale-bids" style={{ marginTop: 8 }}>
                          <span className="last-sale-bids-label">BIDS:</span>
                          {state.players.map((p) => (
                            <PlayerCard
                              key={p.id}
                              joinOrder={p.joinOrder}
                              name={p.name}
                              active={p.id === result.winnerId}
                              suffix={`: $${result.hiddenBidsRevealed?.[p.id] ?? 0}`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="sale-result-footer">
                    <div className="sale-result-next">
                      {state.phase === 'ROUND_SUMMARY' ? (
                        <span>Season {state.round} complete — payouts ready!</span>
                      ) : nextPlayer ? (
                        <>
                          <span className="muted">Next to choose:</span>
                          <PlayerCard joinOrder={nextPlayer.joinOrder} name={nextPlayer.name} />
                        </>
                      ) : null}
                    </div>
                    {isHost && (
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() =>
                          onAction({ type: 'CONTINUE_AFTER_AUCTION', playerId: '' })
                        }
                      >
                        {state.phase === 'ROUND_SUMMARY' ? 'View Payouts →' : 'Next Turn →'}
                      </button>
                    )}
                  </div>
                </section>
              );
            })()
          ) : state.phase === 'AWAITING_CARD_PLAY' ? (
            (() => {
              const seatedPlayers = [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
              const startIdx = Math.max(
                0,
                seatedPlayers.findIndex((p) => p.id === state.currentTurnPlayerId)
              );
              const turnOrder = [
                ...seatedPlayers.slice(startIdx),
                ...seatedPlayers.slice(0, startIdx),
              ];
              const picker = turnOrder[0];
              return (
                <>
                  <section className="panel tv-stage-card tv-pick-stage">
                    <span className="badge badge-ink">CHOOSING NEXT PAINTING</span>
                    <div className="tv-pick-hero">
                      {picker && (
                        <PlayerCard
                          joinOrder={picker.joinOrder}
                          name={picker.name}
                          active
                        />
                      )}
                      <span className="muted" style={{ fontSize: 16 }}>
                        Pick a painting from your phone!
                      </span>
                    </div>
                    <div className="turn-rail" aria-label="Clockwise turn order">
                      {turnOrder.map((p, idx) => (
                        <React.Fragment key={p.id}>
                          {idx > 0 && (
                            <span className="turn-rail-arrow" aria-hidden="true">
                              →
                            </span>
                          )}
                          <span
                            className={`turn-rail-node ${idx === 0 ? 'is-now' : ''} ${p.handCount === 0 ? 'is-empty' : ''}`}
                          >
                            <PlayerCard
                              joinOrder={p.joinOrder}
                              name={p.name}
                              bare
                              suffix={idx === 0 ? '(NOW)' : idx === 1 ? '(NEXT)' : undefined}
                            />
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  </section>
                  <LastSaleCard state={state} viewerPlayerId={null} />
                </>
              );
            })()
          ) : auction ? (
            (() => {
              const lotCards =
                auction.kind === 'DOUBLE_OFFER' ? [auction.firstCard] : auction.lotCards;
              const artist = ARTIST_MAP[lotCards[0].artist];
              const auctionLabel =
                auction.kind === 'DOUBLE_OFFER'
                  ? AUCTION_LABELS.DOUBLE
                  : AUCTION_LABELS[auction.kind];

              return (
                <section
                  className="panel tv-stage-card"
                  style={{ borderLeft: `10px solid ${artist.accentColor}` }}
                >
                  <div className="tv-stage-eyebrow">
                    <span className="tv-auction-title">
                      {auctionLabel.symbol} {auctionLabel.loudTitle}
                    </span>
                    <span className="badge badge-ink">
                      {lotCards.length > 1 ? 'DOUBLE LOT' : 'SINGLE LOT'}
                    </span>
                  </div>

                  <div className="tv-easel-hero">
                    <div className="tv-easel-cards">
                      {lotCards.map((c) => (
                        <PaintingCard key={c.id} card={c} size="large" highlighted />
                      ))}
                    </div>

                    <div className="tv-bid-callout">
                      {auction.kind === 'OPEN' && (
                        <>
                          {auction.gavelStage === 1 && (
                            <span className="badge badge-alert tv-gavel-stamp">GOING ONCE!</span>
                          )}
                          {auction.gavelStage === 2 && (
                            <span className="badge badge-alert tv-gavel-stamp">GOING TWICE!!</span>
                          )}
                          <div className="tv-bid-label">CURRENT HIGH BID</div>
                          <div className="tv-bid-number">
                            {auction.currentBid > 0 ? `$${auction.currentBid}` : 'OPEN'}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">LEADER:</span>
                            {auction.highestBidderId ? renderSup(auction.highestBidderId) : 'No bids yet'}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">SELLER:</span>
                            {renderSup(auction.auctioneerId)}
                          </div>
                        </>
                      )}

                      {auction.kind === 'ONCE_AROUND' && (
                        <>
                          <div className="tv-bid-label">ONCE AROUND HIGH BID</div>
                          <div className="tv-bid-number">
                            {auction.currentBid > 0 ? `$${auction.currentBid}` : 'OPEN'}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">BIDDING:</span>
                            {renderSup(auction.turnQueue[auction.queueIndex])}
                          </div>
                          <div className="status-pills" style={{ marginTop: 8 }}>
                            {auction.turnQueue.map((pid, idx) => (
                              <span
                                key={pid}
                                className={`badge ${idx === auction.queueIndex ? 'badge-ink' : ''}`}
                              >
                                {renderSup(pid)}
                                {auction.actions[pid]
                                  ? auction.actions[pid].type === 'PASS'
                                    ? ' (PASS)'
                                    : ` ($${auction.actions[pid].amount})`
                                  : ''}
                              </span>
                            ))}
                          </div>
                        </>
                      )}

                      {auction.kind === 'HIDDEN' && !auction.rebid && (
                        <>
                          <div className="tv-bid-label">BLIND BIDS LOCKED</div>
                          <div className="tv-bid-number">
                            {auction.submittedPlayerIds.length} / {state.players.length}
                          </div>
                          <div className="status-pills" style={{ marginTop: 8 }}>
                            {sortPlayersAlphabetically(state.players).map((p) => {
                              const locked = auction.submittedPlayerIds.includes(p.id);
                              return (
                                <span key={p.id} className={`badge ${locked ? 'badge-ink' : ''}`}>
                                  <PlayerSup joinOrder={p.joinOrder} name={p.name} />:{' '}
                                  {locked ? '🔒 LOCKED' : '…'}
                                </span>
                              );
                            })}
                          </div>
                        </>
                      )}

                      {auction.kind === 'HIDDEN' && auction.rebid && (
                        <>
                          <span className="badge badge-alert tv-gavel-stamp">TIE REBID!</span>
                          <div className="tv-bid-label">HIGHEST REBID</div>
                          <div className="tv-bid-number">${auction.rebid.currentBid}</div>
                          <div className="tv-bid-sub">
                            <span className="muted">TIED:</span>
                            {auction.rebid.tiedPlayerIds.map((pid) => (
                              <span key={pid} style={{ marginRight: 6 }}>
                                {renderSup(pid)}
                              </span>
                            ))}
                          </div>
                        </>
                      )}

                      {auction.kind === 'FIXED_PRICE' && (
                        <>
                          <div className="tv-bid-label">FIXED PRICE</div>
                          <div className="tv-bid-number">
                            {auction.substep === 'SET_PRICE' ? 'SET $…' : `$${auction.price}`}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">
                              {auction.substep === 'SET_PRICE' ? 'SELLER:' : 'OFFERED TO:'}
                            </span>
                            {auction.substep === 'SET_PRICE'
                              ? renderSup(auction.auctioneerId)
                              : renderSup(auction.turnQueue[auction.queueIndex])}
                          </div>
                          {auction.substep === 'OFFER_AROUND' && (
                            <div className="status-pills" style={{ marginTop: 8 }}>
                              {auction.turnQueue.map((pid, idx) => (
                                <span
                                  key={pid}
                                  className={`badge ${idx === auction.queueIndex ? 'badge-ink' : ''}`}
                                >
                                  {renderSup(pid)}
                                  {auction.passedPlayerIds.includes(pid) ? ' (PASS)' : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </>
                      )}

                      {auction.kind === 'DOUBLE_OFFER' && (
                        <>
                          <div className="tv-bid-label">DOUBLE PAIRING OFFER</div>
                          <div className="tv-bid-number" style={{ fontSize: 'clamp(22px, 3vw, 32px)' }}>
                            {artist.name}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">DECIDING:</span>
                            {renderSup(auction.offerTurnPlayerId)}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">PASSED:</span>
                            <strong>
                              {auction.askedPlayerIds.length} / {state.players.length}
                            </strong>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </section>
              );
            })()
          ) : null}
        </main>

        {/* Right Side Rail (Market Board + Public Collector Wall) */}
        <aside className="tv-side-rail">
          <MarketBoard state={state} />

          <section className="panel tv-collector-wall" aria-label="Collectors overview">
            <div className="panel-header">
              <span>COLLECTORS ({state.players.length})</span>
              {state.config.publicCash && <span className="badge">PUBLIC CASH</span>}
            </div>
            <div className="tv-collector-grid">
              {state.players.map((p) => {
                const countsByArtist = ARTISTS.map((a) => ({
                  artist: a,
                  count: p.roundPaintings.filter((c) => c.artist === a.id).length,
                })).filter((x) => x.count > 0);
                const isTurn =
                  state.phase === 'AWAITING_CARD_PLAY' && state.currentTurnPlayerId === p.id;
                return (
                  <div key={p.id} className={`tv-collector-card ${isTurn ? 'is-turn' : ''}`}>
                    <div className="flex-row" style={{ justifyContent: 'space-between', gap: 6 }}>
                      <PlayerCard joinOrder={p.joinOrder} name={p.name} active={isTurn} />
                      <div className="flex-row" style={{ gap: 6 }}>
                        {(state.config.publicCash || state.phase === 'GAME_OVER') &&
                          p.cash !== null && (
                            <span className="badge badge-ink">${p.cash}</span>
                          )}
                        <span className="badge">🃏 {p.handCount}</span>
                      </div>
                    </div>
                    <div className="tv-collector-art">
                      {countsByArtist.length === 0 ? (
                        <span className="muted" style={{ fontSize: 11 }}>
                          No paintings bought this season
                        </span>
                      ) : (
                        countsByArtist.map(({ artist, count }) => (
                          <span key={artist.id} className="tv-art-chip">
                            <span className="color-pip" style={{ background: artist.accentColor }} />
                            {artist.shortName} ×{count}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
