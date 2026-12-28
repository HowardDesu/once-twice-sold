import { normalizeRoomCode } from '../src/shared/roomCode';
import { EasterEggServerConfig } from './easterEgg';
import { RoomManager } from './roomManager';

export interface RoomRegistryOptions {
  hostPin?: string;
  easterEggConfig?: EasterEggServerConfig | null;
  idleTimeoutMs?: number;
  hardIdleTimeoutMs?: number;
  cleanupIntervalMs?: number;
}

const DEFAULT_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

export class RoomRegistry {
  private readonly hostPin?: string;
  private readonly easterEggConfig?: EasterEggServerConfig | null;
  private readonly idleTimeoutMs?: number;
  private readonly hardIdleTimeoutMs?: number;
  private readonly rooms = new Map<string, RoomManager>();
  private readonly cleanupHandle: ReturnType<typeof setInterval> | null = null;

  constructor(options: RoomRegistryOptions = {}) {
    this.hostPin = options.hostPin;
    this.easterEggConfig = options.easterEggConfig;
    this.idleTimeoutMs = options.idleTimeoutMs;
    this.hardIdleTimeoutMs = options.hardIdleTimeoutMs;

    const intervalMs = options.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS;
    if (intervalMs > 0) {
      this.cleanupHandle = setInterval(() => {
        this.cleanupIdleRooms(Date.now());
      }, intervalMs);
      if (typeof (this.cleanupHandle as { unref?: () => void }).unref === 'function') {
        (this.cleanupHandle as { unref: () => void }).unref();
      }
    }
  }

  public getOrCreateRoom(rawCode?: string | null): { roomCode: string; room: RoomManager } {
    const roomCode = normalizeRoomCode(rawCode) ?? 'MAIN';
    let room = this.rooms.get(roomCode);
    if (!room) {
      room = new RoomManager({
        hostPin: this.hostPin,
        easterEggConfig: this.easterEggConfig,
        roomCode,
        roomName: `ROOM ${roomCode}`,
        autoClaimFirstHost: true,
        idleTimeoutMs: this.idleTimeoutMs,
        hardIdleTimeoutMs: this.hardIdleTimeoutMs,
      });
      this.rooms.set(roomCode, room);
    }
    return { roomCode, room };
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public listActiveRoomCodes(): string[] {
    return Array.from(this.rooms.keys());
  }

  public cleanupIdleRooms(now = Date.now()): number {
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      room.resetIfIdle(now);
      if (room.isEmptyRoom() && room.getActiveConnectionCount() === 0) {
        room.dispose();
        this.rooms.delete(code);
        removed += 1;
      }
    }
    return removed;
  }

  public dispose(): void {
    if (this.cleanupHandle !== null) {
      clearInterval(this.cleanupHandle);
    }
    for (const room of this.rooms.values()) {
      room.dispose();
    }
    this.rooms.clear();
  }
}
