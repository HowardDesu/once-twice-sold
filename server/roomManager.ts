import { chooseBotAction, getPendingBotPlayerId } from '../src/shared/botAI';
import { ARTIST_IDS, DEFAULT_CONFIG_FOR_MODE, getPlayerBounds } from '../src/shared/constants';
import {
  SanitizeOptions,
  advanceTimer,
  applyGameAction,
  createLobbyState,
  getCumulativeArtistValue,
  sanitizeStateForViewer,
  startNewGame,
  togglePauseTimer,
} from '../src/shared/engine';
import {
  ArtistOverrides,
  ClientMessage,
  CustomArtItem,
  GameConfig,
  GameState,
  RoomMeta,
  ServerMessage,
} from '../src/shared/types';
import { EasterEggServerConfig, fetchEasterEggArtPack } from './easterEgg';

export interface SocketLike {
  send(data: string): void;
}

export interface RoomSnapshot {
  version: 1;
  roomCode?: string | null;
  roomHostPin?: string | null;
  easterEggActive?: boolean;
  easterEggMeta?: { label: string; badge: string; artists: ArtistOverrides } | null;
  state: GameState;
  hostSessionToken: string | null;
  hotSeatEnabled: boolean;
  customArt: CustomArtItem[];
  lobbyPlayers: Array<{
    id: string;
    name: string;
    joinOrder: number;
    sessionToken: string | null;
    isTestPlayer: boolean;
    connected: boolean;
  }>;
  sessions: Array<{ sessionToken: string; playerId: string | null }>;
  testPlayerSeq: number;
  nextJoinOrder: number;
  undoStack: GameState[];
  lastActivityAt: number;
}

export interface RoomManagerOptions {
  hostPin?: string;
  easterEggConfig?: EasterEggServerConfig | null;
  fetchEasterEggPack?: typeof fetchEasterEggArtPack;
  roomName?: string;
  roomCode?: string;
  autoClaimFirstHost?: boolean;
  externalScheduler?: boolean;
  idleTimeoutMs?: number;
  hardIdleTimeoutMs?: number;
  onStateChange?: () => void;
  onScheduleNextWake?: (wakeAtMs: number | null) => void;
  onSessionBound?: (socket: SocketLike, sessionToken: string) => void;
}

interface ClientSession {
  sessionToken: string;
  playerId: string | null;
  socket: SocketLike | null;
  lastSentArtRevision?: number;
}

const MAX_CUSTOM_ART_ITEMS = 70;
const MAX_DATA_URL_LENGTH = 350_000;
const DEFAULT_IDLE_TIMEOUT_MS = 6 * 60 * 60 * 1000; // 6h with 0 connected sockets
const DEFAULT_HARD_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24h absolute cap
const MAX_TIMEOUT_MS = 2_147_000_000;

