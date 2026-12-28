import React, { useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import QRCode from 'qrcode';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo, getLocalizedSfxModeLabel, getLocalizedSfxModeTitle } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { sortPlayersByRevealedBid } from '../shared/engine';
import { SPRINGS, fireSaleConfetti } from '../shared/motion';
import { ActionPrompt, sortPlayersAlphabetically } from '../shared/prompts';
import { buildRoomJoinUrl } from '../shared/roomCode';
import { SfxMode, buildAuctionResultKey } from '../shared/sfxCues';
import { computeBidHeatLevel } from '../shared/stageFxEvents';
import { GameAction, RoomMeta, SanitizedGameState } from '../shared/types';
import { ViewMode } from '../shared/viewMode';

const BID_HEAT_WINDOW_MS = 4500;
const BID_CALLOUT_TTL_MS = 950;
const MAX_BID_CALLOUTS = 3;

interface BidCallout {
  id: number;
  text: string;
}
import { unlockAudio } from '../hooks/useChime';
import { TransportMode } from '../hooks/useGameRoom';
import { getUiThemeMeta, UiThemeId } from '../hooks/useUiTheme';
import { ActionPromptBanner } from './ActionPromptBanner';
import { LanguagePicker } from './LanguagePicker';
import { LastSaleCard } from './LastSaleCard';
import { MarketBoard } from './MarketBoard';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup } from './PlayerChip';
import { ThemePicker } from './ThemePicker';
import { TvClockwiseTableStrip } from './TvClockwiseTableStrip';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface TvBoardViewProps {
  state: SanitizedGameState;
  room: RoomMeta;
  roomCode: string | null;
  onLeaveRoom: () => void;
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
  roomCode,
  onLeaveRoom,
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
  const { locale, t } = useI18n();
  const { artists, artistMap } = useArtists();
  const themeMeta = getUiThemeMeta(theme);
  const [joinUrl, setJoinUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [openHeatLevel, setOpenHeatLevel] = useState<0 | 1 | 2 | 3>(0);
  const [bidCallouts, setBidCallouts] = useState<BidCallout[]>([]);
  const easelPulseControls = useAnimationControls();
  const heatAuctionKeyRef = useRef<string | null>(null);
  const heatLastBidRef = useRef<number>(0);
  const heatTimestampsRef = useRef<number[]>([]);
  const heatDecayTimerRef = useRef<number | null>(null);
  const calloutTimersRef = useRef<Map<number, number>>(new Map());
  const calloutSeqRef = useRef<number>(0);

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

  const controllerJoinUrl = buildRoomJoinUrl(
    joinUrl || 'http://localhost:5173',
    roomCode,
    'CONTROLLER'
  );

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

  const confettiInitRef = useRef(false);
  const lastCelebratedKeyRef = useRef<string | null>(null);
  const currentResultKey =
    isShowingSaleResult && state.lastAuctionResult
      ? buildAuctionResultKey(state.lastAuctionResult)
      : null;

  useEffect(() => {
    if (!confettiInitRef.current) {
      confettiInitRef.current = true;
      lastCelebratedKeyRef.current = currentResultKey;
      return;
    }
    if (state.phase === 'LOBBY') {
      lastCelebratedKeyRef.current = null;
      return;
    }
    if (!isShowingSaleResult || !state.lastAuctionResult || !currentResultKey) {
      return;
    }
    if (currentResultKey === lastCelebratedKeyRef.current) {
      return;
    }
    const result = state.lastAuctionResult;
    const isNoSale = result.price === 0 && result.winnerId === result.auctioneerId;
    lastCelebratedKeyRef.current = currentResultKey;
    if (!isNoSale) {
      fireSaleConfetti(artistMap[result.lotCards[0].artist]?.accentColor);
    }
  }, [state.phase, isShowingSaleResult, state.lastAuctionResult, currentResultKey, artistMap]);

  const openAuctionKey =
    !isShowingSaleResult && state.auction?.kind === 'OPEN'
      ? `${state.round}:OPEN:${state.auction.lotCards.map((c) => c.id).join(',')}`
      : null;
  const openCurrentBid = state.auction?.kind === 'OPEN' ? state.auction.currentBid : 0;
  const openHighestBidderId = state.auction?.kind === 'OPEN' ? state.auction.highestBidderId : null;

  useEffect(() => {
    const clearAllHeatTimers = () => {
      if (heatDecayTimerRef.current !== null) {
        window.clearTimeout(heatDecayTimerRef.current);
        heatDecayTimerRef.current = null;
      }
      calloutTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      calloutTimersRef.current.clear();
    };

    const scheduleDecay = () => {
      if (heatDecayTimerRef.current !== null) {
        window.clearTimeout(heatDecayTimerRef.current);
        heatDecayTimerRef.current = null;
      }
      if (heatTimestampsRef.current.length === 0) return;
      const oldest = heatTimestampsRef.current[0];
      const delay = Math.max(50, oldest + BID_HEAT_WINDOW_MS - Date.now() + 20);
      heatDecayTimerRef.current = window.setTimeout(() => {
        heatDecayTimerRef.current = null;
        const cutoff = Date.now() - BID_HEAT_WINDOW_MS;
        heatTimestampsRef.current = heatTimestampsRef.current.filter((t) => t > cutoff);
        setOpenHeatLevel(computeBidHeatLevel(heatTimestampsRef.current.length));
        scheduleDecay();
      }, delay);
    };

    if (!openAuctionKey) {
      if (heatAuctionKeyRef.current !== null) {
        clearAllHeatTimers();
        heatAuctionKeyRef.current = null;
        heatLastBidRef.current = 0;
        heatTimestampsRef.current = [];
        setOpenHeatLevel(0);
        setBidCallouts([]);
      }
      return;
    }

    if (heatAuctionKeyRef.current !== openAuctionKey) {
      clearAllHeatTimers();
      heatAuctionKeyRef.current = openAuctionKey;
      heatLastBidRef.current = openCurrentBid;
      heatTimestampsRef.current = [];
      setOpenHeatLevel(0);
      setBidCallouts([]);
      return;
    }

    if (openCurrentBid > heatLastBidRef.current) {
      const delta = openCurrentBid - heatLastBidRef.current;
      heatLastBidRef.current = openCurrentBid;
      const now = Date.now();
      heatTimestampsRef.current = [
        ...heatTimestampsRef.current.filter((t) => now - t <= BID_HEAT_WINDOW_MS),
        now,
      ];
      setOpenHeatLevel(computeBidHeatLevel(heatTimestampsRef.current.length));
      scheduleDecay();

      const bidder = openHighestBidderId
        ? state.players.find((pl) => pl.id === openHighestBidderId)
        : undefined;
      const calloutId = ++calloutSeqRef.current;
      const calloutText = bidder ? `P${bidder.joinOrder} +$${delta}!` : `+$${delta}!`;
      setBidCallouts((prev) => [...prev, { id: calloutId, text: calloutText }].slice(-MAX_BID_CALLOUTS));
      const removeTid = window.setTimeout(() => {
        calloutTimersRef.current.delete(calloutId);
        setBidCallouts((prev) => prev.filter((item) => item.id !== calloutId));
      }, BID_CALLOUT_TTL_MS);
      calloutTimersRef.current.set(calloutId, removeTid);

      void easelPulseControls.start({
        scale: [1, 1.03, 1],
        transition: { duration: 0.26, ease: 'easeOut' },
      });
    } else if (openCurrentBid < heatLastBidRef.current) {
      heatLastBidRef.current = openCurrentBid;
    }
  }, [openAuctionKey, openCurrentBid, openHighestBidderId, state.players, easelPulseControls]);

  useEffect(() => {
    return () => {
      if (heatDecayTimerRef.current !== null) {
        window.clearTimeout(heatDecayTimerRef.current);
        heatDecayTimerRef.current = null;
      }
      calloutTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      calloutTimersRef.current.clear();
    };
  }, []);

  const tvTopBar = (
    <header className="tv-topbar">
      <div className="tv-topbar-brand">
        <span className="tv-brand-title">
          <span aria-hidden="true">{themeMeta.icon} </span>{t('app.title')}
        </span>
        {state.phase !== 'LOBBY' ? (
          <span className="badge badge-ink tv-season-badge">
            {t('app.seasonBadgeSpaced', { round: state.round })}
          </span>
        ) : (
          <span className={`badge ${connected ? 'badge-ink' : 'badge-alert'}`}>
            {transport === 'OFFLINE'
              ? t('app.offline')
              : connected
                ? t('app.liveTvStage')
                : t('app.reconnecting')}
          </span>
        )}
        <span className="badge">
          {state.config.mode === 'STANDARD' ? t('app.modeStandard') : t('app.modeExpansion')}
        </span>
        {transport === 'ONLINE' && roomCode && (
          <span className="badge badge-accent tv-room-code-pill">
            {t('app.roomBadge', { code: roomCode })}
          </span>
        )}
      </div>

      <div className="tv-topbar-controls">
        <ViewModeSwitcher viewMode={viewMode} onChange={onChangeViewMode} compact />
        {state.phase === 'LOBBY' && transport === 'ONLINE' && (
          <button
            type="button"
            className="btn-sm"
            onClick={() => {
              unlockAudio();
              onLeaveRoom();
            }}
          >
            {t('lobby.switchRoom')}
          </button>
        )}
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
          {t('app.sfxShort')}
        </button>
        <button type="button" className="btn-sm" onClick={onOpenRules} title={t('app.rules')}>
          {t('app.rulesIcon')}
        </button>
        <LanguagePicker compact />
        <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
        {state.phase !== 'LOBBY' && isHost && room.canUndo && (
          <button type="button" className="btn-sm" onClick={onUndo}>
            {t('app.undo')}
          </button>
        )}
        {state.phase !== 'LOBBY' && isHost && state.activeTimer && !state.activeTimer.manualOnly && (
          <button
            type="button"
            className={`btn-sm ${state.activeTimer.paused ? 'btn-primary' : ''}`}
            onClick={onTogglePause}
          >
            {state.activeTimer.paused ? t('app.resume') : t('app.pause')}
          </button>
        )}
        {state.phase !== 'LOBBY' && isHost && (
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
  );

  // =========================================================================
  // TV LOBBY STAGE (Jackbox-style scan-to-join hero screen)
  // =========================================================================
  if (state.phase === 'LOBBY') {
    return (
      <div className="tv-shell">
        {tvTopBar}
        <div className="tv-lobby-grid">
          <section className="panel tv-qr-card" aria-label={t('tv.scanAria')}>
            <span className="badge badge-accent tv-kicker-badge">
              {t('tv.scanControllerBadge')}
            </span>
            {room.easterEgg?.active && (
              <span className="badge badge-ink easter-egg-tv-badge">
                {room.easterEgg.badge} {room.easterEgg.label}
              </span>
            )}
            <h1 className="tv-lobby-heading">{t('tv.grabYourPhone')}</h1>
            {transport === 'ONLINE' && roomCode && (
              <div className="tv-room-code-display">
                <span className="room-code-label">{t('tv.roomCodePrompt')}</span>
                <span className="room-code-value">{roomCode}</span>
              </div>
            )}
            <div className="tv-qr-frame">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={t('tv.qrAlt', { url: controllerJoinUrl })}
                  className="tv-qr-img"
                />
              ) : (
                <div className="tv-qr-placeholder">{t('lobby.qrGenerating')}</div>
              )}
            </div>
            <div className="tv-join-url">{controllerJoinUrl}</div>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              {t('tv.joinHint')}
            </p>
          </section>

          <section className="panel tv-roster-panel" aria-label={t('collectors.aria')}>
            <div className="panel-header">
              <span style={{ fontSize: 16 }}>{t('tv.collectorsInRoom')}</span>
              <span className="badge badge-ink">
                {t('tv.seatedCount', { count: room.players.length, max: room.maxPlayers })}
              </span>
            </div>

            <div className="tv-collector-lobby-grid">
              {room.players.length === 0 ? (
                <div className="tv-empty-slot">{t('tv.waitingScanIn')}</div>
              ) : (
                room.players.map((p, idx) => (
                  <div key={p.id} className={`tv-lobby-seat ${p.connected ? '' : 'is-offline'}`}>
                    <PlayerCard joinOrder={p.joinOrder} name={p.name} active={idx === 0} />
                    <div className="flex-row" style={{ gap: 6 }}>
                      {idx === 0 && <span className="badge badge-ink">{t('app.first')}</span>}
                      {p.isHost && <span className="badge badge-accent">{t('app.host')}</span>}
                      {p.isTestPlayer && <span className="badge">{t('app.bot')}</span>}
                      {!p.connected && !p.isTestPlayer && <span className="badge badge-alert">{t('app.off')}</span>}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="tv-lobby-settings-summary">
              <span>
                {t('tv.settingsMode')}{' '}
                <strong>
                  {room.config.mode === 'STANDARD' ? t('app.modeStandard') : t('app.modeExpansion')}
                </strong>{' '}
                ({room.minPlayers}–{room.maxPlayers}P)
              </span>
              <span>
                {t('tv.settingsCash')} <strong>${room.config.startingCash}</strong>
              </span>
              <span>
                {t('tv.settingsLimit')} <strong>{t('tv.cardsUnit', { count: room.config.fifthCardLimit })}</strong>
              </span>
              <span>
                {t('tv.settingsPacing')}{' '}
                <strong>
                  {room.config.timersEnabled
                    ? t('tv.pacingTimed', {
                        speed:
                          room.config.timerSpeed === 'FAST'
                            ? t('tv.speedFast')
                            : t('tv.speedNormal'),
                      })
                    : t('tv.pacingRelaxed')}
                </strong>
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
                    ? t('tv.openSeason1', { count: room.players.length })
                    : t('tv.needMoreCollectors', { count: room.minPlayers - room.players.length })}
                </button>
              ) : (
                <div className="flex-row" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {t('tv.hostPhoneHint')}
                  </span>
                  {!room.hostClaimed && transport === 'ONLINE' ? (
                    <button
                      type="button"
                      className="btn-sm btn-primary"
                      onClick={() => {
                        unlockAudio();
                        onClaimHost('');
                      }}
                    >
                      {t('lobby.claimHostFree')}
                    </button>
                  ) : !pinOpen ? (
                    <button type="button" className="btn-sm" onClick={() => setPinOpen(true)}>
                      {t('lobby.hostPin')}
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
                        placeholder={t('tv.pinPlaceholder')}
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        style={{ width: 90, minHeight: 34 }}
                      />
                      <button type="submit" className="btn-sm btn-primary">
                        {t('lobby.unlock')}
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
      <section className="tv-artist-strip" aria-label={t('market.countsAria')}>
        {artists.map((a) => {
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
                {isDanger && <span className="badge badge-alert">{t('tv.oneLeft')}</span>}
              </div>
            </div>
          );
        })}
      </section>

      <TvClockwiseTableStrip state={state} />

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
              const artist = artistMap[result.lotCards[0].artist];
              const auctionInfo = getLocalizedAuctionInfo(result.auctionType, locale);
              const winner = state.players.find((p) => p.id === result.winnerId);
              const seller = state.players.find((p) => p.id === result.auctioneerId);
              const nextPlayer = state.players.find((p) => p.id === state.currentTurnPlayerId);
              const isNoSale = result.price === 0 && result.winnerId === result.auctioneerId;
              return (
                <section
                  className={`panel tv-stage-card tv-sold-stage ${isNoSale ? 'is-no-sale' : 'is-sold anim-shockwave'}`}
                  style={{ borderLeft: `10px solid ${artist.accentColor}` }}
                >
                  <div className="tv-stage-eyebrow">
                    <span className={`badge ${isNoSale ? '' : 'badge-accent'}`}>
                      {isNoSale ? t('badge.noSale') : t('arena.soldBadge')}
                    </span>
                    <span className="badge">
                      {auctionInfo.symbol} {auctionInfo.name}
                    </span>
                  </div>

                  <div className="tv-easel-hero">
                    <div className="tv-easel-cards" key={result.lotCards.map((c) => c.id).join(',')}>
                      {result.lotCards.map((c, idx) => {
                        const isDouble = result.lotCards.length === 2;
                        return (
                          <motion.div
                            key={c.id}
                            className={isDouble ? 'anim-card-shimmer' : undefined}
                            style={{ display: 'inline-flex', borderRadius: 18 }}
                            initial={
                              isDouble
                                ? { opacity: 0, x: idx === 0 ? -24 : 24, y: 18, scale: 0.92, rotate: idx === 0 ? -8 : 8 }
                                : { opacity: 0, y: 26, scale: 0.9, rotate: -3 }
                            }
                            animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
                            transition={SPRINGS.card}
                          >
                            <PaintingCard card={c} size="large" highlighted />
                          </motion.div>
                        );
                      })}
                    </div>

                    <div className="tv-bid-callout">
                      <div className={`tv-bid-number ${isNoSale ? '' : 'anim-gavel-slam'}`}>
                        {isNoSale ? '$0' : `$${result.price}`}
                      </div>
                      <div className="tv-bid-sub">
                        <span className="muted">{t('arena.winner')}</span>
                        {winner ? (
                          <PlayerCard joinOrder={winner.joinOrder} name={winner.name} active />
                        ) : (
                          '—'
                        )}
                      </div>
                      <div className="tv-bid-sub">
                        <span className="muted">{t('arena.paidTo')}</span>
                        {isNoSale ? (
                          <strong>{t('tv.freeKeeps')}</strong>
                        ) : result.paidToBank ? (
                          <strong>{t('app.bank')}</strong>
                        ) : seller ? (
                          <PlayerCard joinOrder={seller.joinOrder} name={seller.name} />
                        ) : (
                          '—'
                        )}
                      </div>
                      {result.hiddenBidsRevealed && (
                        <div className="last-sale-bids" style={{ marginTop: 8 }}>
                          <span className="last-sale-bids-label">{t('arena.bidsLabel')}</span>
                          {sortPlayersByRevealedBid(
                            state.players,
                            result.hiddenBidsRevealed,
                            result.auctioneerId,
                            result.winnerId
                          ).map((p) => (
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
                        <span>{t('tv.seasonCompleteReady', { round: state.round })}</span>
                      ) : nextPlayer ? (
                        <>
                          <span className="muted">{t('arena.nextToChoose')}</span>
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
                        {state.phase === 'ROUND_SUMMARY' ? t('tv.viewPayouts') : t('arena.nextTurn')}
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
                    <span className="badge badge-ink">{t('tv.choosingNext')}</span>
                    <div className="tv-pick-hero">
                      {picker && (
                        <PlayerCard
                          joinOrder={picker.joinOrder}
                          name={picker.name}
                          active
                        />
                      )}
                      <span className="muted" style={{ fontSize: 16 }}>
                        {t('tv.pickFromPhone')}
                      </span>
                    </div>
                    <div className="turn-rail" aria-label={t('arena.turnRailAria')}>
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
                              suffix={idx === 0 ? t('app.now') : idx === 1 ? t('app.next') : undefined}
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
              const artist = artistMap[lotCards[0].artist];
              const auctionLabel =
                auction.kind === 'DOUBLE_OFFER'
                  ? getLocalizedAuctionInfo('DOUBLE', locale)
                  : getLocalizedAuctionInfo(auction.kind, locale);

              const openHeatClass =
                auction.kind === 'OPEN' && openHeatLevel > 0 ? `bid-heat-${openHeatLevel}` : '';
              return (
                <section
                  className={`panel tv-stage-card ${openHeatClass}`.trim()}
                  style={{ borderLeft: `10px solid ${artist.accentColor}` }}
                >
                  <div className="tv-stage-eyebrow">
                    <span className="tv-auction-title">
                      {auctionLabel.symbol} {auctionLabel.loudTitle}
                    </span>
                    <span className="badge badge-ink">
                      {lotCards.length > 1 ? t('arena.doubleLot') : t('arena.singleLot')}
                    </span>
                  </div>

                  <div className="tv-easel-hero">
                    <motion.div
                      className="tv-easel-cards"
                      key={lotCards.map((c) => c.id).join(',')}
                      animate={auction.kind === 'OPEN' ? easelPulseControls : undefined}
                    >
                      {lotCards.map((c, idx) => {
                        const isDouble = lotCards.length === 2;
                        return (
                          <motion.div
                            key={c.id}
                            className={isDouble || auction.kind === 'DOUBLE_OFFER' ? 'anim-card-shimmer' : undefined}
                            style={{ display: 'inline-flex', borderRadius: 18 }}
                            initial={
                              isDouble
                                ? { opacity: 0, x: idx === 0 ? -24 : 24, y: 20, scale: 0.9, rotate: idx === 0 ? -8 : 8 }
                                : { opacity: 0, y: 32, scale: 0.9, rotate: -3 }
                            }
                            animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
                            transition={SPRINGS.card}
                          >
                            <PaintingCard card={c} size="large" highlighted revealFlip />
                          </motion.div>
                        );
                      })}
                    </motion.div>

                    <div className="tv-bid-callout">
                      {auction.kind === 'OPEN' && (
                        <>
                          {auction.gavelStage === 1 && (
                            <span className="badge badge-alert tv-gavel-stamp anim-gavel-once">{t('arena.goingOnce')}</span>
                          )}
                          {auction.gavelStage === 2 && (
                            <span className="badge badge-alert tv-gavel-stamp anim-gavel-twice">{t('arena.goingTwice')}</span>
                          )}
                          {openHeatLevel >= 2 && (
                            <span
                              key={`heat-${openHeatLevel}`}
                              className={`badge bid-heat-badge ${openHeatLevel >= 3 ? 'badge-alert is-war' : 'badge-accent'}`}
                              role="status"
                              aria-live="polite"
                            >
                              {openHeatLevel >= 3 ? t('stageFx.biddingWar') : t('stageFx.heatingUp')}
                            </span>
                          )}
                          <div style={{ position: 'relative' }}>
                            {bidCallouts.length > 0 && (
                              <div className="bid-war-callout-layer" aria-hidden="true">
                                {bidCallouts.map((c) => (
                                  <span key={c.id} className="bid-war-callout">
                                    {c.text}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="tv-bid-label">{t('tv.highBidLabel')}</div>
                            <motion.div
                              key={auction.currentBid}
                              className="tv-bid-number"
                              initial={{ scale: 1.2, y: -3 }}
                              animate={{ scale: 1, y: 0 }}
                              transition={SPRINGS.gavel}
                            >
                              {auction.currentBid > 0 ? `$${auction.currentBid}` : t('tv.openWord')}
                            </motion.div>
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">{t('arena.leader')}</span>
                            {auction.highestBidderId ? renderSup(auction.highestBidderId) : t('arena.noBidsYet')}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">{t('tv.sellerLabel')}</span>
                            {renderSup(auction.auctioneerId)}
                          </div>
                          {(() => {
                            const stillIn = state.players.filter(
                              (p) =>
                                p.id !== auction.highestBidderId &&
                                !auction.passedPlayerIds.includes(p.id)
                            );
                            const passedTotal = auction.highestBidderId
                              ? state.players.length - 1
                              : state.players.length;
                            return (
                              <>
                                {stillIn.length > 0 && (
                                  <div className="status-pills" style={{ marginTop: 8, alignItems: 'center' }}>
                                    <span className="muted" style={{ fontSize: 12 }}>
                                      {t('arena.waitingPassList')}
                                    </span>
                                    {stillIn.map((p) => (
                                      <span key={p.id} className="badge badge-accent">
                                        <PlayerSup joinOrder={p.joinOrder} name={p.name} />
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div className="status-pills" style={{ marginTop: 6, alignItems: 'center' }}>
                                  <span className="badge">
                                    {t('arena.passedCount', {
                                      count: auction.passedPlayerIds.length,
                                      total: passedTotal,
                                    })}
                                  </span>
                                  {auction.passedPlayerIds.map((pid) => (
                                    <span key={pid} className="badge">
                                      {renderSup(pid)} {t('arena.passTag')}
                                    </span>
                                  ))}
                                </div>
                              </>
                            );
                          })()}
                        </>
                      )}

                      {auction.kind === 'ONCE_AROUND' && (
                        <>
                          <div className="tv-bid-label">{t('tv.onceHighBidLabel')}</div>
                          <div className="tv-bid-number">
                            {auction.currentBid > 0 ? `$${auction.currentBid}` : t('tv.openWord')}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">{t('tv.biddingLabel')}</span>
                            {renderSup(auction.turnQueue[auction.queueIndex])}
                          </div>
                          <div className="status-pills" style={{ marginTop: 8 }}>
                            {auction.turnQueue.map((pid, idx) => (
                              <span
                                key={pid}
                                className={`badge ${idx === auction.queueIndex ? 'badge-ink anim-spotlight-pulse' : ''}`}
                              >
                                {renderSup(pid)}
                                {auction.actions[pid]
                                  ? auction.actions[pid].type === 'PASS'
                                    ? ` ${t('arena.passTag')}`
                                    : ` ($${auction.actions[pid].amount})`
                                  : ''}
                              </span>
                            ))}
                          </div>
                        </>
                      )}

                      {auction.kind === 'HIDDEN' && !auction.rebid && (
                        <>
                          <div className="tv-bid-label">{t('tv.blindLockedLabel')}</div>
                          <div className="tv-bid-number">
                            {auction.submittedPlayerIds.length} / {state.players.length}
                          </div>
                          <div className="status-pills" style={{ marginTop: 8 }}>
                            {sortPlayersAlphabetically(state.players).map((p) => {
                              const locked = auction.submittedPlayerIds.includes(p.id);
                              return (
                                <span key={p.id} className={`badge ${locked ? 'badge-ink' : ''}`}>
                                  <PlayerSup joinOrder={p.joinOrder} name={p.name} />:{' '}
                                  {locked ? `🔒 ${t('arena.blindLockedState')}` : '…'}
                                </span>
                              );
                            })}
                          </div>
                        </>
                      )}

                      {auction.kind === 'HIDDEN' && auction.rebid && (
                        <>
                          <span className="badge badge-alert tv-gavel-stamp">{t('tv.tieRebidStamp')}</span>
                          <div className="tv-bid-label">{t('tv.highestRebidLabel')}</div>
                          <div className="tv-bid-number">${auction.rebid.currentBid}</div>
                          <div className="tv-bid-sub">
                            <span className="muted">{t('tv.tiedLabel')}</span>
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
                          <div className="tv-bid-label">{t('tv.fixedPriceLabel')}</div>
                          <div
                            key={auction.substep === 'OFFER_AROUND' ? `price-${auction.price}` : 'set-price'}
                            className={`tv-bid-number ${auction.substep === 'OFFER_AROUND' ? 'anim-price-stamp' : ''}`}
                          >
                            {auction.substep === 'SET_PRICE' ? t('tv.setPriceDots') : `$${auction.price}`}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">
                              {auction.substep === 'SET_PRICE' ? t('tv.sellerLabel') : t('arena.offeredTo')}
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
                                  {auction.passedPlayerIds.includes(pid) ? ` ${t('arena.passTag')}` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </>
                      )}

                      {auction.kind === 'DOUBLE_OFFER' && (
                        <>
                          <div className="tv-bid-label">{t('tv.doublePairingLabel')}</div>
                          <div className="tv-bid-number" style={{ fontSize: 'clamp(22px, 3vw, 32px)' }}>
                            {artist.name}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">{t('tv.decidingLabel')}</span>
                            {renderSup(auction.offerTurnPlayerId)}
                          </div>
                          <div className="tv-bid-sub">
                            <span className="muted">{t('tv.passedLabel')}</span>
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

          <section className="panel tv-collector-wall" aria-label={t('collectors.aria')}>
            <div className="panel-header">
              <span>{t('collectors.title', { count: state.players.length })}</span>
              {state.config.publicCash && <span className="badge">{t('tv.publicCash')}</span>}
            </div>
            <div className="tv-collector-grid">
              {state.players.map((p) => {
                const countsByArtist = artists.map((a) => ({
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
                          {t('tv.noPaintingsSeason')}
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
