import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { chooseBotAction, getPendingBotPlayerId } from '../shared/botAI';
import { DEFAULT_CONFIG_FOR_MODE, getPlayerBounds } from '../shared/constants';
import {
  advanceTimer,
  applyGameAction,
  createLobbyState,
  sanitizeStateForViewer,
  startNewGame,
  togglePauseTimer,
} from '../shared/engine';
import {
  generateRoomCode,
  getSessionStorageKey,
  normalizeRoomCode,
  parseRoomCodeFromSearch,
  RECENT_ROOM_STORAGE_KEY,
} from '../shared/roomCode';
import {
  ArtistId,
  ClientMessage,
  CustomArtItem,
  GameAction,
  GameConfig,
  GameState,
  RoomMeta,
  SanitizedGameState,
  ServerMessage,
} from '../shared/types';

export type TransportMode = 'ONLINE' | 'OFFLINE';

function readInitialRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  return parseRoomCodeFromSearch(window.location.search);
}

function readRecentRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeRoomCode(window.localStorage.getItem(RECENT_ROOM_STORAGE_KEY));
  } catch {
    return null;
  }
}

function syncRoomUrl(code: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // Ignore history errors
  }
}

interface OfflineState {
  game: GameState;
  lobbyPlayers: Array<{ id: string; name: string; joinOrder: number; isTestPlayer: boolean }>;
  customArt: CustomArtItem[];
  hotSeatEnabled: boolean;
  isHost: boolean;
  myPlayerId: string | null;
  testSeq: number;
  nextJoinOrder: number;
  undoStack: GameState[];
  error: string | null;
  info: string | null;
}

const MAX_UNDO_STEPS = 5;

type OfflineAction =
  | { type: 'JOIN'; name: string }
  | { type: 'CLAIM_HOST' }
  | { type: 'UPDATE_CONFIG'; patch?: Partial<GameConfig>; hotSeatEnabled?: boolean }
  | { type: 'ADD_TEST_PLAYER'; name?: string }
  | { type: 'REMOVE_PLAYER'; playerId: string }
  | { type: 'REORDER_PLAYERS'; playerIds: string[] }
  | { type: 'REINDEX_PLAYERS' }
  | { type: 'UPLOAD_ART'; artistId?: ArtistId; images: Array<{ id: string; title: string; dataUrl: string }> }
  | { type: 'CLEAR_ART'; artistId?: ArtistId; artId?: string }
  | { type: 'ASSIGN_ART'; artId: string; artistId?: ArtistId }
  | { type: 'START_GAME' }
  | { type: 'REMATCH' }
  | { type: 'RESET_LOBBY' }
  | { type: 'TIMER_EXPIRED'; timerId: number }
  | { type: 'SKIP_TIMER' }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'UNDO' }
  | { type: 'GAME_ACTION'; action: GameAction }
  | { type: 'CLEAR_NOTICE' };

function createInitialOfflineState(): OfflineState {
  return {
    game: createLobbyState(),
    lobbyPlayers: [
      { id: 'local_p1', name: 'Host', joinOrder: 1, isTestPlayer: false },
      { id: 'local_p2', name: 'Bot 1', joinOrder: 2, isTestPlayer: true },
      { id: 'local_p3', name: 'Bot 2', joinOrder: 3, isTestPlayer: true },
    ],
    customArt: [],
    hotSeatEnabled: true,
    isHost: true,
    myPlayerId: 'local_p1',
    testSeq: 3,
    nextJoinOrder: 4,
    undoStack: [],
    error: null,
    info: 'Offline sandbox ready (3-seat hot-seat).',
  };
}

