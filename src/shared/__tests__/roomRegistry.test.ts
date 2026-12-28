import { describe, expect, it } from 'vitest';
import { RoomRegistry } from '../../../server/roomRegistry';
import { SocketLike } from '../../../server/roomManager';
import { ClientMessage, ServerMessage } from '../types';

function createMockSocket() {
  const messages: ServerMessage[] = [];
  const socket: SocketLike = {
    send(data: string) {
      messages.push(JSON.parse(data) as ServerMessage);
    },
  };
  return {
    socket,
    lastOf<T extends ServerMessage['type']>(type: T) {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].type === type) {
          return messages[i] as Extract<ServerMessage, { type: T }>;
        }
      }
      return undefined;
    },
  };
}

function send(
  room: ReturnType<RoomRegistry['getOrCreateRoom']>['room'],
  socket: SocketLike,
  msg: ClientMessage
) {
  room.handleMessage(socket, JSON.stringify(msg));
}

describe('RoomRegistry multi-room isolation', () => {
  it('isolates players, hosts, and state between two rooms', () => {
    const registry = new RoomRegistry({ hostPin: '9999', cleanupIntervalMs: 0 });
    const a = registry.getOrCreateRoom('k7mp');
    const b = registry.getOrCreateRoom('art4');

    expect(a.roomCode).toBe('K7MP');
    expect(b.roomCode).toBe('ART4');
    expect(a.room).not.toBe(b.room);
    expect(registry.getRoomCount()).toBe(2);

    const hostA = createMockSocket();
    const hostB = createMockSocket();
    a.room.handleOpen(hostA.socket);
    b.room.handleOpen(hostB.socket);
    send(a.room, hostA.socket, { type: 'HELLO', claimCreatorHost: true });
    send(b.room, hostB.socket, { type: 'HELLO', claimCreatorHost: true });
    send(a.room, hostA.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(b.room, hostB.socket, { type: 'JOIN_ROOM', name: 'Bob' });

    const welcomeA = hostA.lastOf('ROOM_UPDATE')!;
    const welcomeB = hostB.lastOf('ROOM_UPDATE')!;
    expect(welcomeA.room.roomCode).toBe('K7MP');
    expect(welcomeA.room.players.map((p) => p.name)).toEqual(['Alice']);
    expect(welcomeA.isHost).toBe(true);

    expect(welcomeB.room.roomCode).toBe('ART4');
    expect(welcomeB.room.players.map((p) => p.name)).toEqual(['Bob']);
    expect(welcomeB.isHost).toBe(true);

    registry.dispose();
  });

  it('falls back to MAIN room when code is missing or invalid', () => {
    const registry = new RoomRegistry({ cleanupIntervalMs: 0 });
    const r1 = registry.getOrCreateRoom(null);
    const r2 = registry.getOrCreateRoom('bad');
    expect(r1.roomCode).toBe('MAIN');
    expect(r2.roomCode).toBe('MAIN');
    expect(r1.room).toBe(r2.room);
    registry.dispose();
  });

  it('cleans up idle empty rooms without touching active ones', () => {
    const registry = new RoomRegistry({ cleanupIntervalMs: 0, idleTimeoutMs: 1_000 });
    const empty = registry.getOrCreateRoom('EMP1');
    const active = registry.getOrCreateRoom('ACT1');

    const emptySock = createMockSocket();
    empty.room.handleOpen(emptySock.socket);
    empty.room.handleClose(emptySock.socket);

    const activeSock = createMockSocket();
    active.room.handleOpen(activeSock.socket);
    send(active.room, activeSock.socket, { type: 'HELLO', claimCreatorHost: true });
    send(active.room, activeSock.socket, { type: 'JOIN_ROOM', name: 'Howard' });

    const removed = registry.cleanupIdleRooms(Date.now() + 10_000);
    expect(removed).toBe(1);
    expect(registry.listActiveRoomCodes()).toEqual(['ACT1']);
    registry.dispose();
  });
});
