import React, { useEffect, useRef, useState } from 'react';
import { groupArtByArtist, parseArtPackJson, serializeArtPack } from '../shared/artPackIO';
import { ART_PACKS, ARTISTS, ARTIST_MAP } from '../shared/constants';
import { ArtistId, ArtPackId, GameConfig, RoomMeta } from '../shared/types';
import { resizeImageToDataUrl } from '../hooks/imageResize';
import { unlockAudio } from '../hooks/useChime';
import { TransportMode } from '../hooks/useGameRoom';
import { useStoredName } from '../hooks/useStoredName';
import { getUiThemeMeta, UiThemeId } from '../hooks/useUiTheme';
import { ActionPrompt } from '../shared/prompts';
import { formatSfxModeLabel, getSfxModeTitle, SfxMode } from '../shared/sfxCues';
import { ViewMode } from '../shared/viewMode';
import { ActionPromptBanner } from './ActionPromptBanner';
import { LobbyQrCard } from './LobbyQrCard';
import { PlayerCard } from './PlayerChip';
import { ThemePicker } from './ThemePicker';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface LobbyViewProps {
  prompt: ActionPrompt;
  transport: TransportMode;
  onChangeTransport: (m: TransportMode) => void;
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
  onUpdateConfig: (patch?: Partial<GameConfig>, hotSeatEnabled?: boolean) => void;
  onAddTestPlayer: (name?: string) => void;
  onRemovePlayer: (playerId: string) => void;
  onReorderPlayers: (playerIds: string[]) => void;
  onUploadArt: (artistId: ArtistId | undefined, images: Array<{ id: string; title: string; dataUrl: string }>) => void;
  onClearArt: () => void;
  onStartGame: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  prompt,
  transport,
  onChangeTransport,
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
  onUpdateConfig,
  onAddTestPlayer,
  onRemovePlayer,
  onReorderPlayers,
  onUploadArt,
  onClearArt,
  onStartGame,
}) => {
  const themeMeta = getUiThemeMeta(theme);
  const { name: nameInput, setName: setNameInput, saveName } = useStoredName();
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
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
      for (const file of files.slice(0, 30)) {
        processed.push(await resizeImageToDataUrl(file));
      }
      const targetArtist = artArtist === 'ALL' ? undefined : (artArtist as ArtistId);
      onUploadArt(targetArtist, processed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process images.');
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
      setPackStatus(`Exported ${room.customArt.length} artwork${room.customArt.length === 1 ? '' : 's'} to JSON.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to export art pack.');
    }
  };

  const handleImportPackChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setPackStatus(null);
    try {
      const raw = await file.text();
      const parsed = parseArtPackJson(raw);
      if (!parsed.ok) {
        setUploadError(parsed.error);
        return;
      }
      onClearArt();
      for (const group of groupArtByArtist(parsed.items)) {
        onUploadArt(group.artistId, group.images);
      }
      const skippedNote = parsed.skipped > 0 ? ` (${parsed.skipped} skipped)` : '';
      setPackStatus(
        `Imported "${parsed.packName}" — ${parsed.items.length} artwork${parsed.items.length === 1 ? '' : 's'}${skippedNote}.`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to read art pack file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="lobby-page">
      <div className="lobby-card">
        <div className="lobby-head">
          <div className="lobby-head-title">
            <h1 className="lobby-title">
              <span aria-hidden="true">{themeMeta.icon} </span>ONCE, TWICE, SOLD!
            </h1>
            <p className="lobby-subtitle">
              {room.roomName} · {themeMeta.label}
            </p>
          </div>
          <div className="lobby-head-theme">
            <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
          </div>
        </div>
        <div className="flex-row lobby-meta-row">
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
            title="Audition all sound effects and tabletop foley"
          >
            🔊 Test SFX
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={onOpenRules}
            title="How to play Once, Twice, Sold!"
          >
            📖 Rules
          </button>
          <span className={`badge ${connected ? 'badge-ink' : 'badge-alert'}`}>
            {transport === 'OFFLINE' ? 'OFFLINE LOCAL' : connected ? 'LIVE ROOM' : 'CONNECTING...'}
          </span>
        </div>

        <div className="flex-row" style={{ justifyContent: 'center', marginTop: 12, marginBottom: 14 }}>
          <ViewModeSwitcher viewMode={viewMode} onChange={onChangeViewMode} />
        </div>

        <div className="lobby-strip" aria-hidden="true">
          {ARTISTS.map((a) => (
            <div key={a.id} className="lobby-strip-swatch" style={{ background: a.accentColor }} title={a.name} />
          ))}
        </div>

        <div style={{ marginBottom: 14 }}>
          <ActionPromptBanner prompt={prompt} players={room.players} />
        </div>

        {/* Kahoot-style name entry */}
        {!joined ? (
          <form onSubmit={handleJoinSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="player-name">
                Collector Name
              </label>
              <input
                id="player-name"
                type="text"
                maxLength={20}
                placeholder="e.g. ALEX"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                autoFocus
              />
            </div>
            <button type="submit" className="btn-primary" disabled={!nameInput.trim() || !connected}>
              Enter Gallery
            </button>
          </form>
        ) : (
          <div>
            <div className="panel-header">
              <span>Waiting for Host to Open Auction</span>
              <span className="badge">
                {room.players.length}/{room.maxPlayers} SEATS
              </span>
            </div>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 11 }}>
              MODE: <strong>{room.config.mode}</strong> ({room.minPlayers}–{room.maxPlayers}P) · START CASH: $
              {room.config.startingCash} · LIMIT: {room.config.fifthCardLimit} CARDS · ART:{' '}
              {room.customArtCount > 0 ? `${room.customArtCount} CUSTOM` : 'GEOMETRIC PLACEHOLDERS'}
            </p>
            {viewMode === 'CONTROLLER' && (
              <div className="controller-lobby-callout">
                ✅ You’re seated! Look up at the TV 📺 while Host starts the game.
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
              PLAYER TAGS (P1..PN)
            </span>
            {isHost && room.players.length >= 2 && (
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
                🎲 Randomize Order
              </button>
            )}
          </div>
        )}
        <div className="roster-list">
          {room.players.length === 0 ? (
            <div className="roster-item muted" style={{ justifyContent: 'center' }}>
              No collectors seated yet.
            </div>
          ) : (
            room.players.map((p, idx) => {
              const swapWith = (targetIdx: number) => {
                if (targetIdx < 0 || targetIdx >= room.players.length) return;
                const ids = room.players.map((pl) => pl.id);
                [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];
                onReorderPlayers(ids);
              };
              return (
                <div key={p.id} className="roster-item">
                  <div className="flex-row" style={{ gap: 6 }}>
                    {idx === 0 && (
                      <span className="badge badge-accent" title="Opens Season 1">
                        1ST
                      </span>
                    )}
                    <PlayerCard joinOrder={p.joinOrder} name={p.name} />
                    {p.id === playerId && <span className="badge badge-ink">YOU</span>}
                    {p.isHost && <span className="badge badge-accent">HOST</span>}
                    {p.isTestPlayer && <span className="badge">BOT</span>}
                    {!p.connected && <span className="badge badge-alert">OFFLINE</span>}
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
                            title="Move earlier in clockwise seat order"
                            aria-label={`Move ${p.name} up`}
                            onClick={() => swapWith(idx - 1)}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            className="btn-sm"
                            style={{ minHeight: 28, padding: '2px 7px', fontSize: 11 }}
                            disabled={idx === room.players.length - 1}
                            title="Move later in clockwise seat order"
                            aria-label={`Move ${p.name} down`}
                            onClick={() => swapWith(idx + 1)}
                          >
                            ▼
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn-sm btn-danger"
                        onClick={() => onRemovePlayer(p.id)}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Mode & Host PIN triggers */}
        {transport === 'ONLINE' && joinUrl && (
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'center' }}>
            <LobbyQrCard
              joinUrl={joinUrl}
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
            {transport === 'ONLINE' ? 'Switch to Offline Sandbox' : 'Switch to Live WebSocket Room'}
          </button>

          {!isHost && transport === 'ONLINE' && (
            <button type="button" className="btn-sm" onClick={() => setPinOpen((v) => !v)}>
              Host PIN
            </button>
          )}
        </div>

        {pinOpen && !isHost && (
          <form onSubmit={handlePinSubmit} className="bid-row" style={{ marginTop: 10 }}>
            <input
              type="password"
              placeholder="Enter Host PIN (default 1234)"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
            />
            <button type="submit" className="btn-primary">
              Unlock
            </button>
          </form>
        )}

        {/* Host Control Studio */}
        {isHost && (
          <div className="host-section">
            <div className="panel-header">
              <span>Host Console</span>
              <span className="badge badge-accent">UNLOCKED</span>
            </div>

            <div className="flex-row" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`btn-sm ${room.config.mode === 'STANDARD' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateConfig({ mode: 'STANDARD' })}
              >
                Standard (3–5P)
              </button>
              <button
                type="button"
                className={`btn-sm ${room.config.mode === 'EXPANSION' ? 'btn-primary' : ''}`}
                onClick={() => onUpdateConfig({ mode: 'EXPANSION' })}
              >
                Expansion (3–10P Exp.)
              </button>
            </div>

            <div className="config-grid">
              <div>
                <label className="field-label">Starting Cash ($)</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={room.config.startingCash}
                  onChange={(e) => onUpdateConfig({ startingCash: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="field-label">Round-End Limit</label>
                <input
                  type="number"
                  min={3}
                  max={12}
                  value={room.config.fifthCardLimit}
                  onChange={(e) => onUpdateConfig({ fifthCardLimit: Number(e.target.value) || 5 })}
                />
              </div>
              <div>
                <label className="field-label">Deck Copies</label>
                <select
                  value={room.config.deckMultiplier}
                  onChange={(e) => onUpdateConfig({ deckMultiplier: Number(e.target.value) })}
                >
                  <option value={1}>1× (70 cards)</option>
                  <option value={2}>2× (140 cards)</option>
                  <option value={3}>3× (210 cards)</option>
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
                Relaxed Table (Untimed)
              </button>
              <button
                type="button"
                className={`btn-sm ${room.config.timersEnabled ? 'btn-primary' : ''}`}
                onClick={() => onUpdateConfig({ timersEnabled: true })}
              >
                Timed Party
              </button>
            </div>

            <div className="flex-row" style={{ margin: '10px 0' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={room.hotSeatEnabled}
                  onChange={(e) => onUpdateConfig(undefined, e.target.checked)}
                />
                Hot-Seat Test Bar (control seats)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={room.config.publicCash}
                  onChange={(e) => onUpdateConfig({ publicCash: e.target.checked })}
                />
                Public Cash (house rule)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={room.config.timersEnabled}
                  onChange={(e) => onUpdateConfig({ timersEnabled: e.target.checked })}
                />
                Step Timers & Announcements
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(room.config.botAutoPlay)}
                  onChange={(e) => onUpdateConfig({ botAutoPlay: e.target.checked })}
                />
                Bot Auto-Play
              </label>
            </div>

            {room.config.timersEnabled && (
              <div className="config-grid" style={{ marginTop: 4, marginBottom: 8 }}>
                <div>
                  <label className="field-label">Timer Speed</label>
                  <select
                    value={room.config.timerSpeed}
                    onChange={(e) =>
                      onUpdateConfig({ timerSpeed: e.target.value as GameConfig['timerSpeed'] })
                    }
                  >
                    <option value="NORMAL">Normal (30s pick / 10–25s bid / 14s summary)</option>
                    <option value="FAST">Fast Test (15s pick / 5–12.5s bid / 7s summary)</option>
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
                  Auto-Advance Season Summary (14s)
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
                + Add Test Player
              </button>
              <span className="muted" style={{ fontSize: 11 }}>
                Need {room.minPlayers}–{room.maxPlayers} players to start
              </span>
            </div>

            {/* Pre-game Custom Art & Preset Packs */}
            <div style={{ border: '2px solid var(--ink)', borderRadius: 14, padding: 12, background: 'var(--bg)', marginBottom: 12 }}>
              <div className="panel-header">
                <span>Art Deck & Custom Uploads ({room.customArtCount}/70)</span>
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
                    ⬆ Import Pack
                  </button>
                  {room.customArt.length > 0 && (
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={handleExportPack}
                    >
                      ⬇ Export Pack
                    </button>
                  )}
                  {room.customArtCount > 0 && (
                    <button type="button" className="btn-sm btn-danger" onClick={onClearArt}>
                      Clear Art
                    </button>
                  )}
                </div>
              </div>
              <div style={{ marginBottom: 8 }}>
                <label className="field-label">Preset Art Pack (Host)</label>
                <select
                  value={room.config.artPackId ?? 'classic_geo'}
                  onChange={(e) =>
                    onUpdateConfig({ artPackId: e.target.value as ArtPackId })
                  }
                >
                  {ART_PACKS.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.label} — {pack.description}
                    </option>
                  ))}
                </select>
              </div>
              <div className="muted" style={{ fontSize: 10, marginBottom: 8 }}>
                12 Crimson Vale · 13 Sora Ren · 14 Mina Verde · 15 Otis Vance · 16 Nyx Moreau = 70 cards (Expansion uses 2× copies)
              </div>
              <div className="config-grid">
                <div>
                  <label className="field-label">Assign Uploads To</label>
                  <select value={artArtist} onChange={(e) => setArtArtist(e.target.value)}>
                    <option value="ALL">All Artists (Auto-distribute)</option>
                    {ARTISTS.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.baseCount} cards)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Upload Images (auto-resized)</label>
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
              {uploading && <p className="muted" style={{ fontSize: 11, margin: '4px 0 0' }}>Compressing images...</p>}
              {packStatus && <p className="muted" style={{ fontSize: 11, margin: '4px 0 0' }}>{packStatus}</p>}
              {uploadError && <p style={{ fontSize: 11, color: '#991b1b', margin: '4px 0 0' }}>{uploadError}</p>}
              {room.customArt.length > 0 && (
                <div className="art-thumb-strip">
                  {room.customArt.map((img) => (
                    <div key={img.id} title={`${img.title}${img.artistId ? ` (${ARTIST_MAP[img.artistId].name})` : ''}`}>
                      <img src={img.dataUrl} alt={img.title} className="art-thumb" />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              disabled={!canStart}
              onClick={() => {
                unlockAudio();
                onStartGame();
              }}
            >
              Start Auction Game ({room.players.length}P)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