function offlineReducer(state: OfflineState, action: OfflineAction): OfflineState {
  switch (action.type) {
    case 'CLEAR_NOTICE':
      return { ...state, error: null, info: null };
    case 'JOIN': {
      const clean = action.name.trim().slice(0, 20);
      if (!clean) return { ...state, error: 'Enter a name.' };
      const existing = state.lobbyPlayers.find((p) => p.id === state.myPlayerId);
      if (existing) {
        return {
          ...state,
          lobbyPlayers: state.lobbyPlayers.map((p) => (p.id === existing.id ? { ...p, name: clean } : p)),
          error: null,
        };
      }
      return state;
    }
    case 'CLAIM_HOST':
      return { ...state, isHost: true, info: 'Offline host unlocked.', error: null };
    case 'UPDATE_CONFIG': {
      const nextConfig: GameConfig = action.patch
        ? action.patch.mode && action.patch.mode !== state.game.config.mode
          ? { ...DEFAULT_CONFIG_FOR_MODE[action.patch.mode], publicCash: state.game.config.publicCash, ...action.patch }
          : { ...state.game.config, ...action.patch }
        : { ...state.game.config };
      nextConfig.startingCash = Math.max(0, Math.min(10000, Math.floor(Number.isFinite(nextConfig.startingCash) ? nextConfig.startingCash : 100)));
      nextConfig.fifthCardLimit = Math.max(3, Math.min(12, Math.floor(Number.isFinite(nextConfig.fifthCardLimit) ? nextConfig.fifthCardLimit : 5)));
      nextConfig.deckMultiplier = Math.max(1, Math.min(3, Math.floor(Number.isFinite(nextConfig.deckMultiplier) ? nextConfig.deckMultiplier : 1)));

      let nextGame: GameState = { ...state.game, config: nextConfig };
      if (nextGame.phase !== 'LOBBY' && !nextConfig.timersEnabled) {
        let guard = 0;
        while (
          nextGame.activeTimer?.kind === 'BEAT' &&
          !nextGame.activeTimer.manualOnly &&
          guard++ < 20
        ) {
          const res = advanceTimer(nextGame, Date.now());
          if (!res.ok) break;
          nextGame = res.state;
        }
        if (nextGame.activeTimer && !nextGame.activeTimer.manualOnly) {
          nextGame = { ...nextGame, activeTimer: null };
        }
      }
      return {
        ...state,
        hotSeatEnabled: action.hotSeatEnabled ?? state.hotSeatEnabled,
        game: nextGame,
        error: null,
      };
    }
    case 'ADD_TEST_PLAYER': {
      const { maxPlayers } = getPlayerBounds(state.game.config.mode);
      if (state.lobbyPlayers.length >= maxPlayers) {
        return { ...state, error: `Max ${maxPlayers} players in ${state.game.config.mode} mode.` };
      }
      const name = action.name?.trim() || `Bot ${state.testSeq}`;
      return {
        ...state,
        testSeq: state.testSeq + 1,
        nextJoinOrder: state.nextJoinOrder + 1,
        lobbyPlayers: [
          ...state.lobbyPlayers,
          { id: `local_bot_${state.testSeq}`, name, joinOrder: state.nextJoinOrder, isTestPlayer: true },
        ],
        error: null,
      };
    }
    case 'REMOVE_PLAYER': {
      if (action.playerId === state.myPlayerId) return state;
      const remaining = state.lobbyPlayers.filter((p) => p.id !== action.playerId);
      return {
        ...state,
        lobbyPlayers: remaining,
        ...(remaining.length === 0 ? { nextJoinOrder: 1, testSeq: 1 } : {}),
      };
    }
    case 'REORDER_PLAYERS': {
      if (state.game.phase !== 'LOBBY') {
        return { ...state, error: 'Can only reorder seats in the lobby.' };
      }
      if (
        action.playerIds.length !== state.lobbyPlayers.length ||
        new Set(action.playerIds).size !== state.lobbyPlayers.length
      ) {
        return { ...state, error: 'Invalid player order.' };
      }
      const byId = new Map(state.lobbyPlayers.map((p) => [p.id, p]));
      const reordered = action.playerIds.map((id) => byId.get(id));
      if (reordered.some((p) => p === undefined)) {
        return { ...state, error: 'Invalid player order.' };
      }
      return {
        ...state,
        lobbyPlayers: reordered as OfflineState['lobbyPlayers'],
        error: null,
      };
    }
    case 'REINDEX_PLAYERS': {
      if (state.game.phase !== 'LOBBY') {
        return { ...state, error: 'Can only reindex player tags in the lobby.' };
      }
      const reindexed = state.lobbyPlayers.map((p, idx) => ({
        ...p,
        joinOrder: idx + 1,
      }));
      const maxBotNum = reindexed.reduce((max, p) => {
        if (!p.isTestPlayer) return max;
        const m = p.name.match(/^Bot (\d+)$/i);
        return m ? Math.max(max, Number(m[1])) : max;
      }, 0);
      return {
        ...state,
        lobbyPlayers: reindexed,
        nextJoinOrder: reindexed.length + 1,
        testSeq: maxBotNum + 1,
        info: reindexed.length > 0 ? `Reindexed seats to P1..P${reindexed.length}.` : null,
        error: null,
      };
    }
    case 'UPLOAD_ART': {
      const additions: CustomArtItem[] = action.images.map((img) => ({
        ...img,
        artistId: action.artistId,
      }));
      return {
        ...state,
        customArt: [...state.customArt, ...additions].slice(0, 70),
        info: `Added ${additions.length} artwork${additions.length === 1 ? '' : 's'}.`,
        error: null,
      };
    }
    case 'CLEAR_ART': {
      if (action.artId) {
        const next = state.customArt.filter((a) => a.id !== action.artId);
        return { ...state, customArt: next, info: 'Removed 1 artwork.', error: null };
      }
      if (action.artistId) {
        const next = state.customArt.filter((a) => a.artistId !== action.artistId);
        const removed = state.customArt.length - next.length;
        return {
          ...state,
          customArt: next,
          info: `Cleared ${removed} artwork${removed === 1 ? '' : 's'} for selected artist.`,
          error: null,
        };
      }
      return { ...state, customArt: [], info: 'Cleared custom artwork.', error: null };
    }
    case 'ASSIGN_ART': {
      const next = state.customArt.map((a) => {
        if (a.id !== action.artId) return a;
        if (action.artistId === undefined) {
          const { artistId: _removed, ...rest } = a;
          return rest;
        }
        return { ...a, artistId: action.artistId };
      });
      return { ...state, customArt: next, error: null };
    }
    case 'START_GAME': {
      const res = startNewGame({
        players: state.lobbyPlayers.map((p) => ({ ...p, connected: true })),
        config: state.game.config,
        customArt: state.customArt,
      });
      if (!res.ok) return { ...state, error: res.error };
      return { ...state, game: res.state, undoStack: [], error: null, info: null };
    }
    case 'REMATCH': {
      const rotated =
        state.lobbyPlayers.length > 1
          ? [...state.lobbyPlayers.slice(1), state.lobbyPlayers[0]]
          : state.lobbyPlayers;
      const res = startNewGame({
        players: rotated.map((p) => ({ ...p, connected: true })),
        config: state.game.config,
        customArt: state.customArt,
      });
      if (!res.ok) return { ...state, error: res.error };
      return {
        ...state,
        lobbyPlayers: rotated,
        game: res.state,
        undoStack: [],
        error: null,
        info: 'Rematch started — rotated 1st seat!',
      };
    }
    case 'RESET_LOBBY':
      return { ...state, game: createLobbyState(state.game.config), undoStack: [], error: null };
    case 'TIMER_EXPIRED': {
      if (state.game.activeTimer?.id !== action.timerId) return state;
      const res = advanceTimer(state.game, Date.now());
      if (!res.ok) return { ...state, error: res.error };
      return { ...state, game: res.state, error: null };
    }
    case 'SKIP_TIMER': {
      if (!state.game.activeTimer) return state;
      const res = advanceTimer(state.game, Date.now());
      if (!res.ok) return { ...state, error: res.error };
      return { ...state, game: res.state, error: null };
    }
    case 'TOGGLE_PAUSE': {
      if (!state.game.activeTimer) return state;
      const res = togglePauseTimer(state.game, Date.now());
      if (!res.ok) return { ...state, error: res.error };
      return { ...state, game: res.state, error: null };
    }
    case 'UNDO': {
      if (state.game.phase === 'LOBBY' || state.undoStack.length === 0) {
        return { ...state, error: 'Nothing to undo.' };
      }
      const nextStack = state.undoStack.slice(0, -1);
      const prev = structuredClone(state.undoStack[state.undoStack.length - 1]);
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
      return { ...state, game: prev, undoStack: nextStack, info: 'Undid last action.', error: null };
    }
    case 'GAME_ACTION': {
      const res = applyGameAction(state.game, action.action, { isHost: true });
      if (!res.ok) return { ...state, error: res.error };
      const nextStack =
        action.action.type === 'CONTINUE_AFTER_AUCTION'
          ? state.undoStack
          : [...state.undoStack, structuredClone(state.game)].slice(-MAX_UNDO_STEPS);
      return { ...state, game: res.state, undoStack: nextStack, error: null };
    }
  }
}

