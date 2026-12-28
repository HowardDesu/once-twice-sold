import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useArtists } from '../context/ArtistContext';
import { groupArtByArtist, parseArtPackJson, serializeArtPack } from '../shared/artPackIO';
import { ART_PACKS } from '../shared/constants';
import { LIST_ITEM_SPRING, SPRINGS } from '../shared/motion';
import { buildRoomJoinUrl } from '../shared/roomCode';
import { ArtistId, ArtPackId, GameConfig, RoomMeta } from '../shared/types';
import { resizeImageToDataUrl } from '../hooks/imageResize';
import { unlockAudio } from '../hooks/useChime';
import { TransportMode } from '../hooks/useGameRoom';
import { useStoredName } from '../hooks/useStoredName';
import { getUiThemeMeta, UiThemeId } from '../hooks/useUiTheme';
import { ActionPrompt } from '../shared/prompts';
import { getLocalizedSfxModeLabel, getLocalizedSfxModeTitle, TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { SfxMode } from '../shared/sfxCues';
import { ViewMode } from '../shared/viewMode';
import { ActionPromptBanner } from './ActionPromptBanner';
import { LanguagePicker } from './LanguagePicker';
import { LobbyQrCard } from './LobbyQrCard';
import { PlayerCard } from './PlayerChip';
import { ThemePicker } from './ThemePicker';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface LobbyViewProps {
  prompt: ActionPrompt;
  transport: TransportMode;
  onChangeTransport: (m: TransportMode) => void;
  roomCode: string | null;
  onLeaveRoom: () => void;
  connected: boolean;
  playerId: string | null;
  isHost: boolean;
  room: RoomMeta;
  sfxMode: SfxMode;
  onCycleSfxMode: () => void;
  onOpenSoundboard: () => void;
  onOpenRules: () => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  theme: UiThemeId;
  onSelectTheme: (theme: UiThemeId) => void;
  onJoin: (name: string) => void;
  onClaimHost: (pin: string) => void;
  onTransferHost: (targetPlayerId: string) => void;
  onSetRoomPin: (pin: string) => void;
  onUpdateConfig: (patch?: Partial<GameConfig>, hotSeatEnabled?: boolean) => void;
  onAddTestPlayer: (name?: string) => void;
  onRemovePlayer: (playerId: string) => void;
  onReorderPlayers: (playerIds: string[]) => void;
  onReindexPlayers: () => void;
  onUploadArt: (artistId: ArtistId | undefined, images: Array<{ id: string; title: string; dataUrl: string }>) => void;
  onClearArt: (options?: { artistId?: ArtistId; artId?: string }) => void;
  onAssignArt?: (artId: string, artistId: ArtistId | undefined) => void;
  onReloadEasterEggArt?: () => void;
  onStartGame: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  prompt,
  transport,
  onChangeTransport,
  roomCode,
  onLeaveRoom,
  connected,
  playerId,
  isHost,
  room,
  sfxMode,
  onCycleSfxMode,
  onOpenSoundboard,
  onOpenRules,
  viewMode,
  onChangeViewMode,
  theme,
  onSelectTheme,
  onJoin,
  onClaimHost,
  onTransferHost,
  onSetRoomPin,
  onUpdateConfig,
  onAddTestPlayer,
  onRemovePlayer,
  onReorderPlayers,
  onReindexPlayers,
  onUploadArt,
  onClearArt,
  onAssignArt,
  onReloadEasterEggArt,
  onStartGame,
}) => {
  const { locale, t } = useI18n();
  const { artists, artistMap } = useArtists();
  const themeMeta = getUiThemeMeta(theme);
  const { name: nameInput, setName: setNameInput, saveName } = useStoredName();
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [roomPinInput, setRoomPinInput] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);
  const [artArtist, setArtArtist] = useState<string>('ALL');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [packStatus, setPackStatus] = useState<string | null>(null);
  const importPackInputRef = useRef<HTMLInputElement | null>(null);
  const [joinUrl, setJoinUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );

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
      .catch(() => {
        // Fallback stays window.location.origin
      });
    return () => {
      cancelled = true;
    };
  }, [transport]);

  const joined = playerId !== null;
  const canStart =
    room.players.length >= room.minPlayers && room.players.length <= room.maxPlayers;
  const roomJoinUrl =
    transport === 'ONLINE' && roomCode ? buildRoomJoinUrl(joinUrl, roomCode) : joinUrl;

  const artCountsByArtist = artists.reduce<Record<ArtistId, number>>((acc, artist) => {
    acc[artist.id] = 0;
    return acc;
  }, {} as Record<ArtistId, number>);
  let unassignedArtCount = 0;
  for (const img of room.customArt) {
    if (img.artistId && img.artistId in artCountsByArtist) {
      artCountsByArtist[img.artistId] += 1;
    } else {
      unassignedArtCount += 1;
    }
  }
  const matchedArtistCount = artists.filter((a) => artCountsByArtist[a.id] > 0).length;
  const filteredArt =
    artArtist === 'ALL'
      ? room.customArt
      : room.customArt.filter((img) => img.artistId === artArtist);
  const selectedArtistDef =
    artArtist === 'ALL' ? null : artistMap[artArtist as ArtistId] ?? null;
  const selectedArtistCount = selectedArtistDef ? artCountsByArtist[selectedArtistDef.id] : 0;
  const dynamicArtDistributionNote = `${artists.map((a) => `${a.baseCount} ${a.name}`).join(' · ')} = 70 ${t('lobby.artDistributionSuffix')}`;

  const handleCopyCode = async () => {
    if (!roomCode || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 1600);
    } catch {
      setCodeCopied(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    const clean = saveName(nameInput);
    if (!clean) return;
    onJoin(clean);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    onClaimHost(pinInput);
    setPinInput('');
    setPinOpen(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    setPackStatus(null);
    try {
      const processed: Array<{ id: string; title: string; dataUrl: string }> = [];
      for (const file of files.slice(0, 70)) {
        processed.push(await resizeImageToDataUrl(file));
      }
      const targetArtist = artArtist === 'ALL' ? undefined : (artArtist as ArtistId);
      onUploadArt(targetArtist, processed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t('lobby.failedProcessImages'));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleExportPack = () => {
    if (room.customArt.length === 0) return;
    setUploadError(null);
    try {
      const json = serializeArtPack(room.customArt);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'once-twice-sold-art-pack.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setPackStatus(t('lobby.exportedPack', { count: room.customArt.length }));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t('lobby.failedExportPack'));
    }
  };

  const handleImportPackChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setPackStatus(null);
    try {
      const raw = await file.text();
      const parsed = parseArtPackJson(raw, {
        artistOverrides: room.easterEgg?.artists,
      });
      if (!parsed.ok) {
        setUploadError(parsed.error);
        return;
      }
      onClearArt();
      for (const group of groupArtByArtist(parsed.items)) {
        onUploadArt(group.artistId, group.images);
      }
      const skippedNote = parsed.skipped > 0 ? t('lobby.skippedSuffix', { count: parsed.skipped }) : '';
      setPackStatus(
        t('lobby.importedPack', {
          name: parsed.packName,
          count: parsed.items.length,
          skipped: skippedNote,
        })
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t('lobby.failedReadPack'));
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="lobby-page">
      <motion.div
        className="lobby-card"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={SPRINGS.card}
      >
        <div className="lobby-head">
          <div className="lobby-head-title">
            <h1 className="lobby-title">
              <span aria-hidden="true">{themeMeta.icon} </span>{t('app.title')}
            </h1>
            <p className="lobby-subtitle">
              {room.roomName === 'PRIVATE GALLERY'
                ? t('lobby.roomPrivateGallery')
                : room.roomName === 'OFFLINE SANDBOX'
                  ? t('lobby.roomOfflineSandbox')
                  : room.roomName}{' '}
              · {t(`theme.${theme}.label` as TranslationKey)}
            </p>
          </div>
          <div className="lobby-head-theme">
            <LanguagePicker compact />
            <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
          </div>
        </div>
        <div className="flex-row lobby-meta-row">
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
            title={t('app.auditionSfxTitle')}
          >
            {t('app.testSfxFull')}
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={onOpenRules}
            title={t('app.openRulesLobbyTitle')}
          >
            {t('app.rulesIcon')}
          </button>
          <span className={`badge ${connected ? 'badge-ink' : 'badge-alert'}`}>
            {transport === 'OFFLINE'
              ? t('app.offlineLocal')
              : connected
                ? t('app.liveRoom')
                : t('app.connecting')}
          </span>
        </div>

        <div className="flex-row" style={{ justifyContent: 'center', marginTop: 12, marginBottom: 14 }}>
          <ViewModeSwitcher viewMode={viewMode} onChange={onChangeViewMode} />
        </div>

        <div className="lobby-strip" aria-hidden="true">
          {artists.map((a) => (
            <div key={a.id} className="lobby-strip-swatch" style={{ background: a.accentColor }} title={a.name} />
          ))}
        </div>

        <AnimatePresence initial={false}>
          {room.easterEgg?.active && (
            <motion.div
              key="easter-egg-banner"
              className="easter-egg-banner"
              role="status"
              initial={{ opacity: 0, scale: 0.9, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -6 }}
              transition={SPRINGS.gavel}
            >
              <div className="easter-egg-banner-main">
                <span className="badge badge-accent">{room.easterEgg.badge}</span>
                <span className="easter-egg-banner-label">{room.easterEgg.label}</span>
              </div>
              <div className="easter-egg-banner-actions">
                {room.easterEgg.photoPackStatus === 'LOADING' && (
                  <span className="badge">{t('easterEgg.photosLoading')}</span>
                )}
                {room.easterEgg.photoPackStatus === 'LOADED' && (
                  <>
                    <span className="badge badge-ink">
                      {t('easterEgg.photosLoaded', { count: room.easterEgg.photoPackCount ?? 0 })}
                    </span>
                    <span
                      className={`badge ${matchedArtistCount === artists.length ? 'badge-ink' : 'badge-alert'}`}
                    >
                      {matchedArtistCount === artists.length
                        ? t('easterEgg.artistsMatched', {
                            matched: matchedArtistCount,
                            total: artists.length,
                          })
                        : t('easterEgg.artistsMatchedWarn', {
                            matched: matchedArtistCount,
                            total: artists.length,
                          })}
                    </span>
                  </>
                )}
                {room.easterEgg.photoPackStatus === 'ERROR' && (
                  <span className="badge badge-alert">{t('easterEgg.photosError')}</span>
                )}
                {isHost && room.easterEgg.hasPhotoPackUrl && onReloadEasterEggArt && (
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={room.easterEgg.photoPackStatus === 'LOADING'}
                    onClick={() => {
                      unlockAudio();
                      onReloadEasterEggArt();
                    }}
                  >
                    {t('easterEgg.reloadPhotos')}
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {transport === 'ONLINE' && roomCode && (
          <div className="room-code-banner">
            <div className="room-code-banner-left">
              <span className="room-code-label">{t('lobby.roomCodeLabel')}</span>
              <span className="room-code-value">{roomCode}</span>
            </div>
            <div className="flex-row" style={{ gap: 6 }}>
              <button type="button" className="btn-sm" onClick={handleCopyCode}>
                {codeCopied ? t('app.copied') : t('lobby.copyCode')}
              </button>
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
            </div>
          </div>
        )}

        <div style={{ marginBottom: 14 }}>
          <ActionPromptBanner prompt={prompt} players={room.players} />
        </div>

        {/* Kahoot-style name entry */}
        {!joined ? (
          <form onSubmit={handleJoinSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="player-name">
                {t('lobby.collectorName')}
              </label>
              <input
                id="player-name"
                type="text"
                maxLength={20}
                placeholder={t('lobby.namePlaceholder')}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                autoFocus
              />
            </div>
            <button type="submit" className="btn-primary" disabled={!nameInput.trim() || !connected}>
              {t('lobby.enterGallery')}
            </button>
          </form>
        ) : (
          <div>
            <div className="panel-header">
              <span>{t('lobby.waitingForHost')}</span>
              <span className="badge">
                {t('lobby.seatsCount', { count: room.players.length, max: room.maxPlayers })}
              </span>
            </div>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 11 }}>
              {t('lobby.summaryLine', {
                mode: room.config.mode === 'STANDARD' ? t('app.modeStandard') : t('app.modeExpansion'),
                min: room.minPlayers,
                max: room.maxPlayers,
                cash: room.config.startingCash,
                limit: room.config.fifthCardLimit,
                art:
                  room.customArtCount > 0
                    ? t('lobby.artCustom', { count: room.customArtCount })
                    : t('lobby.artPlaceholder'),
              })}
            </p>
            {viewMode === 'CONTROLLER' && (
              <div className="controller-lobby-callout">
                {t('lobby.controllerSeatedCallout')}
              </div>
            )}
          </div>
        )}

        {/* Roster */}
        {room.players.length > 0 && (
          <div
            className="flex-row"
            style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}
          >
            <span
              className="muted"
              style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em' }}
            >
              {t('lobby.playerTags')}
            </span>
            {isHost && room.players.length >= 1 && (
              <div className="flex-row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn-sm"
                  style={{ minHeight: 28, padding: '2px 8px', fontSize: 11 }}
                  disabled={room.players.every((p, idx) => p.joinOrder === idx + 1)}
                  title={t('lobby.reindexTagsTitle')}
                  onClick={onReindexPlayers}
                >
                  {t('lobby.reindexTags', { count: room.players.length })}
                </button>
                {room.players.length >= 2 && (
                  <button
                    type="button"
                    className="btn-sm"
                    style={{ minHeight: 28, padding: '2px 8px', fontSize: 11 }}
                    onClick={() => {
                      const ids = room.players.map((p) => p.id);
                      for (let i = ids.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [ids[i], ids[j]] = [ids[j], ids[i]];
                      }
                      onReorderPlayers(ids);
                    }}
                  >
                    {t('lobby.randomizeOrder')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <div className="roster-list">
          <AnimatePresence mode="popLayout" initial={false}>
            {room.players.length === 0 ? (
              <motion.div
                key="roster-empty"
                className="roster-item muted"
                style={{ justifyContent: 'center' }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              >
                {t('lobby.noCollectors')}
              </motion.div>
            ) : (
              room.players.map((p, idx) => {
                const swapWith = (targetIdx: number) => {
                  if (targetIdx < 0 || targetIdx >= room.players.length) return;
                  const ids = room.players.map((pl) => pl.id);
                  [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];
                  onReorderPlayers(ids);
                };
                return (
                  <motion.div
                    key={p.id}
                    layout="position"
                    variants={LIST_ITEM_SPRING}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                    transition={{ layout: SPRINGS.snappy }}
                    className="roster-item"
                  >
                    <div className="flex-row" style={{ gap: 6 }}>
                      {idx === 0 && (
                        <span className="badge badge-accent" title={t('lobby.opensSeason1Title')}>
                          {t('app.first')}
                        </span>
                      )}
                      <PlayerCard joinOrder={p.joinOrder} name={p.name} />
                      {p.id === playerId && <span className="badge badge-ink">{t('app.you')}</span>}
                      {p.isHost && <span className="badge badge-accent">{t('app.host')}</span>}
                      {p.isTestPlayer && <span className="badge">{t('app.bot')}</span>}
                      {!p.connected && <span className="badge badge-alert">{t('app.offline')}</span>}
                    </div>
                    {isHost && (
                      <div className="roster-order-btns">
                        {room.players.length >= 2 && (
                          <>
                            <button
                              type="button"
                              className="btn-sm"
                              style={{ minHeight: 28, padding: '2px 7px', fontSize: 11 }}
                              disabled={idx === 0}
                              title={t('lobby.moveEarlierTitle')}
                              aria-label={t('lobby.moveUpAria', { name: p.name })}
                              onClick={() => swapWith(idx - 1)}
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              className="btn-sm"
                              style={{ minHeight: 28, padding: '2px 7px', fontSize: 11 }}
                              disabled={idx === room.players.length - 1}
                              title={t('lobby.moveLaterTitle')}
                              aria-label={t('lobby.moveDownAria', { name: p.name })}
                              onClick={() => swapWith(idx + 1)}
                            >
                              ▼
                            </button>
                          </>
                        )}
                        {isHost &&
                          transport === 'ONLINE' &&
                          !p.isTestPlayer &&
                          !p.isHost &&
                          p.connected && (
                            <button
                              type="button"
                              className="btn-sm"
                              style={{ minHeight: 28, padding: '2px 7px', fontSize: 11 }}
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
                        <button
                          type="button"
                          className="btn-sm btn-danger"
                          onClick={() => onRemovePlayer(p.id)}
                        >
                          {t('lobby.remove')}
                        </button>
                      </div>
                    )}
                  </motion.div>
                );
              })
            )}
          </AnimatePresence>
        </div>

        {/* Mode & Host PIN triggers */}
        {transport === 'ONLINE' && roomJoinUrl && (
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'center' }}>
            <LobbyQrCard
              joinUrl={roomJoinUrl}
              compact
              darkColor={themeMeta.qrDark}
              lightColor={themeMeta.qrLight}
            />
          </div>
        )}

        <div className="flex-row" style={{ marginTop: 12, justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn-sm btn-ghost"
            onClick={() => {
              unlockAudio();
              onChangeTransport(transport === 'ONLINE' ? 'OFFLINE' : 'ONLINE');
            }}
          >
            {transport === 'ONLINE' ? t('lobby.switchOffline') : t('lobby.switchOnline')}
          </button>

          {!isHost && transport === 'ONLINE' && (
            !room.hostClaimed ? (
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
            ) : (
              <button type="button" className="btn-sm" onClick={() => setPinOpen((v) => !v)}>
                {t('lobby.hostPin')}
              </button>
            )
          )}
        </div>

        {pinOpen && !isHost && room.hostClaimed && (
          <form onSubmit={handlePinSubmit} className="bid-row" style={{ marginTop: 10 }}>
            <input
              type="password"
              placeholder={t('lobby.hostPinPlaceholder')}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
            />
            <button type="submit" className="btn-primary">
              {t('lobby.unlock')}
            </button>
          </form>
        )}

        {/* Host Control Studio */}
        {isHost && (
          <div className="host-section">
            <div className="panel-header">
              <span>{t('lobby.hostConsole')}</span>
              <span className="badge badge-accent">{t('lobby.unlocked')}</span>
            </div>

            <div className="flex-row" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`btn-sm ${room.config.mode === 'STANDARD' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateConfig({ mode: 'STANDARD' })}
              >
                {t('lobby.standardRange')}
              </button>
              <button
                type="button"
                className={`btn-sm ${room.config.mode === 'EXPANSION' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateConfig({ mode: 'EXPANSION' })}
              >
                {t('lobby.expansionRange')}
              </button>
            </div>

            <div className="config-grid">
              <div>
                <label className="field-label">{t('lobby.startingCash')}</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={room.config.startingCash}
                  onChange={(e) => onUpdateConfig({ startingCash: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="field-label">{t('lobby.roundEndLimit')}</label>
                <input
                  type="number"
                  min={3}
                  max={12}
                  value={room.config.fifthCardLimit}
                  onChange={(e) => onUpdateConfig({ fifthCardLimit: Number(e.target.value) || 5 })}
                />
              </div>
              <div>
                <label className="field-label">{t('lobby.deckCopies')}</label>
                <select
                  value={room.config.deckMultiplier}
                  onChange={(e) => onUpdateConfig({ deckMultiplier: Number(e.target.value) })}
                >
                  <option value={1}>{t('lobby.deckOption1')}</option>
                  <option value={2}>{t('lobby.deckOption2')}</option>
                  <option value={3}>{t('lobby.deckOption3')}</option>
                </select>
              </div>
            </div>

            <div className="flex-row" style={{ marginBottom: 8 }}>
              <button
                type="button"
                className={`btn-sm ${!room.config.timersEnabled ? 'btn-primary' : ''}`}
                onClick={() =>
                  onUpdateConfig({ timersEnabled: false, autoAdvanceSeasonSummary: false })
                }
              >
                {t('lobby.relaxedTable')}
              </button>
              <button
                type="button"
                className={`btn-sm ${room.config.timersEnabled ? 'btn-primary' : ''}`}
                onClick={() => onUpdateConfig({ timersEnabled: true })}
              >
                {t('lobby.timedParty')}
              </button>
            </div>

            <div className="flex-row" style={{ margin: '10px 0' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={room.hotSeatEnabled}
                  onChange={(e) => onUpdateConfig(undefined, e.target.checked)}
                />
                {t('lobby.hotSeatToggle')}
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={room.config.publicCash}
                  onChange={(e) => onUpdateConfig({ publicCash: e.target.checked })}
                />
                {t('lobby.publicCashToggle')}
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={room.config.timersEnabled}
                  onChange={(e) => onUpdateConfig({ timersEnabled: e.target.checked })}
                />
                {t('lobby.timersToggle')}
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(room.config.botAutoPlay)}
                  onChange={(e) => onUpdateConfig({ botAutoPlay: e.target.checked })}
                />
                {t('lobby.botAutoPlayToggle')}
              </label>
            </div>

            {room.config.timersEnabled && (
              <div className="config-grid" style={{ marginTop: 4, marginBottom: 8 }}>
                <div>
                  <label className="field-label">{t('lobby.timerSpeed')}</label>
                  <select
                    value={room.config.timerSpeed}
                    onChange={(e) =>
                      onUpdateConfig({ timerSpeed: e.target.value as GameConfig['timerSpeed'] })
                    }
                  >
                    <option value="NORMAL">{t('lobby.timerNormal')}</option>
                    <option value="FAST">{t('lobby.timerFast')}</option>
                  </select>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer', alignSelf: 'end', minHeight: 44 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(room.config.autoAdvanceSeasonSummary)}
                    onChange={(e) =>
                      onUpdateConfig({ autoAdvanceSeasonSummary: e.target.checked })
                    }
                  />
                  {t('lobby.autoAdvanceSummary')}
                </label>
              </div>
            )}

            <div className="flex-row" style={{ marginBottom: 12 }}>
              <button
                type="button"
                className="btn-sm"
                disabled={room.players.length >= room.maxPlayers}
                onClick={() => onAddTestPlayer()}
              >
                {t('lobby.addTestPlayer')}
              </button>
              <span className="muted" style={{ fontSize: 11 }}>
                {t('lobby.needPlayersHint', { min: room.minPlayers, max: room.maxPlayers })}
              </span>
            </div>

            {transport === 'ONLINE' && (
              <div style={{ border: '2px solid var(--ink)', borderRadius: 14, padding: 10, background: 'var(--surface-alt)', marginBottom: 12 }}>
                <div className="panel-header" style={{ marginBottom: 6 }}>
                  <span>{t('lobby.roomPinLabel')}</span>
                  <span className={`badge ${room.hasRoomPin ? 'badge-accent' : ''}`}>
                    {room.hasRoomPin ? t('lobby.roomPinSet') : t('lobby.roomPinNone')}
                  </span>
                </div>
                <form
                  className="bid-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSetRoomPin(roomPinInput);
                    setRoomPinInput('');
                  }}
                >
                  <input
                    type="password"
                    maxLength={24}
                    placeholder={t('lobby.roomPinPlaceholder')}
                    value={roomPinInput}
                    onChange={(e) => setRoomPinInput(e.target.value)}
                  />
                  <button type="submit" className="btn-sm btn-primary" disabled={!roomPinInput.trim()}>
                    {t('lobby.savePin')}
                  </button>
                  {room.hasRoomPin && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => {
                        onSetRoomPin('');
                        setRoomPinInput('');
                      }}
                    >
                      {t('lobby.clearPin')}
                    </button>
                  )}
                </form>
              </div>
            )}

            {/* Pre-game Custom Art & Preset Packs */}
            <div style={{ border: '2px solid var(--ink)', borderRadius: 14, padding: 12, background: 'var(--bg)', marginBottom: 12 }}>
              <div className="panel-header">
                <span>{t('lobby.artDeckHeader', { count: room.customArtCount })}</span>
                <div className="flex-row" style={{ gap: 6 }}>
                  <input
                    ref={importPackInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={handleImportPackChange}
                  />
                  <button
                    type="button"
                    className="btn-sm"
                    onClick={() => importPackInputRef.current?.click()}
                  >
                    {t('lobby.importPack')}
                  </button>
                  {room.customArt.length > 0 && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={handleExportPack}
                    >
                      {t('lobby.exportPack')}
                    </button>
                  )}
                  {selectedArtistDef && selectedArtistCount > 0 && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => onClearArt({ artistId: selectedArtistDef.id })}
                    >
                      {t('lobby.clearArtistArt', { name: selectedArtistDef.shortName })}
                    </button>
                  )}
                  {room.customArtCount > 0 && (
                    <button type="button" className="btn-sm btn-danger" onClick={() => onClearArt()}>
                      {t('lobby.clearAllArt')}
                    </button>
                  )}
                </div>
              </div>
              <div style={{ marginBottom: 8 }}>
                <label className="field-label">{t('lobby.presetArtPack')}</label>
                <select
                  value={room.config.artPackId ?? 'classic_geo'}
                  onChange={(e) =>
                    onUpdateConfig({ artPackId: e.target.value as ArtPackId })
                  }
                >
                  {ART_PACKS.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {t(`artPack.${pack.id}.label` as TranslationKey)} — {t(`artPack.${pack.id}.desc` as TranslationKey)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="muted" style={{ fontSize: 10, marginBottom: 8 }}>
                {dynamicArtDistributionNote}
              </div>
              <div className="art-artist-pills" role="tablist" aria-label={t('lobby.assignUploadsTo')}>
                <motion.button
                  type="button"
                  role="tab"
                  aria-selected={artArtist === 'ALL'}
                  className={`art-artist-pill ${artArtist === 'ALL' ? 'active' : ''}`}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRINGS.snappy}
                  onClick={() => setArtArtist('ALL')}
                >
                  <span>{t('lobby.allArtPill', { count: room.customArtCount })}</span>
                  {unassignedArtCount > 0 && (
                    <span className="art-artist-pill-auto">
                      {t('lobby.autoPoolCount', { count: unassignedArtCount })}
                    </span>
                  )}
                </motion.button>
                {artists.map((a) => {
                  const count = artCountsByArtist[a.id];
                  const full = count >= a.baseCount;
                  const active = artArtist === a.id;
                  return (
                    <motion.button
                      key={a.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`art-artist-pill ${active ? 'active' : ''} ${full ? 'is-full' : ''}`}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRINGS.snappy}
                      onClick={() => setArtArtist(a.id)}
                      style={active ? { borderColor: a.accentColor } : undefined}
                    >
                      <span
                        className="art-artist-pill-dot"
                        style={{ background: a.accentColor }}
                        aria-hidden="true"
                      />
                      <span className="art-artist-pill-name">{a.name}</span>
                      <span className="art-artist-pill-count">
                        {count}/{a.baseCount}
                        {full ? ' ✓' : ''}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
              {unassignedArtCount > 0 && (room.easterEgg?.active || matchedArtistCount > 0) && (
                <p className="art-unassigned-warning" role="note">
                  {t('lobby.unassignedArtWarning', { count: unassignedArtCount })}
                </p>
              )}
              <div className="config-grid">
                <div>
                  <label className="field-label">{t('lobby.assignUploadsTo')}</label>
                  <select value={artArtist} onChange={(e) => setArtArtist(e.target.value)}>
                    <option value="ALL">{t('lobby.allArtistsAuto')}</option>
                    {artists.map((a) => (
                      <option key={a.id} value={a.id}>
                        {t('lobby.artistCardsOption', { name: a.name, count: a.baseCount })}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">{t('lobby.uploadImages')}</label>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploading}
                    onChange={handleFileChange}
                    style={{ fontSize: 11 }}
                  />
                </div>
              </div>
              {uploading && <p className="muted" style={{ fontSize: 11, margin: '4px 0 0' }}>{t('lobby.compressing')}</p>}
              {packStatus && <p className="muted" style={{ fontSize: 11, margin: '4px 0 0' }}>{packStatus}</p>}
              {uploadError && <p style={{ fontSize: 11, color: '#991b1b', margin: '4px 0 0' }}>{uploadError}</p>}
              {filteredArt.length > 0 ? (
                <div className="art-thumb-strip">
                  {filteredArt.map((img) => {
                    const assigned = img.artistId ? artistMap[img.artistId] : undefined;
                    return (
                      <div
                        key={img.id}
                        className="art-thumb-card"
                        title={`${img.title}${assigned ? ` (${assigned.name})` : ''}`}
                      >
                        <button
                          type="button"
                          className="art-thumb-remove"
                          title={t('lobby.removeArtTitle')}
                          aria-label={t('lobby.removeArtTitle')}
                          onClick={() => onClearArt({ artId: img.id })}
                        >
                          ×
                        </button>
                        <img
                          src={img.dataUrl}
                          alt={img.title}
                          className="art-thumb"
                          style={
                            assigned
                              ? { borderColor: assigned.accentColor, borderStyle: 'solid' }
                              : { borderStyle: 'dashed' }
                          }
                        />
                        {onAssignArt && (
                          <select
                            className="art-thumb-select"
                            aria-label={t('lobby.reassignArtAria', { title: img.title })}
                            value={img.artistId ?? 'ALL'}
                            onChange={(e) => {
                              const val = e.target.value;
                              onAssignArt(img.id, val === 'ALL' ? undefined : (val as ArtistId));
                            }}
                          >
                            <option value="ALL">{t('lobby.artAutoShort')}</option>
                            {artists.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.shortName}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : selectedArtistDef && room.customArtCount > 0 ? (
                <p className="muted" style={{ fontSize: 11, margin: '8px 0 0' }}>
                  {t('lobby.noArtForArtist', { name: selectedArtistDef.name })}
                </p>
              ) : null}
            </div>

            <motion.button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              disabled={!canStart}
              whileTap={canStart ? { scale: 0.96 } : undefined}
              transition={SPRINGS.snappy}
              onClick={() => {
                unlockAudio();
                onStartGame();
              }}
            >
              {t('lobby.startGame', { count: room.players.length })}
            </motion.button>
          </div>
        )}
      </motion.div>
    </div>
  );
};