function randomToken(prefix: string): string {
  const bytes = new Uint8Array(8);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export class RoomManager {
  private readonly hostPin: string;
  private readonly easterEggConfig: EasterEggServerConfig | null;
  private readonly fetchEasterEggPack: typeof fetchEasterEggArtPack;
  private roomCode: string | null;
  private roomName: string;
  private readonly autoClaimFirstHost: boolean;
  private readonly externalScheduler: boolean;
  private readonly idleTimeoutMs: number;
  private readonly hardIdleTimeoutMs: number;
  private readonly onStateChange?: () => void;
  private readonly onScheduleNextWake?: (wakeAtMs: number | null) => void;
  private readonly onSessionBound?: (socket: SocketLike, sessionToken: string) => void;
  private state: GameState;
  private hostSessionToken: string | null = null;
  private roomHostPin: string | null = null;
  private easterEggActive = false;
  private easterEggMeta: { label: string; badge: string; artists: ArtistOverrides } | null = null;
  private easterEggPhotoStatus: 'IDLE' | 'LOADING' | 'LOADED' | 'ERROR' = 'IDLE';
  private easterEggPhotoCount = 0;
  private easterEggFetchEpoch = 0;
  private disposed = false;
  private hotSeatEnabled = false;
  private customArt: CustomArtItem[] = [];
  private artRevision = 0;
  private lobbyPlayers: Array<{
    id: string;
    name: string;
    joinOrder: number;
    sessionToken: string | null;
    isTestPlayer: boolean;
    connected: boolean;
  }> = [];

  private sessions = new Map<string, ClientSession>();
  private socketToToken = new Map<SocketLike, string>();
  private testPlayerSeq = 1;
  private nextJoinOrder = 1;
  private lastActivityAt = Date.now();
  private timerHandle: ReturnType<typeof setTimeout> | null = null;
  private autoActHandle: ReturnType<typeof setTimeout> | null = null;
  private idleHandle: ReturnType<typeof setTimeout> | null = null;
  private undoStack: GameState[] = [];
  private static readonly MAX_UNDO_STEPS = 5;

  private touchActivity(now = Date.now()): void {
    this.lastActivityAt = now;
  }

  private notifyStateChanged(): void {
    this.onStateChange?.();
    this.syncSchedule();
  }

  private pushUndoSnapshot(): void {
    this.undoStack.push(structuredClone(this.state));
    if (this.undoStack.length > RoomManager.MAX_UNDO_STEPS) {
      this.undoStack.splice(0, this.undoStack.length - RoomManager.MAX_UNDO_STEPS);
    }
  }

  constructor(options: RoomManagerOptions = {}) {
    this.hostPin = options.hostPin?.trim() || '1234';
    this.easterEggConfig = options.easterEggConfig ?? null;
    this.fetchEasterEggPack = options.fetchEasterEggPack ?? fetchEasterEggArtPack;
    this.roomCode = options.roomCode ?? null;
    this.roomName = options.roomName || (this.roomCode ? `ROOM ${this.roomCode}` : 'PRIVATE GALLERY');
    this.autoClaimFirstHost = Boolean(options.autoClaimFirstHost);
    this.externalScheduler = Boolean(options.externalScheduler);
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.hardIdleTimeoutMs = options.hardIdleTimeoutMs ?? DEFAULT_HARD_IDLE_TIMEOUT_MS;
    this.onStateChange = options.onStateChange;
    this.onScheduleNextWake = options.onScheduleNextWake;
    this.onSessionBound = options.onSessionBound;
    this.state = createLobbyState();
  }

  public getRoomCode(): string | null {
    return this.roomCode;
  }

  public setRoomCode(code: string | null): void {
    this.roomCode = code;
    if (
      !this.easterEggActive &&
      (this.roomName === 'PRIVATE GALLERY' || this.roomName.startsWith('ROOM '))
    ) {
      this.roomName = code ? `ROOM ${code}` : 'PRIVATE GALLERY';
    }
  }

  public getHostPin(): string {
    return this.hostPin;
  }

  public getActiveConnectionCount(): number {
    return this.socketToToken.size;
  }

  public isEmptyRoom(): boolean {
    return (
      this.state.phase === 'LOBBY' &&
      this.lobbyPlayers.length === 0 &&
      !this.hostSessionToken &&
      this.customArt.length === 0
    );
  }

  public exportSnapshot(): RoomSnapshot {
    return {
      version: 1,
      roomCode: this.roomCode,
      roomHostPin: this.roomHostPin,
      easterEggActive: this.easterEggActive,
      easterEggMeta: this.easterEggMeta ? structuredClone(this.easterEggMeta) : null,
      state: structuredClone(this.state),
      hostSessionToken: this.hostSessionToken,
      hotSeatEnabled: this.hotSeatEnabled,
      customArt: structuredClone(this.customArt),
      lobbyPlayers: structuredClone(this.lobbyPlayers),
      sessions: Array.from(this.sessions.values()).map((s) => ({
        sessionToken: s.sessionToken,
        playerId: s.playerId,
      })),
      testPlayerSeq: this.testPlayerSeq,
      nextJoinOrder: this.nextJoinOrder,
      undoStack: structuredClone(this.undoStack),
      lastActivityAt: this.lastActivityAt,
    };
  }

  public loadSnapshot(snapshot: RoomSnapshot): void {
    if (!snapshot || snapshot.version !== 1) return;
    this.clearActiveTimer();
    this.state = structuredClone(snapshot.state);
    if (snapshot.roomCode !== undefined) {
      this.setRoomCode(snapshot.roomCode);
    }
    this.roomHostPin = snapshot.roomHostPin ?? null;
    this.hostSessionToken = snapshot.hostSessionToken;
    this.hotSeatEnabled = Boolean(snapshot.hotSeatEnabled);
    this.customArt = this.dedupeArtItems(structuredClone(snapshot.customArt ?? []));
    this.artRevision += 1;
    this.easterEggActive = Boolean(snapshot.easterEggActive && snapshot.easterEggMeta);
    this.easterEggMeta =
      this.easterEggActive && snapshot.easterEggMeta
        ? structuredClone(snapshot.easterEggMeta)
        : null;
    this.easterEggPhotoStatus =
      this.easterEggActive && this.customArt.length > 0 ? 'LOADED' : 'IDLE';
    this.easterEggPhotoCount = this.easterEggActive ? this.customArt.length : 0;
    if (this.easterEggActive && this.easterEggMeta) {
      this.roomName = this.easterEggMeta.label;
    }
    this.lobbyPlayers = structuredClone(snapshot.lobbyPlayers ?? []).map((p) => ({
      ...p,
      connected: p.isTestPlayer ? true : false,
    }));
    for (const gp of this.state.players) {
      if (!gp.isTestPlayer) {
        gp.connected = false;
      }
    }
    this.sessions.clear();
    this.socketToToken.clear();
    for (const s of snapshot.sessions ?? []) {
      this.sessions.set(s.sessionToken, {
        sessionToken: s.sessionToken,
        playerId: s.playerId,
        socket: null,
      });
    }
    this.testPlayerSeq = snapshot.testPlayerSeq ?? 1;
    this.nextJoinOrder = snapshot.nextJoinOrder ?? 1;
    this.undoStack = structuredClone(snapshot.undoStack ?? []).slice(-RoomManager.MAX_UNDO_STEPS);
    this.lastActivityAt = snapshot.lastActivityAt ?? Date.now();
  }

  public reattachSocket(socket: SocketLike, sessionToken: string): void {
    let session = this.sessions.get(sessionToken);
    if (!session) {
      session = { sessionToken, playerId: null, socket };
      this.sessions.set(sessionToken, session);
    } else {
      if (session.socket && session.socket !== socket) {
        this.socketToToken.delete(session.socket);
      }
      session.socket = socket;
    }
    this.socketToToken.set(socket, sessionToken);
    if (session.playerId) {
      const lp = this.lobbyPlayers.find((p) => p.id === session!.playerId);
      if (lp) lp.connected = true;
      const gp = this.state.players.find((p) => p.id === session!.playerId);
      if (gp) gp.connected = true;
    }
  }

  public handleOpen(socket: SocketLike): void {
    const tempToken = randomToken('sess');
    const session: ClientSession = { sessionToken: tempToken, playerId: null, socket };
    this.sessions.set(tempToken, session);
    this.socketToToken.set(socket, tempToken);
    this.onSessionBound?.(socket, tempToken);
    this.sendWelcome(session);
  }

  public handleClose(socket: SocketLike): void {
    const token = this.socketToToken.get(socket);
    this.socketToToken.delete(socket);
    if (!token) return;
    const session = this.sessions.get(token);
    if (!session) return;
    if (session.socket === socket) {
      session.socket = null;
    }

    if (session.playerId) {
      const lp = this.lobbyPlayers.find((p) => p.id === session.playerId);
      if (lp && !lp.isTestPlayer) {
        lp.connected = false;
      }
      const gp = this.state.players.find((p) => p.id === session.playerId);
      if (gp && !gp.isTestPlayer) {
        gp.connected = false;
      }
      if (this.socketToToken.size === 0 && !this.isEmptyRoom()) {
        this.touchActivity();
      }
      this.broadcast();
      this.notifyStateChanged();
    } else {
      if (this.hostSessionToken !== token) {
        this.sessions.delete(token);
      }
      if (this.socketToToken.size === 0 && !this.isEmptyRoom()) {
        this.touchActivity();
      }
      this.syncSchedule();
    }
  }

  public handleMessage(socket: SocketLike, raw: string): void {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.send(socket, { type: 'ERROR', message: 'Invalid JSON payload.' });
      return;
    }

    if (msg.type === 'PING') {
      this.send(socket, { type: 'PONG' });
      return;
    }

    const currentToken = this.socketToToken.get(socket);
    if (!currentToken) return;
    let session = this.sessions.get(currentToken);
    if (!session) return;

    if (msg.type === 'HELLO') {
      if (msg.sessionToken && this.sessions.has(msg.sessionToken)) {
        // Reattach existing session token
        const existing = this.sessions.get(msg.sessionToken)!;
        if (existing !== session) {
          this.sessions.delete(currentToken);
          if (existing.socket && existing.socket !== socket) {
            this.socketToToken.delete(existing.socket);
          }
          existing.socket = socket;
          this.socketToToken.set(socket, existing.sessionToken);
          this.onSessionBound?.(socket, existing.sessionToken);
          session = existing;
          if (existing.playerId) {
            const lp = this.lobbyPlayers.find((p) => p.id === existing.playerId);
            if (lp) lp.connected = true;
            const gp = this.state.players.find((p) => p.id === existing.playerId);
            if (gp) {
              gp.connected = true;
              gp.autoPilot = false;
            }
          }
        }
      }
      if (this.hostSessionToken === null && this.isEmptyRoom() && msg.claimCreatorHost) {
        this.hostSessionToken = session.sessionToken;
        const rawPin = msg.customHostPin?.trim() ?? '';
        const cleanPin = rawPin.slice(0, 24);
        if (cleanPin) {
          this.roomHostPin = cleanPin;
        }
        if (
          this.easterEggConfig &&
          !this.easterEggActive &&
          rawPin === this.easterEggConfig.pin
        ) {
          this.activateEasterEgg();
        }
        this.touchActivity();
      }
      this.scheduleAutoPilotAction();
      this.syncSchedule();
      this.sendWelcome(session);
      this.broadcast();
      this.notifyStateChanged();
      return;
    }

    switch (msg.type) {
      case 'JOIN_ROOM': {
        this.onJoinRoom(session, msg.name);
        return;
      }
      case 'CLAIM_HOST': {
        if (this.autoClaimFirstHost && this.hostSessionToken === null) {
          this.hostSessionToken = session.sessionToken;
          this.touchActivity();
          this.send(socket, { type: 'INFO', message: 'You are now the Host of this room.' });
          this.broadcast();
          this.notifyStateChanged();
          return;
        }
        const entered = msg.pin.trim();
        const matchesPin =
          entered === this.hostPin ||
          (this.roomHostPin !== null && entered === this.roomHostPin);
        if (!matchesPin) {
          this.send(socket, { type: 'ERROR', message: 'Incorrect Host PIN.' });
          return;
        }
        this.hostSessionToken = session.sessionToken;
        this.touchActivity();
        this.send(socket, { type: 'INFO', message: 'Host controls unlocked.' });
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_SET_ROOM_PIN': {
        if (!this.requireHost(session, socket)) return;
        const rawPin = (msg.pin ?? '').trim();
        const cleanPin = rawPin.slice(0, 24);
        this.roomHostPin = cleanPin.length > 0 ? cleanPin : null;
        this.touchActivity();
        const shouldActivateEasterEgg =
          this.state.phase === 'LOBBY' &&
          !this.easterEggActive &&
          this.easterEggConfig !== null &&
          rawPin === this.easterEggConfig.pin;
        if (shouldActivateEasterEgg) {
          this.activateEasterEgg();
        } else {
          this.send(socket, {
            type: 'INFO',
            message: cleanPin.length > 0 ? 'Room PIN updated.' : 'Room PIN cleared.',
          });
        }
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_TRANSFER_HOST': {
        if (!this.requireHost(session, socket)) return;
        const target = this.lobbyPlayers.find((p) => p.id === msg.targetPlayerId);
        if (
          !target ||
          target.isTestPlayer ||
          !target.sessionToken ||
          !target.connected ||
          !this.sessions.has(target.sessionToken)
        ) {
          this.send(socket, {
            type: 'ERROR',
            message: 'Select a connected human player to transfer Host.',
          });
          return;
        }
        this.hostSessionToken = target.sessionToken;
        this.touchActivity();
        const notice: ServerMessage = {
          type: 'INFO',
          message: `Host transferred to [${target.joinOrder}] ${target.name}.`,
        };
        for (const s of this.sessions.values()) {
          if (s.socket) this.send(s.socket, notice);
        }
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'LEAVE_ROOM': {
        if (this.state.phase === 'LOBBY' && session.playerId) {
          this.lobbyPlayers = this.lobbyPlayers.filter((p) => p.id !== session.playerId);
          session.playerId = null;
          if (this.lobbyPlayers.length === 0) {
            this.nextJoinOrder = 1;
            this.testPlayerSeq = 1;
          }
        }
        if (this.hostSessionToken === session.sessionToken) {
          const nextHuman = this.lobbyPlayers.find(
            (p) =>
              !p.isTestPlayer &&
              p.connected &&
              p.sessionToken &&
              p.sessionToken !== session.sessionToken &&
              this.sessions.has(p.sessionToken)
          );
          if (nextHuman && nextHuman.sessionToken) {
            this.hostSessionToken = nextHuman.sessionToken;
            const targetSession = this.sessions.get(nextHuman.sessionToken);
            if (targetSession?.socket) {
              this.send(targetSession.socket, {
                type: 'INFO',
                message: 'You are now the Host of this room.',
              });
            }
          } else {
            this.hostSessionToken = null;
          }
        }
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_UPDATE_CONFIG': {
        if (!this.requireHost(session, socket)) return;
        if (typeof msg.hotSeatEnabled === 'boolean') {
          this.hotSeatEnabled = msg.hotSeatEnabled;
        }
        if (msg.configPatch) {
          const patch: Partial<GameConfig> = { ...msg.configPatch };
          if (patch.mode && patch.mode !== this.state.config.mode) {
            this.state.config = {
              ...DEFAULT_CONFIG_FOR_MODE[patch.mode],
              publicCash: this.state.config.publicCash,
              ...patch,
            };
          } else {
            this.state.config = {
              ...this.state.config,
              ...patch,
            };
          }
          // Clamp numeric knobs
          this.state.config.startingCash = Math.max(0, Math.min(10000, Math.floor(this.state.config.startingCash)));
          this.state.config.fifthCardLimit = Math.max(3, Math.min(12, Math.floor(this.state.config.fifthCardLimit)));
          this.state.config.deckMultiplier = Math.max(1, Math.min(3, Math.floor(this.state.config.deckMultiplier)));

          if (this.state.phase !== 'LOBBY' && !this.state.config.timersEnabled) {
            let guard = 0;
            while (
              this.state.activeTimer?.kind === 'BEAT' &&
              !this.state.activeTimer.manualOnly &&
              guard++ < 20
            ) {
              const res = advanceTimer(this.state, Date.now());
              if (!res.ok) break;
              this.state = res.state;
            }
            if (this.state.activeTimer && !this.state.activeTimer.manualOnly) {
              this.state.activeTimer = null;
            }
          }
        }
        this.touchActivity();
        this.scheduleActiveTimer();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_ADD_TEST_PLAYER': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase !== 'LOBBY') {
          this.send(socket, { type: 'ERROR', message: 'Can only add test players in the lobby.' });
          return;
        }
        const { maxPlayers } = getPlayerBounds(this.state.config.mode);
        if (this.lobbyPlayers.length >= maxPlayers) {
          this.send(socket, { type: 'ERROR', message: `Max ${maxPlayers} players for ${this.state.config.mode} mode.` });
          return;
        }
        const name = (msg.name || '').trim() || `Bot ${this.testPlayerSeq++}`;
        this.lobbyPlayers.push({
          id: randomToken('bot'),
          name,
          joinOrder: this.nextJoinOrder++,
          sessionToken: null,
          isTestPlayer: true,
          connected: true,
        });
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_REMOVE_PLAYER': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase !== 'LOBBY') {
          this.send(socket, { type: 'ERROR', message: 'Return to lobby before removing players.' });
          return;
        }
        const target = this.lobbyPlayers.find((p) => p.id === msg.playerId);
        if (!target) return;
        this.lobbyPlayers = this.lobbyPlayers.filter((p) => p.id !== msg.playerId);
        if (target.sessionToken) {
          const s = this.sessions.get(target.sessionToken);
          if (s) s.playerId = null;
        }
        if (this.lobbyPlayers.length === 0) {
          this.nextJoinOrder = 1;
          this.testPlayerSeq = 1;
        }
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_REORDER_PLAYERS': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase !== 'LOBBY') {
          this.send(socket, { type: 'ERROR', message: 'Can only reorder seats in the lobby.' });
          return;
        }
        if (
          !Array.isArray(msg.playerIds) ||
          msg.playerIds.length !== this.lobbyPlayers.length ||
          new Set(msg.playerIds).size !== this.lobbyPlayers.length
        ) {
          this.send(socket, { type: 'ERROR', message: 'Invalid player order.' });
          return;
        }
        const byId = new Map(this.lobbyPlayers.map((p) => [p.id, p]));
        const reordered = msg.playerIds.map((id) => byId.get(id));
        if (reordered.some((p) => p === undefined)) {
          this.send(socket, { type: 'ERROR', message: 'Invalid player order.' });
          return;
        }
        this.lobbyPlayers = reordered as typeof this.lobbyPlayers;
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_REINDEX_PLAYERS': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase !== 'LOBBY') {
          this.send(socket, { type: 'ERROR', message: 'Can only reindex player tags in the lobby.' });
          return;
        }
        this.lobbyPlayers = this.lobbyPlayers.map((p, idx) => ({
          ...p,
          joinOrder: idx + 1,
        }));
        this.nextJoinOrder = this.lobbyPlayers.length + 1;
        const maxBotNum = this.lobbyPlayers.reduce((max, p) => {
          if (!p.isTestPlayer) return max;
          const m = p.name.match(/^Bot (\d+)$/i);
          return m ? Math.max(max, Number(m[1])) : max;
        }, 0);
        this.testPlayerSeq = maxBotNum + 1;
        if (this.lobbyPlayers.length > 0) {
          this.send(socket, {
            type: 'INFO',
            message: `Reindexed seats to P1..P${this.lobbyPlayers.length}.`,
          });
        }
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_UNDO': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase === 'LOBBY' || this.undoStack.length === 0) {
          this.send(socket, { type: 'ERROR', message: 'Nothing to undo.' });
          return;
        }
        this.clearActiveTimer();
        const liveConnected = new Map(this.state.players.map((p) => [p.id, p.connected]));
        const liveAutoPilot = new Map(this.state.players.map((p) => [p.id, Boolean(p.autoPilot)]));
        const liveConfig = { ...this.state.config };
        const prev = this.undoStack.pop()!;
        const now = Date.now();
        prev.config = liveConfig;
        prev.players = prev.players.map((p) => ({
          ...p,
          connected: liveConnected.has(p.id) ? liveConnected.get(p.id)! : p.connected,
          autoPilot: liveAutoPilot.has(p.id) ? liveAutoPilot.get(p.id)! : p.autoPilot,
        }));
        if (!liveConfig.timersEnabled && prev.activeTimer && !prev.activeTimer.manualOnly) {
          prev.activeTimer = null;
        } else if (prev.activeTimer && !prev.activeTimer.paused) {
          prev.activeTimer = {
            ...prev.activeTimer,
            id: prev.nextTimerId++,
            startedAt: now,
            endsAt: now + prev.activeTimer.durationMs,
          };
        }
        prev.log.push({
          id: `log_${prev.nextLogSeq++}`,
          timestamp: now,
          round: prev.round,
          text: 'Host undid the last action.',
          kind: 'SYSTEM',
        });
        this.state = prev;
        this.touchActivity(now);
        this.scheduleActiveTimer();
        this.send(socket, { type: 'INFO', message: 'Undid last action.' });
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_UPLOAD_ART': {
        if (!this.requireHost(session, socket)) return;
        const usedIds = new Set(this.customArt.map((a) => a.id));
        let added = 0;
        for (const img of msg.images) {
          if (this.customArt.length >= MAX_CUSTOM_ART_ITEMS) break;
          if (!img.dataUrl.startsWith('data:image/')) continue;
          if (img.dataUrl.length > MAX_DATA_URL_LENGTH) continue;
          let uniqueId = (img.id || '').trim() || randomToken('art');
          while (usedIds.has(uniqueId)) {
            uniqueId = `${uniqueId}_${randomToken('d').slice(-4)}`;
          }
          usedIds.add(uniqueId);
          this.customArt.push({
            id: uniqueId,
            title: (img.title || 'Custom Piece').slice(0, 48),
            dataUrl: img.dataUrl,
            artistId: msg.artistId,
          });
          added += 1;
        }
        if (added > 0) {
          this.artRevision += 1;
        }
        this.send(socket, { type: 'INFO', message: `Uploaded ${added} artwork${added === 1 ? '' : 's'}.` });
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_CLEAR_ART': {
        if (!this.requireHost(session, socket)) return;
        if (msg.artId) {
          const before = this.customArt.length;
          this.customArt = this.customArt.filter((a) => a.id !== msg.artId);
          if (this.customArt.length !== before) {
            this.artRevision += 1;
            if (this.easterEggActive) {
              this.easterEggPhotoCount = this.customArt.length;
              if (this.customArt.length === 0) {
                this.easterEggPhotoStatus = 'IDLE';
              }
            }
            this.touchActivity();
            this.send(socket, { type: 'INFO', message: 'Removed 1 artwork.' });
            this.broadcast();
            this.notifyStateChanged();
          }
          return;
        }
        if (msg.artistId && ARTIST_IDS.includes(msg.artistId)) {
          const before = this.customArt.length;
          this.customArt = this.customArt.filter((a) => a.artistId !== msg.artistId);
          const removed = before - this.customArt.length;
          if (removed > 0) {
            this.artRevision += 1;
            if (this.easterEggActive) {
              this.easterEggPhotoCount = this.customArt.length;
              if (this.customArt.length === 0) {
                this.easterEggPhotoStatus = 'IDLE';
              }
            }
            this.touchActivity();
            this.send(socket, {
              type: 'INFO',
              message: `Cleared ${removed} artwork${removed === 1 ? '' : 's'} for selected artist.`,
            });
            this.broadcast();
            this.notifyStateChanged();
          }
          return;
        }
        this.customArt = [];
        this.artRevision += 1;
        this.easterEggFetchEpoch += 1;
        this.easterEggPhotoStatus = 'IDLE';
        this.easterEggPhotoCount = 0;
        this.touchActivity();
        this.send(socket, { type: 'INFO', message: 'Cleared custom artwork. Reverted to colored placeholders.' });
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_ASSIGN_ART': {
        if (!this.requireHost(session, socket)) return;
        if (msg.artistId !== undefined && !ARTIST_IDS.includes(msg.artistId)) {
          this.send(socket, { type: 'ERROR', message: 'Invalid artist slot.' });
          return;
        }
        const item = this.customArt.find((a) => a.id === msg.artId);
        if (!item) return;
        if (item.artistId === msg.artistId) return;
        if (msg.artistId === undefined) {
          delete item.artistId;
        } else {
          item.artistId = msg.artistId;
        }
        this.artRevision += 1;
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_RELOAD_EASTER_EGG_ART': {
        if (!this.requireHost(session, socket)) return;
        if (!this.easterEggActive || !this.easterEggConfig?.artPackUrl) {
          this.send(socket, {
            type: 'ERROR',
            message: 'No Easter Egg photo pack configured for this room.',
          });
          return;
        }
        this.touchActivity();
        this.hydrateEasterEggPhotos();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_START_GAME': {
        if (!this.requireHost(session, socket)) return;
        const result = startNewGame({
          players: this.lobbyPlayers.map((p) => ({
            id: p.id,
            name: p.name,
            joinOrder: p.joinOrder,
            isTestPlayer: p.isTestPlayer,
            connected: p.connected,
          })),
          config: this.state.config,
          customArt: this.customArt,
          artistOverrides:
            this.easterEggActive && this.easterEggMeta
              ? this.easterEggMeta.artists
              : undefined,
        });
        if (!result.ok) {
          this.send(socket, { type: 'ERROR', message: result.error });
          return;
        }
        this.undoStack = [];
        this.state = result.state;
        this.touchActivity();
        this.scheduleActiveTimer();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_REMATCH': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase !== 'GAME_OVER') {
          this.send(socket, { type: 'ERROR', message: 'Rematch is only available after Game Over.' });
          return;
        }
        const rotated =
          this.lobbyPlayers.length > 1
            ? [...this.lobbyPlayers.slice(1), this.lobbyPlayers[0]]
            : this.lobbyPlayers;
        const result = startNewGame({
          players: rotated.map((p) => ({
            id: p.id,
            name: p.name,
            joinOrder: p.joinOrder,
            isTestPlayer: p.isTestPlayer,
            connected: p.connected,
          })),
          config: this.state.config,
          customArt: this.customArt,
          artistOverrides:
            this.easterEggActive && this.easterEggMeta
              ? this.easterEggMeta.artists
              : undefined,
        });
        if (!result.ok) {
          this.send(socket, { type: 'ERROR', message: result.error });
          return;
        }
        this.lobbyPlayers = rotated;
        this.clearActiveTimer();
        this.undoStack = [];
        this.state = result.state;
        this.touchActivity();
        this.scheduleActiveTimer();
        this.send(socket, { type: 'INFO', message: 'Rematch started — rotated 1st seat!' });
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_RESET_TO_LOBBY': {
        if (!this.requireHost(session, socket)) return;
        this.clearActiveTimer();
        this.undoStack = [];
        this.state = createLobbyState(this.state.config);
        this.touchActivity();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'HOST_SKIP_TIMER': {
        if (!this.requireHost(session, socket)) return;
        if (!this.state.activeTimer) return;
        this.clearActiveTimer();
        const result = advanceTimer(this.state, Date.now());
        if (result.ok) {
          this.state = result.state;
          this.touchActivity();
          this.scheduleActiveTimer();
          this.broadcast();
          this.notifyStateChanged();
        }
        return;
      }
      case 'HOST_TOGGLE_PAUSE': {
        if (!this.requireHost(session, socket)) return;
        if (!this.state.activeTimer) return;
        this.clearActiveTimer();
        const result = togglePauseTimer(this.state, Date.now());
        if (result.ok) {
          this.state = result.state;
          this.touchActivity();
          this.scheduleActiveTimer();
          this.broadcast();
          this.notifyStateChanged();
        }
        return;
      }
      case 'HOST_SET_AUTOPILOT': {
        if (!this.requireHost(session, socket)) return;
        const target = this.state.players.find((p) => p.id === msg.playerId);
        if (!target || target.isTestPlayer) {
          this.send(socket, { type: 'ERROR', message: 'Invalid seat for auto-pilot.' });
          return;
        }
        if (msg.enabled && target.connected) {
          this.send(socket, { type: 'ERROR', message: 'Player is currently connected.' });
          return;
        }
        target.autoPilot = msg.enabled;
        this.touchActivity();
        this.send(socket, {
          type: 'INFO',
          message: msg.enabled
            ? `Host enabled auto-pass/play for [${target.joinOrder}] ${target.name}.`
            : `Released auto-pilot for [${target.joinOrder}] ${target.name}.`,
        });
        this.scheduleAutoPilotAction();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      case 'GAME_ACTION': {
        if (msg.action.type === 'ADVANCE_ROUND') {
          if (!this.requireHost(session, socket)) return;
          const actorPlayerId =
            this.state.players.length > 0
              ? (session.playerId ?? this.state.players[0].id)
              : session.playerId;
          if (!actorPlayerId) {
            this.send(socket, { type: 'ERROR', message: 'No active players in room.' });
            return;
          }
          const result = applyGameAction(
            this.state,
            {
              ...msg.action,
              playerId: actorPlayerId,
            },
            { isHost: true }
          );
          if (!result.ok) {
            this.send(socket, { type: 'ERROR', message: result.error });
            return;
          }
          this.pushUndoSnapshot();
          this.state = result.state;
          this.touchActivity();
          this.scheduleActiveTimer();
          this.broadcast();
          this.notifyStateChanged();
          return;
        }
        const isHost = this.isHost(session);
        const requestedPlayerId =
          (msg.actAsPlayerId || undefined) ??
          session.playerId ??
          (msg.action.type === 'CONTINUE_AFTER_AUCTION' &&
          isHost &&
          this.state.players.length > 0
            ? this.state.players[0].id
            : null);
        if (!requestedPlayerId) {
          this.send(socket, { type: 'ERROR', message: 'Join the room with your name first.' });
          return;
        }
        if (
          requestedPlayerId !== session.playerId &&
          !(msg.action.type === 'CONTINUE_AFTER_AUCTION' && isHost && session.playerId === null)
        ) {
          const targetPlayer = this.state.players.find((p) => p.id === requestedPlayerId);
          const allowed =
            isHost &&
            targetPlayer !== undefined &&
            (targetPlayer.isTestPlayer ||
              Boolean(targetPlayer.autoPilot) ||
              (this.hotSeatEnabled && !this.hasOtherHumans(session)));
          if (!allowed) {
            this.send(socket, { type: 'ERROR', message: 'Not authorized to act for another player.' });
            return;
          }
        }
        const actionWithPlayer = { ...msg.action, playerId: requestedPlayerId };
        const result = applyGameAction(this.state, actionWithPlayer, { isHost });
        if (!result.ok) {
          this.send(socket, { type: 'ERROR', message: result.error });
          return;
        }
        if (actionWithPlayer.type !== 'CONTINUE_AFTER_AUCTION') {
          this.pushUndoSnapshot();
        }
        this.state = result.state;
        this.touchActivity();
        this.scheduleActiveTimer();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
    }
  }

  private onJoinRoom(session: ClientSession, rawName: string): void {
    const cleanName = rawName.trim().slice(0, 20);
    if (!cleanName) {
      if (session.socket) this.send(session.socket, { type: 'ERROR', message: 'Please enter a name.' });
      return;
    }

    // Already seated: update name if in lobby
    if (session.playerId) {
      const existing = this.lobbyPlayers.find((p) => p.id === session.playerId);
      if (existing) {
        if (this.state.phase === 'LOBBY') existing.name = cleanName;
        existing.connected = true;
      }
      const gp = this.state.players.find((p) => p.id === session.playerId);
      if (gp) gp.connected = true;
      this.touchActivity();
      this.broadcast();
      this.notifyStateChanged();
      return;
    }

    if (this.state.phase !== 'LOBBY') {
      // Allow reconnecting to a disconnected seat with the same name
      const match = this.lobbyPlayers.find(
        (p) => !p.connected && !p.isTestPlayer && p.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (match) {
        match.sessionToken = session.sessionToken;
        match.connected = true;
        session.playerId = match.id;
        const gp = this.state.players.find((p) => p.id === match.id);
        if (gp) {
          gp.connected = true;
          gp.autoPilot = false;
        }
        this.touchActivity();
        this.scheduleAutoPilotAction();
        this.syncSchedule();
        this.broadcast();
        this.notifyStateChanged();
        return;
      }
      if (session.socket) {
        this.send(session.socket, { type: 'ERROR', message: 'Game already in progress. Ask Host to return to lobby.' });
      }
      return;
    }

    const { maxPlayers } = getPlayerBounds(this.state.config.mode);
    if (this.lobbyPlayers.length >= maxPlayers) {
      if (session.socket) {
        this.send(session.socket, {
          type: 'ERROR',
          message: `Room is full (${maxPlayers}/${maxPlayers} in ${this.state.config.mode} mode).`,
        });
      }
      return;
    }

    const playerId = randomToken('p');
    session.playerId = playerId;
    this.lobbyPlayers.push({
      id: playerId,
      name: cleanName,
      joinOrder: this.nextJoinOrder++,
      sessionToken: session.sessionToken,
      isTestPlayer: false,
      connected: true,
    });
    this.touchActivity();
    this.broadcast();
    this.notifyStateChanged();
  }

  private isHost(session: ClientSession): boolean {
    return this.hostSessionToken !== null && session.sessionToken === this.hostSessionToken;
  }

  private requireHost(session: ClientSession, socket: SocketLike): boolean {
    if (!this.isHost(session)) {
      this.send(socket, { type: 'ERROR', message: 'Host PIN required.' });
      return false;
    }
    return true;
  }

  private activateEasterEgg(): void {
    if (!this.easterEggConfig) return;
    this.easterEggActive = true;
    this.easterEggMeta = {
      label: this.easterEggConfig.label,
      badge: this.easterEggConfig.badge,
      artists: structuredClone(this.easterEggConfig.artists),
    };
    this.roomName = this.easterEggConfig.label;
    this.broadcastInfo('Party Easter Egg unlocked!');
    if (this.easterEggConfig.artPackUrl) {
      this.hydrateEasterEggPhotos();
    }
  }

  private hydrateEasterEggPhotos(): void {
    if (!this.easterEggActive || !this.easterEggConfig?.artPackUrl) return;
    const config = this.easterEggConfig;
    const epoch = ++this.easterEggFetchEpoch;
    this.easterEggPhotoStatus = 'LOADING';
    void this.fetchEasterEggPack(config)
      .then((res) => {
        if (this.disposed || epoch !== this.easterEggFetchEpoch || !this.easterEggActive) {
          return;
        }
        if (res.ok) {
          this.customArt = this.dedupeArtItems(res.items.slice(0, MAX_CUSTOM_ART_ITEMS));
          this.artRevision += 1;
          this.easterEggPhotoStatus = 'LOADED';
          this.easterEggPhotoCount = this.customArt.length;
          this.touchActivity();
          if (res.skipped && res.skipped > 0) {
            this.broadcastInfo(
              `Party photos loaded (${this.customArt.length} ready, ${res.skipped} skipped).`
            );
          } else {
            this.broadcastInfo('Party photos loaded.');
          }
        } else {
          this.easterEggPhotoStatus = 'ERROR';
          this.broadcastInfo('Failed to load party photos.');
        }
        this.broadcast();
        this.notifyStateChanged();
      })
      .catch(() => {
        if (this.disposed || epoch !== this.easterEggFetchEpoch || !this.easterEggActive) {
          return;
        }
        this.easterEggPhotoStatus = 'ERROR';
        this.broadcastInfo('Failed to load party photos.');
        this.broadcast();
        this.notifyStateChanged();
      });
  }

  private broadcastInfo(message: string): void {
    const notice: ServerMessage = { type: 'INFO', message };
    for (const s of this.sessions.values()) {
      if (s.socket) this.send(s.socket, notice);
    }
  }

  private dedupeArtItems(items: CustomArtItem[]): CustomArtItem[] {
    const usedIds = new Set<string>();
    const out: CustomArtItem[] = [];
    for (const item of items) {
      let uniqueId = (item.id || '').trim() || randomToken('art');
      while (usedIds.has(uniqueId)) {
        uniqueId = `${uniqueId}_${randomToken('d').slice(-4)}`;
      }
      usedIds.add(uniqueId);
      out.push(uniqueId === item.id ? item : { ...item, id: uniqueId });
    }
    return out;
  }

  private buildRoomMeta(includeCustomArt = true): RoomMeta {
    const bounds = getPlayerBounds(this.state.config.mode);
    const hostSession = this.hostSessionToken ? this.sessions.get(this.hostSessionToken) : undefined;
    const hostPlayerId = hostSession?.playerId ?? null;
    return {
      roomName: this.roomName,
      roomCode: this.roomCode,
      hasRoomPin: this.roomHostPin !== null,
      ...(this.easterEggActive && this.easterEggMeta
        ? {
            easterEgg: {
              active: true,
              label: this.easterEggMeta.label,
              badge: this.easterEggMeta.badge,
              artists: this.easterEggMeta.artists,
              hasPhotoPackUrl: Boolean(this.easterEggConfig?.artPackUrl),
              photoPackStatus: this.easterEggPhotoStatus,
              photoPackCount: this.easterEggPhotoCount,
            },
          }
        : {}),
      hostClaimed: this.hostSessionToken !== null,
      hostPlayerId,
      hotSeatEnabled: this.hotSeatEnabled,
      config: this.state.config,
      players: this.lobbyPlayers.map((p, idx) => ({
        id: p.id,
        name: p.name,
        joinOrder: p.joinOrder,
        seatIndex: idx,
        connected: p.connected,
        isHost: p.sessionToken !== null && p.sessionToken === this.hostSessionToken,
        isTestPlayer: p.isTestPlayer,
        autoPilot: Boolean(this.state.players.find((gp) => gp.id === p.id)?.autoPilot),
      })),
      customArt: includeCustomArt
        ? this.customArt.map((a) => ({
            id: a.id,
            title: a.title,
            artistId: a.artistId,
            dataUrl: a.dataUrl,
          }))
        : [],
      customArtCount: this.customArt.length,
      artRevision: this.artRevision,
      ...(includeCustomArt ? {} : { customArtUnchanged: true }),
      minPlayers: bounds.minPlayers,
      maxPlayers: bounds.maxPlayers,
      canUndo: this.state.phase !== 'LOBBY' && this.undoStack.length > 0,
    };
  }

  private hasTestPlayers(): boolean {
    return (
      this.state.players.some((p) => p.isTestPlayer) ||
      this.lobbyPlayers.some((p) => p.isTestPlayer)
    );
  }

  private hasOtherHumans(session: ClientSession): boolean {
    return this.lobbyPlayers.some(
      (p) => !p.isTestPlayer && p.sessionToken !== session.sessionToken
    );
  }

  private getSanitizeOptions(session: ClientSession): SanitizeOptions {
    if (!this.isHost(session)) return {};
    if (this.hotSeatEnabled && !this.hasOtherHumans(session)) {
      return { revealAllForHotSeat: true };
    }
    if (this.hasTestPlayers() && !this.state.config.botAutoPlay) {
      return { revealTestPlayersOnly: true };
    }
    return {};
  }

  private sendWelcome(session: ClientSession): void {
    if (!session.socket) return;
    const isHost = this.isHost(session);
    session.lastSentArtRevision = this.artRevision;
    const payload: ServerMessage = {
      type: 'WELCOME',
      sessionToken: session.sessionToken,
      playerId: session.playerId,
      isHost,
      room: this.buildRoomMeta(true),
      state: sanitizeStateForViewer(this.state, session.playerId, this.getSanitizeOptions(session)),
    };
    this.send(session.socket, payload);
  }

  private broadcast(): void {
    let metaFull: RoomMeta | null = null;
    let metaSlim: RoomMeta | null = null;
    for (const session of this.sessions.values()) {
      if (!session.socket) continue;
      const includeArt = session.lastSentArtRevision !== this.artRevision;
      const room = includeArt
        ? (metaFull ??= this.buildRoomMeta(true))
        : (metaSlim ??= this.buildRoomMeta(false));
      const isHost = this.isHost(session);
      const payload: ServerMessage = {
        type: 'ROOM_UPDATE',
        playerId: session.playerId,
        isHost,
        room,
        state: sanitizeStateForViewer(this.state, session.playerId, this.getSanitizeOptions(session)),
      };
      this.send(session.socket, payload);
      if (includeArt) {
        session.lastSentArtRevision = this.artRevision;
      }
    }
  }

  private clearActiveTimer(): void {
    if (this.timerHandle !== null) {
      clearTimeout(this.timerHandle);
      this.timerHandle = null;
    }
    if (this.autoActHandle !== null) {
      clearTimeout(this.autoActHandle);
      this.autoActHandle = null;
    }
    if (this.idleHandle !== null) {
      clearTimeout(this.idleHandle);
      this.idleHandle = null;
    }
  }

  private getSafeAutoPilotAction(playerId: string) {
    const p = this.state.players.find((pl) => pl.id === playerId);
    if (!p || this.state.activeTimer?.kind === 'BEAT') return null;
    if (this.state.phase === 'AWAITING_CARD_PLAY' && this.state.currentTurnPlayerId === playerId && p.hand.length > 0) {
      return { type: 'PLAY_CARD' as const, playerId, cardId: p.hand[0].id };
    }
    const a = this.state.auction;
    if (!a) return null;
    if (a.kind === 'DOUBLE_OFFER' && a.offerTurnPlayerId === playerId) {
      return { type: 'DECLINE_DOUBLE_SECOND' as const, playerId };
    }
    if (a.kind === 'OPEN' && a.highestBidderId !== playerId && !a.passedPlayerIds.includes(playerId)) {
      return { type: 'OPEN_PASS' as const, playerId };
    }
    if (a.kind === 'ONCE_AROUND' && a.turnQueue[a.queueIndex] === playerId) {
      return { type: 'ONCE_PASS' as const, playerId };
    }
    if (a.kind === 'HIDDEN') {
      if (a.rebid) {
        if (
          a.rebid.tiedPlayerIds.includes(playerId) &&
          a.rebid.highestBidderId !== playerId &&
          !a.rebid.passedPlayerIds.includes(playerId)
        ) {
          return { type: 'HIDDEN_REBID_PASS' as const, playerId };
        }
      } else if (!(playerId in a.submittedBids)) {
        return { type: 'HIDDEN_SUBMIT_BID' as const, playerId, amount: 0 };
      }
    }
    if (a.kind === 'FIXED_PRICE') {
      if (a.substep === 'SET_PRICE' && a.auctioneerId === playerId) {
        const minPrice = p.cash > 0 ? 1 : 0;
        const artistVal = getCumulativeArtistValue(
          this.state.marketValues,
          a.lotCards[0].artist,
          this.state.round
        );
        const heuristic = (10 + Math.floor(artistVal / 2)) * a.lotCards.length;
        return {
          type: 'FIXED_SET_PRICE' as const,
          playerId,
          price: Math.min(p.cash, Math.max(minPrice, heuristic)),
        };
      }
      if (a.substep === 'OFFER_AROUND' && a.turnQueue[a.queueIndex] === playerId) {
        return { type: 'FIXED_PASS' as const, playerId };
      }
    }
    return null;
  }

  public getNextWakeTime(now = Date.now()): number | null {
    let next: number | null = null;
    const consider = (ts: number) => {
      if (next === null || ts < next) {
        next = ts;
      }
    };

    if (!this.isEmptyRoom()) {
      const threshold =
        this.socketToToken.size === 0 ? this.idleTimeoutMs : this.hardIdleTimeoutMs;
      consider(this.lastActivityAt + threshold);
    }

    const timer = this.state.activeTimer;
    if (
      this.state.config.timersEnabled &&
      timer &&
      !timer.paused &&
      !timer.manualOnly
    ) {
      consider(Math.max(now + 20, timer.endsAt));
    }

    if (!timer?.paused && timer?.kind !== 'BEAT') {
      const autoIds = this.state.players.filter((p) => p.autoPilot).map((p) => p.id);
      if (autoIds.some((id) => this.getSafeAutoPilotAction(id) !== null)) {
        consider(now + 1200);
      } else if (this.state.config.botAutoPlay) {
        const botIds = new Set(
          this.state.players.filter((p) => p.isTestPlayer).map((p) => p.id)
        );
        if (botIds.size > 0) {
          const pendingBotId = getPendingBotPlayerId(this.state, botIds);
          if (pendingBotId && chooseBotAction(this.state, pendingBotId)) {
            consider(now + 950);
          }
        }
      }
    }

    return next;
  }

  public resetIfIdle(now = Date.now()): boolean {
    if (this.isEmptyRoom()) return false;
    const threshold =
      this.socketToToken.size === 0 ? this.idleTimeoutMs : this.hardIdleTimeoutMs;
    if (now - this.lastActivityAt < threshold) return false;

    this.clearActiveTimer();
    this.state = createLobbyState();
    this.hostSessionToken = null;
    this.roomHostPin = null;
    this.easterEggActive = false;
    this.easterEggMeta = null;
    this.easterEggPhotoStatus = 'IDLE';
    this.easterEggPhotoCount = 0;
    this.easterEggFetchEpoch += 1;
    this.roomName = this.roomCode ? `ROOM ${this.roomCode}` : 'PRIVATE GALLERY';
    this.hotSeatEnabled = false;
    this.customArt = [];
    this.artRevision += 1;
    this.lobbyPlayers = [];
    this.undoStack = [];
    this.testPlayerSeq = 1;
    this.nextJoinOrder = 1;
    this.lastActivityAt = now;

    // Keep live sockets attached to clean fresh sessions; prune disconnected ones
    const activeSessions = new Map<string, ClientSession>();
    for (const [token, session] of this.sessions.entries()) {
      if (session.socket) {
        session.playerId = null;
        activeSessions.set(token, session);
      }
    }
    this.sessions = activeSessions;

    this.broadcast();
    this.notifyStateChanged();
    return true;
  }

  public handleScheduledWake(now = Date.now()): boolean {
    if (this.resetIfIdle(now)) return true;

    const timer = this.state.activeTimer;
    if (
      this.state.config.timersEnabled &&
      timer &&
      !timer.paused &&
      !timer.manualOnly &&
      now >= timer.endsAt
    ) {
      const result = advanceTimer(this.state, now);
      if (result.ok) {
        this.state = result.state;
        this.touchActivity(now);
        this.scheduleActiveTimer();
        this.broadcast();
        this.notifyStateChanged();
        return true;
      }
    }

    if (!timer?.paused && timer?.kind !== 'BEAT') {
      const autoIds = this.state.players.filter((p) => p.autoPilot).map((p) => p.id);
      for (const id of autoIds) {
        const action = this.getSafeAutoPilotAction(id);
        if (action) {
          const res = applyGameAction(this.state, action);
          if (res.ok) {
            this.state = res.state;
            this.touchActivity(now);
            this.scheduleActiveTimer();
            this.broadcast();
            this.notifyStateChanged();
            return true;
          }
        }
      }

      if (this.state.config.botAutoPlay) {
        const botIds = new Set(
          this.state.players.filter((p) => p.isTestPlayer).map((p) => p.id)
        );
        if (botIds.size > 0) {
          const pendingBotId = getPendingBotPlayerId(this.state, botIds);
          if (pendingBotId) {
            const fresh = chooseBotAction(this.state, pendingBotId);
            if (fresh) {
              const res = applyGameAction(this.state, fresh);
              if (res.ok) {
                this.pushUndoSnapshot();
                this.state = res.state;
                this.touchActivity(now);
                this.scheduleActiveTimer();
                this.broadcast();
                this.notifyStateChanged();
                return true;
              }
            }
          }
        }
      }
    }

    this.syncSchedule();
    return false;
  }

  private scheduleIdleTimer(): void {
    if (this.idleHandle !== null) {
      clearTimeout(this.idleHandle);
      this.idleHandle = null;
    }
    if (this.externalScheduler || this.isEmptyRoom()) return;
    const threshold =
      this.socketToToken.size === 0 ? this.idleTimeoutMs : this.hardIdleTimeoutMs;
    const delay = Math.min(
      MAX_TIMEOUT_MS,
      Math.max(50, this.lastActivityAt + threshold - Date.now())
    );
    this.idleHandle = setTimeout(() => {
      this.idleHandle = null;
      if (!this.resetIfIdle(Date.now())) {
        this.scheduleIdleTimer();
      }
    }, delay);
    if (typeof (this.idleHandle as { unref?: () => void }).unref === 'function') {
      (this.idleHandle as { unref: () => void }).unref();
    }
  }

  private syncSchedule(): void {
    this.scheduleIdleTimer();
    this.onScheduleNextWake?.(this.getNextWakeTime());
  }

  private scheduleAutoPilotAction(): void {
    if (this.autoActHandle !== null) {
      clearTimeout(this.autoActHandle);
      this.autoActHandle = null;
    }
    if (this.externalScheduler) return;
    if (this.state.activeTimer?.paused || this.state.activeTimer?.kind === 'BEAT') return;

    // 1. Disconnected humans placed in safe auto-pilot mode by Host
    const autoIds = this.state.players.filter((p) => p.autoPilot).map((p) => p.id);
    for (const id of autoIds) {
      const action = this.getSafeAutoPilotAction(id);
      if (action) {
        this.autoActHandle = setTimeout(() => {
          this.autoActHandle = null;
          if (this.state.activeTimer?.paused || this.state.activeTimer?.kind === 'BEAT') return;
          const livePlayer = this.state.players.find((p) => p.id === id);
          if (!livePlayer?.autoPilot) return;
          const freshAction = this.getSafeAutoPilotAction(id);
          if (!freshAction) return;
          const res = applyGameAction(this.state, freshAction);
          if (res.ok) {
            this.state = res.state;
            this.touchActivity();
            this.scheduleActiveTimer();
            this.broadcast();
            this.notifyStateChanged();
          }
        }, 1200);
        return;
      }
    }

    // 2. Optional smart Bot Auto-Play for test bots
    if (!this.state.config.botAutoPlay) return;
    const botIds = new Set(this.state.players.filter((p) => p.isTestPlayer).map((p) => p.id));
    if (botIds.size === 0) return;
    const pendingBotId = getPendingBotPlayerId(this.state, botIds);
    if (!pendingBotId) return;
    const botAction = chooseBotAction(this.state, pendingBotId);
    if (!botAction) return;

    this.autoActHandle = setTimeout(() => {
      this.autoActHandle = null;
      if (this.state.activeTimer?.paused || this.state.activeTimer?.kind === 'BEAT') return;
      if (!this.state.config.botAutoPlay) return;
      const liveBot = this.state.players.find((p) => p.id === pendingBotId);
      if (!liveBot?.isTestPlayer) return;
      const fresh = chooseBotAction(this.state, pendingBotId);
      if (!fresh) return;
      const res = applyGameAction(this.state, fresh);
      if (res.ok) {
        this.pushUndoSnapshot();
        this.state = res.state;
        this.touchActivity();
        this.scheduleActiveTimer();
        this.broadcast();
        this.notifyStateChanged();
      }
    }, 950);
  }

  private scheduleActiveTimer(): void {
    this.clearActiveTimer();
    this.syncSchedule();
    if (this.externalScheduler) return;
    const timer = this.state.activeTimer;
    if (timer?.paused) return;
    this.scheduleAutoPilotAction();
    if (!timer || timer.manualOnly || !this.state.config.timersEnabled) return;
    const expectedId = timer.id;
    const delay = Math.max(20, timer.endsAt - Date.now());
    this.timerHandle = setTimeout(() => {
      this.timerHandle = null;
      if (!this.state.config.timersEnabled) return;
      if (this.state.activeTimer?.id !== expectedId) return;
      const result = advanceTimer(this.state, Date.now());
      if (result.ok) {
        this.state = result.state;
        this.touchActivity();
        this.scheduleActiveTimer();
        this.broadcast();
        this.notifyStateChanged();
      }
    }, delay);
  }

  public dispose(): void {
    this.disposed = true;
    this.easterEggFetchEpoch += 1;
    this.clearActiveTimer();
  }

  private send(socket: SocketLike, msg: ServerMessage): void {
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      // Ignore closed socket write errors
    }
  }
}