export interface UseGameRoomResult {
  transport: TransportMode;
  setTransport: (mode: TransportMode) => void;
  roomCode: string | null;
  recentRoomCode: string | null;
  createRoom: (options?: { customPin?: string; code?: string }) => string;
  enterRoom: (rawCode: string) => boolean;
  leaveRoom: () => void;
  connected: boolean;
  playerId: string | null;
  activeSeatId: string | null;
  setActiveSeatId: (id: string | null) => void;
  isHost: boolean;
  room: RoomMeta;
  state: SanitizedGameState;
  error: string | null;
  info: string | null;
  clearNotice: () => void;
  joinRoom: (name: string) => void;
  claimHost: (pin: string) => void;
  transferHost: (targetPlayerId: string) => void;
  setRoomPin: (pin: string) => void;
  updateConfig: (patch?: Partial<GameConfig>, hotSeatEnabled?: boolean) => void;
  addTestPlayer: (name?: string) => void;
  removePlayer: (playerId: string) => void;
  reorderPlayers: (playerIds: string[]) => void;
  reindexPlayers: () => void;
  uploadArt: (artistId: ArtistId | undefined, images: Array<{ id: string; title: string; dataUrl: string }>) => void;
  clearArt: (options?: { artistId?: ArtistId; artId?: string }) => void;
  assignArt: (artId: string, artistId: ArtistId | undefined) => void;
  reloadEasterEggArt: () => void;
  startGame: () => void;
  rematchGame: () => void;
  resetToLobby: () => void;
  skipTimer: () => void;
  togglePauseTimer: () => void;
  undoLastAction: () => void;
  setPlayerAutoPilot: (playerId: string, enabled: boolean) => void;
  sendGameAction: (action: GameAction, actAsPlayerId?: string) => void;
}

