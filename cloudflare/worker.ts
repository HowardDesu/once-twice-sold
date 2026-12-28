/**
 * Cloudflare Worker + Durable Object entry point for single private room deployment.
 * Uses SQLite storage persistence + WebSocket Hibernation API + DO alarms so active
 * games survive snack breaks, DO eviction, and deploys while staying Free-Tier friendly.
 */
import { parseEasterEggEnv } from '../server/easterEgg';
import { RoomManager, RoomSnapshot, SocketLike } from '../server/roomManager';
import { normalizeRoomCode } from '../src/shared/roomCode';
import { ArtistId, Card, CustomArtItem, GameState } from '../src/shared/types';

const MAX_ROOM_STATE_BYTES = 4_000_000;

function stripCardDataUrls(card: Card | undefined, dataUrlToId: Map<string, string>): boolean {
  if (!card || !card.customImageUrl) return false;
  let changed = false;
  if (!card.customArtId) {
    const mappedId = dataUrlToId.get(card.customImageUrl);
    if (mappedId) {
      card.customArtId = mappedId;
      changed = true;
    }
  }
  if (card.customImageUrl.startsWith('data:image/')) {
    delete card.customImageUrl;
    changed = true;
  } else if (card.customArtId) {
    delete card.customImageUrl;
    changed = true;
  }
  return changed;
}

function stripStateCardDataUrls(state: GameState, dataUrlToId: Map<string, string>): boolean {
  let changed = false;
  for (const c of state.deck ?? []) {
    if (stripCardDataUrls(c, dataUrlToId)) changed = true;
  }
  for (const p of state.players ?? []) {
    for (const c of p.hand ?? []) {
      if (stripCardDataUrls(c, dataUrlToId)) changed = true;
    }
    for (const c of p.roundPaintings ?? []) {
      if (stripCardDataUrls(c, dataUrlToId)) changed = true;
    }
  }
  for (const c of state.unauctionedRoundEndCards ?? []) {
    if (stripCardDataUrls(c, dataUrlToId)) changed = true;
  }
  if (state.auction) {
    if (state.auction.kind === 'DOUBLE_OFFER') {
      if (stripCardDataUrls(state.auction.firstCard, dataUrlToId)) changed = true;
    } else {
      for (const c of state.auction.lotCards ?? []) {
        if (stripCardDataUrls(c, dataUrlToId)) changed = true;
      }
    }
  }
  if (state.lastAuctionResult) {
    for (const c of state.lastAuctionResult.lotCards ?? []) {
      if (stripCardDataUrls(c, dataUrlToId)) changed = true;
    }
  }
  for (const res of state.auctionHistory ?? []) {
    for (const c of res.lotCards ?? []) {
      if (stripCardDataUrls(c, dataUrlToId)) changed = true;
    }
  }
  return changed;
}

function stripCardDataUrlsFromSnapshot(snap: RoomSnapshot, artList: CustomArtItem[]): boolean {
  const dataUrlToId = new Map<string, string>();
  for (const item of artList) {
    if (item.id && item.dataUrl) {
      dataUrlToId.set(item.dataUrl, item.id);
    }
  }
  let changed = stripStateCardDataUrls(snap.state, dataUrlToId);
  for (const prev of snap.undoStack ?? []) {
    if (stripStateCardDataUrls(prev, dataUrlToId)) changed = true;
  }
  return changed;
}

interface SqlCursor<T> {
  toArray(): T[];
}

interface SqlStorageLike {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlCursor<T>;
}

interface DurableObjectStorageLike {
  sql: SqlStorageLike;
  setAlarm(scheduledTime: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface HibernatableWebSocket extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): HibernatableWebSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
}

interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

interface WebSocketPairCtor {
  new (): { 0: WebSocket; 1: HibernatableWebSocket };
}

interface WebSocketRequestResponsePairCtor {
  new (request: string, response: string): unknown;
}

declare const WebSocketPair: WebSocketPairCtor;
declare const WebSocketRequestResponsePair: WebSocketRequestResponsePairCtor | undefined;

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  MODERN_ART_ROOM: DurableObjectNamespaceLike;
  HOST_PIN?: string;
  EASTER_EGG_PIN?: string;
  EASTER_EGG_CONFIG?: string;
  EASTER_EGG_ART_PACK_URL?: string;
  EASTER_EGG_ART_PACK_TOKEN?: string;
}

interface RoomStateRow {
  payload: string;
}

interface CustomArtRow {
  id: string;
  idx: number;
  title: string;
  artist_id: string | null;
  data_url: string;
}

interface SocketAttachment {
  sessionToken: string;
}

export class ModernArtRoom {
  private readonly ctx: DurableObjectStateLike;
  private room!: RoomManager;
  private wsToAdapter = new Map<HibernatableWebSocket, SocketLike>();
  private adapterToWs = new Map<SocketLike, HibernatableWebSocket>();
  private lastSavedArtSignature = '';
  private lastScheduledAlarmMs: number | null = null;
  private persistenceReady = false;

