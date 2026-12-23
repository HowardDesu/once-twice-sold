import { chooseBotAction, getPendingBotPlayerId } from '../src/shared/botAI';
import { DEFAULT_CONFIG_FOR_MODE, getPlayerBounds } from '../src/shared/constants';
import {
  SanitizeOptions,
  advanceTimer,
  applyGameAction,
  createLobbyState,
  sanitizeStateForViewer,
  startNewGame,
  togglePauseTimer,
} from '../src/shared/engine';
import {
  ClientMessage,
  CustomArtItem,
  GameConfig,
  GameState,
  RoomMeta,
  ServerMessage,
} from '../src/shared/types';

export interface SocketLike {
  send(data: string): void;
}

interface ClientSession {
  sessionToken: string;
  playerId: string | null;
  socket: SocketLike | null;
}

const MAX_CUSTOM_ART_ITEMS = 70;
const MAX_DATA_URL_LENGTH = 350_000;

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
  private readonly roomName: string;
  private state: GameState;
  private hostSessionToken: string | null = null;
  private hotSeatEnabled = false;
  private customArt: CustomArtItem[] = [];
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
  private timerHandle: ReturnType<typeof setTimeout> | null = null;
  private autoActHandle: ReturnType<typeof setTimeout> | null = null;
  private undoStack: GameState[] = [];
  private static readonly MAX_UNDO_STEPS = 5;

  private pushUndoSnapshot(): void {
    this.undoStack.push(structuredClone(this.state));
    if (this.undoStack.length > RoomManager.MAX_UNDO_STEPS) {
      this.undoStack.splice(0, this.undoStack.length - RoomManager.MAX_UNDO_STEPS);
    }
  }

  constructor(options: { hostPin?: string; roomName?: string } = {}) {
    this.hostPin = options.hostPin?.trim() || '1234';
    this.roomName = options.roomName || 'PRIVATE GALLERY';
    this.state = createLobbyState();
  }

  public getHostPin(): string {
    return this.hostPin;
  }

  public handleOpen(socket: SocketLike): void {
    const tempToken = randomToken('sess');
    const session: ClientSession = { sessionToken: tempToken, playerId: null, socket };
    this.sessions.set(tempToken, session);
    this.socketToToken.set(socket, tempToken);
    this.sendWelcome(session);
  }

  public handleClose(socket: SocketLike): void {
    const token = this.socketToToken.get(socket);
    this.socketToToken.delete(socket);
    if (!token) return;
    const session = this.sessions.get(token);
    if (!session) return;
    session.socket = null;

    if (session.playerId) {
      const lp = this.lobbyPlayers.find((p) => p.id === session.playerId);
      if (lp && !lp.isTestPlayer) {
        lp.connected = false;
      }
      const gp = this.state.players.find((p) => p.id === session.playerId);
      if (gp && !gp.isTestPlayer) {
        gp.connected = false;
      }
      this.broadcast();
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
          existing.socket = socket;
          this.socketToToken.set(socket, existing.sessionToken);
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
      this.sendWelcome(session);
      this.broadcast();
      return;
    }

    switch (msg.type) {
      case 'JOIN_ROOM': {
        this.onJoinRoom(session, msg.name);
        return;
      }
      case 'CLAIM_HOST': {
        if (msg.pin.trim() !== this.hostPin) {
          this.send(socket, { type: 'ERROR', message: 'Incorrect Host PIN.' });
          return;
        }
        this.hostSessionToken = session.sessionToken;
        this.send(socket, { type: 'INFO', message: 'Host controls unlocked.' });
        this.broadcast();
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
        }
        this.broadcast();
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
        this.broadcast();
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
        this.broadcast();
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
        this.broadcast();
        return;
      }
      case 'HOST_UNDO': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase === 'LOBBY' || this.undoStack.length === 0) {
          this.send(socket, { type: 'ERROR', message: 'Nothing to undo.' });
          return;
        }
        this.clearActiveTimer();
        const prev = this.undoStack.pop()!;
        const now = Date.now();
        if (prev.activeTimer && !prev.activeTimer.paused) {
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
        this.scheduleActiveTimer();
        this.send(socket, { type: 'INFO', message: 'Undid last action.' });
        this.broadcast();
        return;
      }
      case 'HOST_UPLOAD_ART': {
        if (!this.requireHost(session, socket)) return;
        let added = 0;
        for (const img of msg.images) {
          if (this.customArt.length >= MAX_CUSTOM_ART_ITEMS) break;
          if (!img.dataUrl.startsWith('data:image/')) continue;
          if (img.dataUrl.length > MAX_DATA_URL_LENGTH) continue;
          this.customArt.push({
            id: img.id || randomToken('art'),
            title: (img.title || 'Custom Piece').slice(0, 48),
            dataUrl: img.dataUrl,
            artistId: msg.artistId,
          });
          added += 1;
        }
        this.send(socket, { type: 'INFO', message: `Uploaded ${added} artwork${added === 1 ? '' : 's'}.` });
        this.broadcast();
        return;
      }
      case 'HOST_CLEAR_ART': {
        if (!this.requireHost(session, socket)) return;
        this.customArt = [];
        this.send(socket, { type: 'INFO', message: 'Cleared custom artwork. Reverted to colored placeholders.' });
        this.broadcast();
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
        });
        if (!result.ok) {
          this.send(socket, { type: 'ERROR', message: result.error });
          return;
        }
        this.undoStack = [];
        this.state = result.state;
        this.scheduleActiveTimer();
        this.broadcast();
        return;
      }
      case 'HOST_REMATCH': {
        if (!this.requireHost(session, socket)) return;
        if (this.state.phase !== 'GAME_OVER') {
          this.send(socket, { type: 'ERROR', message: 'Rematch is only available after Game Over.' });
          return;
        }
        if (this.lobbyPlayers.length > 1) {
          this.lobbyPlayers = [...this.lobbyPlayers.slice(1), this.lobbyPlayers[0]];
        }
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
        });
        if (!result.ok) {
          this.send(socket, { type: 'ERROR', message: result.error });
          return;
        }
        this.clearActiveTimer();
        this.undoStack = [];
        this.state = result.state;
        this.scheduleActiveTimer();
        this.send(socket, { type: 'INFO', message: 'Rematch started — rotated 1st seat!' });
        this.broadcast();
        return;
      }
      case 'HOST_RESET_TO_LOBBY': {
        if (!this.requireHost(session, socket)) return;
        this.clearActiveTimer();
        this.undoStack = [];
        this.state = createLobbyState(this.state.config);
        this.broadcast();
        return;
      }
      case 'HOST_SKIP_TIMER': {
        if (!this.requireHost(session, socket)) return;
        if (!this.state.activeTimer) return;
        this.clearActiveTimer();
        const result = advanceTimer(this.state, Date.now());
        if (result.ok) {
          this.state = result.state;
          this.scheduleActiveTimer();
          this.broadcast();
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
          this.scheduleActiveTimer();
          this.broadcast();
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
        this.send(socket, {
          type: 'INFO',
          message: msg.enabled
            ? `Host enabled auto-pass/play for [${target.joinOrder}] ${target.name}.`
            : `Released auto-pilot for [${target.joinOrder}] ${target.name}.`,
        });
        this.scheduleAutoPilotAction();
        this.broadcast();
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
          const result = applyGameAction(this.state, {
            ...msg.action,
            playerId: actorPlayerId,
          });
          if (!result.ok) {
            this.send(socket, { type: 'ERROR', message: result.error });
            return;
          }
          this.pushUndoSnapshot();
          this.state = result.state;
          this.scheduleActiveTimer();
          this.broadcast();
          return;
        }
        const isHost = this.isHost(session);
        const requestedPlayerId = msg.actAsPlayerId ?? session.playerId;
        if (!requestedPlayerId) {
          this.send(socket, { type: 'ERROR', message: 'Join the room with your name first.' });
          return;
        }
        if (requestedPlayerId !== session.playerId) {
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
        this.scheduleActiveTimer();
        this.broadcast();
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
      this.broadcast();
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
        this.broadcast();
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
    this.broadcast();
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

  private buildRoomMeta(): RoomMeta {
    const bounds = getPlayerBounds(this.state.config.mode);
    const hostSession = this.hostSessionToken ? this.sessions.get(this.hostSessionToken) : undefined;
    const hostPlayerId = hostSession?.playerId ?? null;
    return {
      roomName: this.roomName,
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
      customArt: this.customArt.map((a) => ({
        id: a.id,
        title: a.title,
        artistId: a.artistId,
        dataUrl: a.dataUrl,
      })),
      customArtCount: this.customArt.length,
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
    if (this.hasTestPlayers()) {
      return { revealTestPlayersOnly: true };
    }
    return {};
  }

  private sendWelcome(session: ClientSession): void {
    if (!session.socket) return;
    const isHost = this.isHost(session);
    const payload: ServerMessage = {
      type: 'WELCOME',
      sessionToken: session.sessionToken,
      playerId: session.playerId,
      isHost,
      room: this.buildRoomMeta(),
      state: sanitizeStateForViewer(this.state, session.playerId, this.getSanitizeOptions(session)),
    };
    this.send(session.socket, payload);
  }

  private broadcast(): void {
    const room = this.buildRoomMeta();
    for (const session of this.sessions.values()) {
      if (!session.socket) continue;
      const isHost = this.isHost(session);
      const payload: ServerMessage = {
        type: 'ROOM_UPDATE',
        playerId: session.playerId,
        isHost,
        room,
        state: sanitizeStateForViewer(this.state, session.playerId, this.getSanitizeOptions(session)),
      };
      this.send(session.socket, payload);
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
        return { type: 'FIXED_SET_PRICE' as const, playerId, price: Math.min(p.cash, Math.max(minPrice, 10)) };
      }
      if (a.substep === 'OFFER_AROUND' && a.turnQueue[a.queueIndex] === playerId) {
        return { type: 'FIXED_PASS' as const, playerId };
      }
    }
    return null;
  }

  private scheduleAutoPilotAction(): void {
    if (this.autoActHandle !== null) {
      clearTimeout(this.autoActHandle);
      this.autoActHandle = null;
    }
    if (this.state.activeTimer?.paused || this.state.activeTimer?.kind === 'BEAT') return;

    // 1. Disconnected humans placed in safe auto-pilot mode by Host
    const autoIds = this.state.players.filter((p) => p.autoPilot).map((p) => p.id);
    for (const id of autoIds) {
      const action = this.getSafeAutoPilotAction(id);
      if (action) {
        this.autoActHandle = setTimeout(() => {
          this.autoActHandle = null;
          if (this.state.activeTimer?.paused || this.state.activeTimer?.kind === 'BEAT') return;
          const res = applyGameAction(this.state, action);
          if (res.ok) {
            this.state = res.state;
            this.scheduleActiveTimer();
            this.broadcast();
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
      const fresh = chooseBotAction(this.state, pendingBotId);
      if (!fresh) return;
      const res = applyGameAction(this.state, fresh);
      if (res.ok) {
        this.pushUndoSnapshot();
        this.state = res.state;
        this.scheduleActiveTimer();
        this.broadcast();
      }
    }, 950);
  }

  private scheduleActiveTimer(): void {
    this.clearActiveTimer();
    const timer = this.state.activeTimer;
    if (timer?.paused) return;
    this.scheduleAutoPilotAction();
    if (!timer || timer.manualOnly || !this.state.config.timersEnabled) return;
    const expectedId = timer.id;
    const delay = Math.max(20, timer.endsAt - Date.now());
    this.timerHandle = setTimeout(() => {
      this.timerHandle = null;
      if (this.state.activeTimer?.id !== expectedId) return;
      const result = advanceTimer(this.state, Date.now());
      if (result.ok) {
        this.state = result.state;
        this.scheduleActiveTimer();
        this.broadcast();
      }
    }, delay);
  }

  public dispose(): void {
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
