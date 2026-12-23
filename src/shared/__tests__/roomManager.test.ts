import { describe, expect, it } from 'vitest';
import { RoomManager, SocketLike } from '../../../server/roomManager';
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
    messages,
    last() {
      return messages[messages.length - 1];
    },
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

function send(room: RoomManager, socket: SocketLike, msg: ClientMessage) {
  room.handleMessage(socket, JSON.stringify(msg));
}

describe('RoomManager Batch B (Seat Reorder & Host Undo)', () => {
  it('reorders lobby seats for Host, rejects non-host / invalid permutations, and starts with new 1st seat', () => {
    const room = new RoomManager({ hostPin: '4321' });
    const host = createMockSocket();
    const guest = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);

    send(room, host.socket, { type: 'CLAIM_HOST', pin: '4321' });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, guest.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });

    const welcome = host.lastOf('ROOM_UPDATE')!;
    const [p1, p2, p3] = welcome.room.players.map((p) => p.id);

    // Non-host rejected
    send(room, guest.socket, { type: 'HOST_REORDER_PLAYERS', playerIds: [p3, p2, p1] });
    expect(guest.lastOf('ERROR')?.message).toBe('Host PIN required.');

    // Invalid permutation (duplicate ID) rejected
    send(room, host.socket, { type: 'HOST_REORDER_PLAYERS', playerIds: [p1, p1, p2] });
    expect(host.lastOf('ERROR')?.message).toBe('Invalid player order.');

    // Valid reorder: Bot 1 -> Alex -> Howard
    send(room, host.socket, { type: 'HOST_REORDER_PLAYERS', playerIds: [p3, p2, p1] });
    const afterReorder = host.lastOf('ROOM_UPDATE')!;
    expect(afterReorder.room.players.map((p) => p.name)).toEqual(['Bot 1', 'Alex', 'Howard']);
    expect(afterReorder.room.players.map((p) => p.seatIndex)).toEqual([0, 1, 2]);

    // Start game -> Bot 1 is now 1st seat and opens Season 1
    send(room, host.socket, { type: 'HOST_START_GAME' });
    const started = host.lastOf('ROOM_UPDATE')!;
    expect(started.state.players.map((p) => p.name)).toEqual(['Bot 1', 'Alex', 'Howard']);
    expect(started.state.currentTurnPlayerId).toBe(p3);

    // Reorder mid-game rejected
    send(room, host.socket, { type: 'HOST_REORDER_PLAYERS', playerIds: [p1, p2, p3] });
    expect(host.lastOf('ERROR')?.message).toBe('Can only reorder seats in the lobby.');

    room.dispose();
  });

  it('supports Host Undo of game actions, updates canUndo, logs undo, and rejects non-host or empty stack', () => {
    const room = new RoomManager({ hostPin: '9999' });
    const host = createMockSocket();
    const guest = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);

    send(room, host.socket, { type: 'CLAIM_HOST', pin: '9999' });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, guest.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const initial = host.lastOf('ROOM_UPDATE')!;
    expect(initial.room.canUndo).toBe(false);

    // Undo on empty stack rejected
    send(room, host.socket, { type: 'HOST_UNDO' });
    expect(host.lastOf('ERROR')?.message).toBe('Nothing to undo.');

    // Host plays a card
    const hostPlayer = initial.state.players.find((p) => p.id === initial.playerId)!;
    const initialHandCount = hostPlayer.hand.length;
    const cardToPlay = hostPlayer.hand[0];

    send(room, host.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: hostPlayer.id, cardId: cardToPlay.id },
    });

    const afterPlay = host.lastOf('ROOM_UPDATE')!;
    expect(afterPlay.room.canUndo).toBe(true);
    expect(afterPlay.state.phase).not.toBe('AWAITING_CARD_PLAY');

    // Non-host undo rejected
    send(room, guest.socket, { type: 'HOST_UNDO' });
    expect(guest.lastOf('ERROR')?.message).toBe('Host PIN required.');

    // Host undoes -> reverts back to AWAITING_CARD_PLAY with full hand restored
    send(room, host.socket, { type: 'HOST_UNDO' });
    const afterUndo = host.lastOf('ROOM_UPDATE')!;
    expect(afterUndo.room.canUndo).toBe(false);
    expect(afterUndo.state.phase).toBe('AWAITING_CARD_PLAY');
    const restoredHost = afterUndo.state.players.find((p) => p.id === hostPlayer.id)!;
    expect(restoredHost.hand.length).toBe(initialHandCount);
    expect(afterUndo.state.log.some((e) => e.text === 'Host undid the last action.')).toBe(true);

    room.dispose();
  });

  it('refreshes active timer on HOST_UNDO so restored turns do not instantly expire', () => {
    const room = new RoomManager({ hostPin: '1234' });
    const host = createMockSocket();
    const g1 = createMockSocket();
    const g2 = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(g1.socket);
    room.handleOpen(g2.socket);

    send(room, host.socket, { type: 'CLAIM_HOST', pin: '1234' });
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { timersEnabled: true, timerSpeed: 'NORMAL' },
    });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, g1.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, g2.socket, { type: 'JOIN_ROOM', name: 'James' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    // Skip intro beats until CARD_SELECT
    send(room, host.socket, { type: 'HOST_SKIP_TIMER' });
    send(room, host.socket, { type: 'HOST_SKIP_TIMER' });
    send(room, host.socket, { type: 'HOST_SKIP_TIMER' });

    const ready = host.lastOf('ROOM_UPDATE')!;
    expect(ready.state.activeTimer?.kind).toBe('CARD_SELECT');
    const oldTimerId = ready.state.activeTimer!.id;

    const p1 = ready.state.players[0];
    send(room, host.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: p1.id, cardId: p1.hand[0].id },
    });

    send(room, host.socket, { type: 'HOST_UNDO' });
    const undone = host.lastOf('ROOM_UPDATE')!;
    expect(undone.state.activeTimer?.kind).toBe('CARD_SELECT');
    expect(undone.state.activeTimer!.id).not.toBe(oldTimerId);
    expect(undone.state.activeTimer!.endsAt).toBeGreaterThan(Date.now() + 20_000);

    room.dispose();
  });

  it('handles HOST_REMATCH by rejecting before GAME_OVER and rotating 1st seat after GAME_OVER', () => {
    const room = new RoomManager({ hostPin: '7777' });
    const host = createMockSocket();
    const guest = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);

    send(room, host.socket, { type: 'CLAIM_HOST', pin: '7777' });
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { artPackId: 'museum_motifs', fifthCardLimit: 3 },
    });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, guest.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const started = host.lastOf('ROOM_UPDATE')!;
    const [firstId, secondId, thirdId] = started.room.players.map((p) => p.id);
    expect(started.state.config.artPackId).toBe('museum_motifs');
    expect(started.state.currentTurnPlayerId).toBe(firstId);

    // Reject before GAME_OVER
    send(room, host.socket, { type: 'HOST_REMATCH' });
    expect(host.lastOf('ERROR')?.message).toBe('Rematch is only available after Game Over.');

    // Force GAME_OVER state directly on internal manager instance for fast deterministic test
    const internalState = (room as unknown as { state: { phase: string } }).state;
    internalState.phase = 'GAME_OVER';

    // Non-host rematch rejected
    send(room, guest.socket, { type: 'HOST_REMATCH' });
    expect(guest.lastOf('ERROR')?.message).toBe('Host PIN required.');

    // Host rematch rotates 1st seat left: [firstId, secondId, thirdId] -> [secondId, thirdId, firstId]
    send(room, host.socket, { type: 'HOST_REMATCH' });
    const rematch = host.lastOf('ROOM_UPDATE')!;
    expect(rematch.state.phase).toBe('AWAITING_CARD_PLAY');
    expect(rematch.state.round).toBe(1);
    expect(rematch.room.players.map((p) => p.id)).toEqual([secondId, thirdId, firstId]);
    expect(rematch.state.currentTurnPlayerId).toBe(secondId);
    expect(rematch.state.config.artPackId).toBe('museum_motifs');
    expect(rematch.room.canUndo).toBe(false);

    room.dispose();
  });

  it('allows next player to CONTINUE_AFTER_AUCTION in Relaxed mode without pushing undo snapshot', () => {
    const room = new RoomManager({ hostPin: '4321' });
    const host = createMockSocket();
    const g1 = createMockSocket();
    const g2 = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(g1.socket);
    room.handleOpen(g2.socket);

    send(room, host.socket, { type: 'CLAIM_HOST', pin: '4321' });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, g1.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, g2.socket, { type: 'JOIN_ROOM', name: 'James' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const started = host.lastOf('ROOM_UPDATE')!;
    const p1 = started.state.players[0];
    const p2 = started.state.players[1];
    const p3 = started.state.players[2];

    // Force an OPEN auction card for deterministic pass-out settlement
    const internalState = (room as unknown as {
      state: { players: Array<{ id: string; hand: Array<{ id: string; artist: string; auctionType: string; title: string; artSeed: number }> }> };
    }).state;
    internalState.players[0].hand[0] = {
      id: 'open-1',
      artist: 'lite_metal',
      auctionType: 'OPEN',
      title: 'Test Open',
      artSeed: 1,
    };

    send(room, host.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: p1.id, cardId: 'open-1' },
    });
    send(room, g1.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_BID', playerId: p2.id, amount: 12 } });
    send(room, host.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_PASS', playerId: p1.id } });
    send(room, g2.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_PASS', playerId: p3.id } });

    const held = g1.lastOf('ROOM_UPDATE')!;
    expect(held.state.announcement?.kind).toBe('BID_WINNER');
    expect(held.state.activeTimer?.manualOnly).toBe(true);
    const undoDepthBefore = (room as unknown as { undoStack: unknown[] }).undoStack.length;

    // Non-next guest cannot dismiss
    send(room, g2.socket, {
      type: 'GAME_ACTION',
      action: { type: 'CONTINUE_AFTER_AUCTION', playerId: p3.id },
    });
    expect(g2.lastOf('ERROR')?.message).toBe('Waiting for the next player or Host to continue.');

    // Next player (p2) dismisses SOLD! hold without adding undo snapshot
    send(room, g1.socket, {
      type: 'GAME_ACTION',
      action: { type: 'CONTINUE_AFTER_AUCTION', playerId: p2.id },
    });
    const afterContinue = g1.lastOf('ROOM_UPDATE')!;
    expect(afterContinue.state.activeTimer).toBeNull();
    expect(afterContinue.state.phase).toBe('AWAITING_CARD_PLAY');
    const undoDepthAfter = (room as unknown as { undoStack: unknown[] }).undoStack.length;
    expect(undoDepthAfter).toBe(undoDepthBefore);

    room.dispose();
  });
});