  constructor(state: DurableObjectStateLike, env: Env) {
    this.ctx = state;

    // Reply to {"type":"PING"} right at the edge without waking the hibernated DO
    if (
      typeof this.ctx.setWebSocketAutoResponse === 'function' &&
      typeof WebSocketRequestResponsePair !== 'undefined'
    ) {
      this.ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair('{"type":"PING"}', '{"type":"PONG"}')
      );
    }

    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS custom_art (
          id TEXT PRIMARY KEY,
          idx INTEGER NOT NULL,
          title TEXT NOT NULL,
          artist_id TEXT,
          data_url TEXT NOT NULL
        )
      `);

      this.room = new RoomManager({
        hostPin: env.HOST_PIN || '1234',
        easterEggConfig: parseEasterEggEnv({
          EASTER_EGG_PIN: env.EASTER_EGG_PIN,
          EASTER_EGG_CONFIG: env.EASTER_EGG_CONFIG,
          EASTER_EGG_ART_PACK_URL: env.EASTER_EGG_ART_PACK_URL,
          EASTER_EGG_ART_PACK_TOKEN: env.EASTER_EGG_ART_PACK_TOKEN,
        }),
        roomName: 'PRIVATE GALLERY',
        autoClaimFirstHost: true,
        externalScheduler: true,
        onStateChange: () => this.persistToSql(),
        onScheduleNextWake: (wakeAtMs) => this.scheduleAlarm(wakeAtMs),
        onSessionBound: (socket, sessionToken) => this.bindAttachment(socket, sessionToken),
      });

      this.restoreFromSql();
      this.persistenceReady = true;

      // Reattach all live sockets surviving hibernation
      for (const ws of this.ctx.getWebSockets()) {
        const adapter = this.registerSocket(ws);
        const att = this.readAttachment(ws);
        if (att?.sessionToken) {
          this.room.reattachSocket(adapter, att.sessionToken);
        }
      }

      // Apply any overdue timer or idle reset and schedule next wake alarm
      try {
        const woke = this.room.handleScheduledWake(Date.now());
        if (!woke) {
          this.scheduleAlarm(this.room.getNextWakeTime(Date.now()));
        }
      } catch (err) {
        console.error('[ModernArtRoom] init wake failed:', err);
      }
    });
  }

  private createAdapter(ws: HibernatableWebSocket): SocketLike {
    return {
      send: (data: string) => {
        try {
          ws.send(data);
        } catch {
          // Ignore closed socket send errors during broadcast
        }
      },
    };
  }

  private registerSocket(ws: HibernatableWebSocket): SocketLike {
    const existing = this.wsToAdapter.get(ws);
    if (existing) return existing;
    const adapter = this.createAdapter(ws);
    this.wsToAdapter.set(ws, adapter);
    this.adapterToWs.set(adapter, ws);
    return adapter;
  }

  private unregisterSocket(ws: HibernatableWebSocket): SocketLike | undefined {
    const adapter = this.wsToAdapter.get(ws);
    this.wsToAdapter.delete(ws);
    if (adapter) {
      this.adapterToWs.delete(adapter);
    }
    return adapter;
  }

  private bindAttachment(socket: SocketLike, sessionToken: string): void {
    const ws = this.adapterToWs.get(socket);
    if (!ws) return;
    try {
      ws.serializeAttachment({ sessionToken } satisfies SocketAttachment);
    } catch {
      // Ignore attachment serialization error if socket already closed
    }
  }

  private readAttachment(ws: HibernatableWebSocket): SocketAttachment | null {
    try {
      const raw = ws.deserializeAttachment() as Partial<SocketAttachment> | null;
      if (raw && typeof raw.sessionToken === 'string' && raw.sessionToken.length > 0) {
        return { sessionToken: raw.sessionToken };
      }
    } catch {
      // Ignore malformed attachments
    }
    return null;
  }

  private computeArtSignature(items: CustomArtItem[]): string {
    return items
      .map((i) => `${i.id}:${i.artistId ?? ''}:${i.title}:${i.dataUrl.length}`)
      .join('|');
  }

  private restoreFromSql(): void {
    try {
      const rows = this.ctx.storage.sql
        .exec<RoomStateRow>('SELECT payload FROM room_state WHERE id = 1')
        .toArray();
      if (rows.length === 0) return;

      const parsed = JSON.parse(rows[0].payload) as RoomSnapshot;
      const artRows = this.ctx.storage.sql
        .exec<CustomArtRow>(
          'SELECT id, idx, title, artist_id, data_url FROM custom_art ORDER BY idx ASC'
        )
        .toArray();
      const customArt: CustomArtItem[] = artRows.map((r) => ({
        id: r.id,
        title: r.title,
        artistId: (r.artist_id || undefined) as ArtistId | undefined,
        dataUrl: r.data_url,
      }));
      this.lastSavedArtSignature = this.computeArtSignature(customArt);
      const stripped = stripCardDataUrlsFromSnapshot(parsed, customArt);
      this.room.loadSnapshot({
        ...parsed,
        customArt,
      });
      if (stripped) {
        this.persistenceReady = true;
        this.persistToSql();
      }
    } catch (err) {
      // Corrupted or oversized legacy snapshot falls back cleanly to a fresh lobby
      console.error('[ModernArtRoom] restoreFromSql failed, resetting room:', err);
      try {
        this.ctx.storage.sql.exec('DELETE FROM room_state');
      } catch {
        // Ignore cleanup error
      }
    }
  }

  private persistToSql(): void {
    if (!this.persistenceReady) return;
    try {
      const snap = this.room.exportSnapshot();
      const artList = snap.customArt;
      const coreSnap: RoomSnapshot = { ...snap, customArt: [] };
      stripCardDataUrlsFromSnapshot(coreSnap, artList);

      let payload = JSON.stringify(coreSnap);
      while (payload.length > MAX_ROOM_STATE_BYTES && coreSnap.undoStack.length > 0) {
        coreSnap.undoStack.shift();
        payload = JSON.stringify(coreSnap);
      }
      if (payload.length > MAX_ROOM_STATE_BYTES && coreSnap.state.auctionHistory) {
        coreSnap.state.auctionHistory = coreSnap.state.auctionHistory.slice(-20);
        payload = JSON.stringify(coreSnap);
      }

      this.ctx.storage.sql.exec(
        'INSERT OR REPLACE INTO room_state (id, payload, updated_at) VALUES (1, ?, ?)',
        payload,
        Date.now()
      );

      const artSignature = this.computeArtSignature(artList);
      if (artSignature !== this.lastSavedArtSignature) {
        this.ctx.storage.sql.exec('DELETE FROM custom_art');
        for (let i = 0; i < artList.length; i++) {
          const item = artList[i];
          this.ctx.storage.sql.exec(
            'INSERT OR REPLACE INTO custom_art (id, idx, title, artist_id, data_url) VALUES (?, ?, ?, ?, ?)',
            item.id,
            i,
            item.title,
            item.artistId ?? null,
            item.dataUrl
          );
        }
        this.lastSavedArtSignature = artSignature;
      }
    } catch (err) {
      console.error('[ModernArtRoom] persistToSql failed:', err);
    }
  }

  private scheduleAlarm(wakeAtMs: number | null): void {
    if (wakeAtMs === this.lastScheduledAlarmMs) return;
    this.lastScheduledAlarmMs = wakeAtMs;
    if (wakeAtMs === null) {
      void this.ctx.storage.deleteAlarm().catch(() => {});
    } else {
      void this.ctx.storage.setAlarm(wakeAtMs).catch(() => {});
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const roomCode = normalizeRoomCode(new URL(request.url).searchParams.get('room'));
    if (roomCode && !this.room.getRoomCode()) {
      this.room.setRoomCode(roomCode);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);
    const adapter = this.registerSocket(server);
    this.room.handleOpen(adapter);

    return new Response(null, { status: 101, webSocket: client } as ResponseInit & {
      webSocket: WebSocket;
    });
  }

  async webSocketMessage(ws: HibernatableWebSocket, message: string | ArrayBuffer): Promise<void> {
    const adapter = this.registerSocket(ws);
    const text =
      typeof message === 'string'
        ? message
        : new TextDecoder().decode(new Uint8Array(message));
    this.room.handleMessage(adapter, text);
  }

  async webSocketClose(ws: HibernatableWebSocket): Promise<void> {
    const adapter = this.unregisterSocket(ws);
    if (adapter) {
      this.room.handleClose(adapter);
    }
  }

  async webSocketError(ws: HibernatableWebSocket): Promise<void> {
    const adapter = this.unregisterSocket(ws);
    if (adapter) {
      this.room.handleClose(adapter);
    }
  }

  async alarm(): Promise<void> {
    this.lastScheduledAlarmMs = null;
    this.room.handleScheduledWake(Date.now());
    this.scheduleAlarm(this.room.getNextWakeTime(Date.now()));
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({ ok: true, service: 'once-twice-sold-room' }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.pathname === '/ws') {
      const rawRoom = url.searchParams.get('room');
      let doName = 'PRIVATE_GALLERY';
      if (rawRoom !== null && rawRoom.trim() !== '') {
        const code = normalizeRoomCode(rawRoom);
        if (!code) {
          return new Response('Invalid room code. Use 4 letters/numbers.', { status: 400 });
        }
        doName = `ROOM:${code}`;
      }
      const id = env.MODERN_ART_ROOM.idFromName(doName);
      const stub = env.MODERN_ART_ROOM.get(id);
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