const EMPTY_ROOM: RoomMeta = {
  roomName: 'PRIVATE GALLERY',
  hostClaimed: false,
  hostPlayerId: null,
  hotSeatEnabled: false,
  config: DEFAULT_CONFIG_FOR_MODE.STANDARD,
  players: [],
  customArt: [],
  customArtCount: 0,
  minPlayers: 3,
  maxPlayers: 5,
};

const EMPTY_GAME_STATE: SanitizedGameState = sanitizeStateForViewer(createLobbyState(), null);

export function useGameRoom(): UseGameRoomResult {
  const [transport, setTransport] = useState<TransportMode>('ONLINE');
  const [roomCode, setRoomCode] = useState<string | null>(() => readInitialRoomCode());
  const [recentRoomCode, setRecentRoomCode] = useState<string | null>(() => readRecentRoomCode());
  const [connected, setConnected] = useState(false);
  const [wsPlayerId, setWsPlayerId] = useState<string | null>(null);
  const [wsIsHost, setWsIsHost] = useState(false);
  const [wsRoom, setWsRoom] = useState<RoomMeta>(EMPTY_ROOM);
  const [wsState, setWsState] = useState<SanitizedGameState>(EMPTY_GAME_STATE);
  const [wsError, setWsError] = useState<string | null>(null);
  const [wsInfo, setWsInfo] = useState<string | null>(null);
  const [activeSeatId, setActiveSeatId] = useState<string | null>(null);

  const [offline, dispatchOffline] = useReducer(offlineReducer, undefined, createInitialOfflineState);
  const wsRef = useRef<WebSocket | null>(null);
  const pendingCreatorRef = useRef<{ roomCode: string; customPin?: string } | null>(null);

  // Sync roomCode with browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setRoomCode(parseRoomCodeFromSearch(window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Connect WebSocket when in ONLINE mode with an active roomCode
  useEffect(() => {
    if (transport !== 'ONLINE' || !roomCode) {
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      return;
    }

    const sessionStorageKey = getSessionStorageKey(roomCode);
    let cancelled = false;
    let reconnectTimer: number | null = null;
    let pingInterval: number | null = null;
    let watchdogTimer: number | null = null;
    let backoffMs = 500;
    let hiddenAt: number | null = null;

    const clearWatchdog = () => {
      if (watchdogTimer !== null) {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const sendHeartbeat = (timeoutMs: number) => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      try {
        socket.send(JSON.stringify({ type: 'PING' } satisfies ClientMessage));
      } catch {
        socket.close();
        return;
      }
      clearWatchdog();
      watchdogTimer = window.setTimeout(() => {
        watchdogTimer = null;
        const curr = wsRef.current;
        if (curr === socket && curr.readyState === WebSocket.OPEN) {
          curr.close();
        }
      }, timeoutMs);
    };

    const connect = () => {
      if (cancelled) return;
      clearReconnectTimer();
      clearWatchdog();

      const existing = wsRef.current;
      if (
        existing &&
        (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(roomCode)}`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (cancelled || wsRef.current !== socket) return;
        backoffMs = 500;
        setConnected(true);
        setWsError(null);
        let savedToken: string | undefined;
        try {
          savedToken = localStorage.getItem(sessionStorageKey) || undefined;
        } catch {
          savedToken = undefined;
        }
        const pendingCreator = pendingCreatorRef.current;
        const hello: ClientMessage = {
          type: 'HELLO',
          sessionToken: savedToken,
          ...(pendingCreator && pendingCreator.roomCode === roomCode
            ? {
                claimCreatorHost: true,
                customHostPin: pendingCreator.customPin,
              }
            : {}),
        };
        socket.send(JSON.stringify(hello));
      };

      socket.onmessage = (event) => {
        if (cancelled || wsRef.current !== socket) return;
        clearWatchdog();
        try {
          const msg = JSON.parse(String(event.data)) as ServerMessage;
          if (msg.type === 'PONG') {
            return;
          }
          if (msg.type === 'WELCOME') {
            if (pendingCreatorRef.current?.roomCode === roomCode) {
              pendingCreatorRef.current = null;
            }
            try {
              localStorage.setItem(sessionStorageKey, msg.sessionToken);
            } catch {
              // ignore storage errors
            }
            setWsPlayerId(msg.playerId);
            setWsIsHost(msg.isHost);
            setWsRoom(msg.room);
            setWsState(msg.state);
          } else if (msg.type === 'ROOM_UPDATE') {
            setWsPlayerId(msg.playerId);
            setWsIsHost(msg.isHost);
            setWsRoom((prev) =>
              msg.room.customArtUnchanged
                ? { ...msg.room, customArt: prev.customArt }
                : msg.room
            );
            setWsState(msg.state);
          } else if (msg.type === 'ERROR') {
            setWsError(msg.message);
          } else if (msg.type === 'INFO') {
            setWsInfo(msg.message);
          }
        } catch {
          // ignore malformed payload
        }
      };

      socket.onclose = () => {
        if (cancelled || wsRef.current !== socket) return;
        wsRef.current = null;
        clearWatchdog();
        setConnected(false);
        const delay = backoffMs;
        backoffMs = Math.min(5000, backoffMs * 2);
        clearReconnectTimer();
        reconnectTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    const handleWake = (forceResync: boolean) => {
      if (cancelled) return;
      const socket = wsRef.current;
      if (
        !socket ||
        socket.readyState === WebSocket.CLOSED ||
        socket.readyState === WebSocket.CLOSING
      ) {
        backoffMs = 500;
        clearReconnectTimer();
        connect();
        return;
      }
      if (socket.readyState === WebSocket.OPEN) {
        sendHeartbeat(2500);
        if (forceResync) {
          let savedToken: string | undefined;
          try {
            savedToken = localStorage.getItem(sessionStorageKey) || undefined;
          } catch {
            savedToken = undefined;
          }
          const hello: ClientMessage = { type: 'HELLO', sessionToken: savedToken };
          try {
            socket.send(JSON.stringify(hello));
          } catch {
            socket.close();
          }
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        clearWatchdog();
        return;
      }
      const sleptMs = hiddenAt !== null ? Date.now() - hiddenAt : 0;
      hiddenAt = null;
      handleWake(sleptMs >= 4000);
    };

    const onOnline = () => handleWake(true);
    const onPageShow = () => handleWake(true);

    pingInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat(6000);
      }
    }, 25_000);

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onPageShow);

    connect();

    return () => {
      cancelled = true;
      clearReconnectTimer();
      clearWatchdog();
      if (pingInterval !== null) window.clearInterval(pingInterval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onPageShow);
      const socket = wsRef.current;
      wsRef.current = null;
      socket?.close();
    };
  }, [transport, roomCode]);

  const sendWs = useCallback((msg: ClientMessage) => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setWsError('Not connected to room server.');
      return;
    }
    socket.send(JSON.stringify(msg));
  }, []);

  // Build effective room/state depending on transport mode
  const isOffline = transport === 'OFFLINE';
  const effectivePlayerId = isOffline ? offline.myPlayerId : wsPlayerId;
  const effectiveIsHost = isOffline ? offline.isHost : wsIsHost;
  const effectiveRoom: RoomMeta = isOffline
    ? {
        roomName: 'OFFLINE SANDBOX',
        hostClaimed: true,
        hostPlayerId: offline.myPlayerId,
        hotSeatEnabled: offline.hotSeatEnabled,
        config: offline.game.config,
        players: offline.lobbyPlayers.map((p, idx) => ({
          id: p.id,
          name: p.name,
          joinOrder: p.joinOrder,
          seatIndex: idx,
          connected: true,
          isHost: p.id === offline.myPlayerId,
          isTestPlayer: p.isTestPlayer,
        })),
        customArt: offline.customArt,
        customArtCount: offline.customArt.length,
        minPlayers: getPlayerBounds(offline.game.config.mode).minPlayers,
        maxPlayers: getPlayerBounds(offline.game.config.mode).maxPlayers,
        canUndo: offline.game.phase !== 'LOBBY' && offline.undoStack.length > 0,
      }
    : wsRoom;

  const effectiveState: SanitizedGameState = isOffline
    ? sanitizeStateForViewer(offline.game, activeSeatId ?? offline.myPlayerId, {
        revealAllForHotSeat: offline.hotSeatEnabled,
      })
    : wsState;

  // Drive local authoritative timer in OFFLINE sandbox mode
  useEffect(() => {
    if (!isOffline) return;
    const timer = offline.game.activeTimer;
    if (!timer || timer.manualOnly || !offline.game.config.timersEnabled || timer.paused) return;
    const delay = Math.max(20, timer.endsAt - Date.now());
    const id = window.setTimeout(() => {
      dispatchOffline({ type: 'TIMER_EXPIRED', timerId: timer.id });
    }, delay);
    return () => window.clearTimeout(id);
  }, [
    isOffline,
    offline.game.activeTimer?.id,
    offline.game.activeTimer?.manualOnly,
    offline.game.activeTimer?.paused,
    offline.game.config.timersEnabled,
  ]);

  // Drive optional Bot Auto-Play in OFFLINE sandbox mode
  useEffect(() => {
    if (!isOffline) return;
    if (!offline.game.config.botAutoPlay) return;
    if (offline.game.activeTimer?.paused || offline.game.activeTimer?.kind === 'BEAT') return;
    const botIds = new Set(offline.game.players.filter((p) => p.isTestPlayer).map((p) => p.id));
    if (botIds.size === 0) return;
    const pendingBotId = getPendingBotPlayerId(offline.game, botIds);
    if (!pendingBotId) return;
    const action = chooseBotAction(offline.game, pendingBotId);
    if (!action) return;
    const id = window.setTimeout(() => {
      dispatchOffline({ type: 'GAME_ACTION', action });
    }, 950);
    return () => window.clearTimeout(id);
  }, [isOffline, offline.game]);

  const canSwitchSeats =
    effectiveIsHost &&
    (isOffline ||
      effectiveRoom.hotSeatEnabled ||
      (effectiveState.players.some((p) => p.isTestPlayer) && !effectiveState.config.botAutoPlay));

  // Keep activeSeatId valid (do not auto-attach unseated Host to a human Seat 1)
  useEffect(() => {
    if (!canSwitchSeats) {
      setActiveSeatId(effectivePlayerId);
      return;
    }
    if (effectiveState.players.length === 0) {
      setActiveSeatId(null);
      return;
    }
    const isUnseatedHost = effectivePlayerId === null;
    const canActAs = (pid: string): boolean => {
      const target = effectiveState.players.find((p) => p.id === pid);
      if (!target) return false;
      if (!isUnseatedHost) return true;
      const hasOtherHumans = effectiveState.players.some((p) => !p.isTestPlayer && p.connected);
      return (
        target.isTestPlayer ||
        Boolean(target.autoPilot) ||
        (effectiveRoom.hotSeatEnabled && !hasOtherHumans)
      );
    };
    if (activeSeatId && canActAs(activeSeatId)) {
      return;
    }
    if (isUnseatedHost) {
      const firstBot = effectiveState.players.find((p) => p.isTestPlayer);
      if (firstBot && !effectiveState.config.botAutoPlay) {
        setActiveSeatId(firstBot.id);
        return;
      }
      const hasOtherHumans = effectiveState.players.some((p) => !p.isTestPlayer && p.connected);
      if (effectiveRoom.hotSeatEnabled && !hasOtherHumans) {
        setActiveSeatId(effectiveState.players[0].id);
        return;
      }
      setActiveSeatId(null);
      return;
    }
    setActiveSeatId(effectivePlayerId);
  }, [
    canSwitchSeats,
    effectiveState.players,
    effectivePlayerId,
    activeSeatId,
    effectiveRoom.hotSeatEnabled,
    effectiveState.config.botAutoPlay,
  ]);

  const resetTransientWsState = useCallback(() => {
    setWsPlayerId(null);
    setWsIsHost(false);
    setWsRoom(EMPTY_ROOM);
    setWsState(EMPTY_GAME_STATE);
    setWsError(null);
    setWsInfo(null);
  }, []);

  const persistRecentRoom = useCallback((code: string) => {
    setRecentRoomCode(code);
    try {
      window.localStorage.setItem(RECENT_ROOM_STORAGE_KEY, code);
    } catch {
      // ignore storage errors
    }
  }, []);

  const createRoom = useCallback(
    (options?: { customPin?: string; code?: string }): string => {
      const code = normalizeRoomCode(options?.code) ?? generateRoomCode();
      pendingCreatorRef.current = {
        roomCode: code,
        customPin: options?.customPin?.trim() || undefined,
      };
      persistRecentRoom(code);
      syncRoomUrl(code);
      resetTransientWsState();
      setTransport('ONLINE');
      setRoomCode(code);
      return code;
    },
    [persistRecentRoom, resetTransientWsState]
  );

  const enterRoom = useCallback(
    (rawCode: string): boolean => {
      const code = normalizeRoomCode(rawCode);
      if (!code) {
        setWsError('Invalid room code.');
        return false;
      }
      pendingCreatorRef.current = null;
      persistRecentRoom(code);
      syncRoomUrl(code);
      resetTransientWsState();
      setTransport('ONLINE');
      setRoomCode(code);
      return true;
    },
    [persistRecentRoom, resetTransientWsState]
  );

  const leaveRoom = useCallback(() => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ type: 'LEAVE_ROOM' } satisfies ClientMessage));
      } catch {
        // ignore close send failure
      }
    }
    pendingCreatorRef.current = null;
    syncRoomUrl(null);
    resetTransientWsState();
    setRoomCode(null);
  }, [resetTransientWsState]);

  return {
    transport,
    setTransport,
    roomCode,
    recentRoomCode,
    createRoom,
    enterRoom,
    leaveRoom,
    connected: isOffline ? true : connected,
    playerId: effectivePlayerId,
    activeSeatId: canSwitchSeats ? activeSeatId ?? effectivePlayerId : effectivePlayerId,
    setActiveSeatId,
    isHost: effectiveIsHost,
    room: effectiveRoom,
    state: effectiveState,
    error: isOffline ? offline.error : wsError,
    info: isOffline ? offline.info : wsInfo,
    clearNotice: () => {
      if (isOffline) dispatchOffline({ type: 'CLEAR_NOTICE' });
      else {
        setWsError(null);
        setWsInfo(null);
      }
    },
    joinRoom: (name: string) => {
      if (isOffline) dispatchOffline({ type: 'JOIN', name });
      else sendWs({ type: 'JOIN_ROOM', name });
    },
    claimHost: (pin: string) => {
      if (isOffline) dispatchOffline({ type: 'CLAIM_HOST' });
      else sendWs({ type: 'CLAIM_HOST', pin });
    },
    transferHost: (targetPlayerId: string) => {
      if (!isOffline) sendWs({ type: 'HOST_TRANSFER_HOST', targetPlayerId });
    },
    setRoomPin: (pin: string) => {
      if (!isOffline) sendWs({ type: 'HOST_SET_ROOM_PIN', pin });
    },
    updateConfig: (patch?: Partial<GameConfig>, hotSeatEnabled?: boolean) => {
      if (isOffline) dispatchOffline({ type: 'UPDATE_CONFIG', patch, hotSeatEnabled });
      else sendWs({ type: 'HOST_UPDATE_CONFIG', configPatch: patch, hotSeatEnabled });
    },
    addTestPlayer: (name?: string) => {
      if (isOffline) dispatchOffline({ type: 'ADD_TEST_PLAYER', name });
      else sendWs({ type: 'HOST_ADD_TEST_PLAYER', name });
    },
    removePlayer: (pid: string) => {
      if (isOffline) dispatchOffline({ type: 'REMOVE_PLAYER', playerId: pid });
      else sendWs({ type: 'HOST_REMOVE_PLAYER', playerId: pid });
    },
    reorderPlayers: (playerIds: string[]) => {
      if (isOffline) dispatchOffline({ type: 'REORDER_PLAYERS', playerIds });
      else sendWs({ type: 'HOST_REORDER_PLAYERS', playerIds });
    },
    reindexPlayers: () => {
      if (isOffline) dispatchOffline({ type: 'REINDEX_PLAYERS' });
      else sendWs({ type: 'HOST_REINDEX_PLAYERS' });
    },
    uploadArt: (artistId, images) => {
      if (isOffline) dispatchOffline({ type: 'UPLOAD_ART', artistId, images });
      else sendWs({ type: 'HOST_UPLOAD_ART', artistId, images });
    },
    clearArt: (options?: { artistId?: ArtistId; artId?: string }) => {
      if (isOffline) {
        dispatchOffline({ type: 'CLEAR_ART', artistId: options?.artistId, artId: options?.artId });
      } else {
        sendWs({
          type: 'HOST_CLEAR_ART',
          ...(options?.artistId ? { artistId: options.artistId } : {}),
          ...(options?.artId ? { artId: options.artId } : {}),
        });
      }
    },
    assignArt: (artId: string, artistId: ArtistId | undefined) => {
      if (isOffline) {
        dispatchOffline({ type: 'ASSIGN_ART', artId, artistId });
      } else {
        sendWs({
          type: 'HOST_ASSIGN_ART',
          artId,
          ...(artistId !== undefined ? { artistId } : {}),
        });
      }
    },
    reloadEasterEggArt: () => {
      if (!isOffline) sendWs({ type: 'HOST_RELOAD_EASTER_EGG_ART' });
    },
    startGame: () => {
      if (isOffline) dispatchOffline({ type: 'START_GAME' });
      else sendWs({ type: 'HOST_START_GAME' });
    },
    rematchGame: () => {
      if (isOffline) dispatchOffline({ type: 'REMATCH' });
      else sendWs({ type: 'HOST_REMATCH' });
    },
    resetToLobby: () => {
      if (isOffline) dispatchOffline({ type: 'RESET_LOBBY' });
      else sendWs({ type: 'HOST_RESET_TO_LOBBY' });
    },
    skipTimer: () => {
      if (isOffline) dispatchOffline({ type: 'SKIP_TIMER' });
      else sendWs({ type: 'HOST_SKIP_TIMER' });
    },
    togglePauseTimer: () => {
      if (isOffline) dispatchOffline({ type: 'TOGGLE_PAUSE' });
      else sendWs({ type: 'HOST_TOGGLE_PAUSE' });
    },
    undoLastAction: () => {
      if (isOffline) dispatchOffline({ type: 'UNDO' });
      else sendWs({ type: 'HOST_UNDO' });
    },
    setPlayerAutoPilot: (pid: string, enabled: boolean) => {
      if (!isOffline) sendWs({ type: 'HOST_SET_AUTOPILOT', playerId: pid, enabled });
    },
    sendGameAction: (action: GameAction, actAsPlayerId?: string) => {
      const fallbackAdvanceId = effectivePlayerId ?? effectiveState.players[0]?.id ?? '';
      const rawTargetId =
        action.type === 'ADVANCE_ROUND'
          ? (actAsPlayerId || action.playerId || fallbackAdvanceId)
          : action.type === 'CONTINUE_AFTER_AUCTION'
            ? (actAsPlayerId || action.playerId || effectivePlayerId || '')
            : (actAsPlayerId ?? action.playerId);
      if (isOffline) {
        dispatchOffline({ type: 'GAME_ACTION', action: { ...action, playerId: rawTargetId } });
      } else {
        sendWs({
          type: 'GAME_ACTION',
          action: { ...action, playerId: rawTargetId },
          actAsPlayerId: rawTargetId || undefined,
        });
      }
    },
  };
}
