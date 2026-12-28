import { describe, expect, it, vi } from 'vitest';
import { EasterEggServerConfig } from '../../../server/easterEgg';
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

  it('responds to PING with PONG without broadcasting or triggering onStateChange', () => {
    let stateChanges = 0;
    const room = new RoomManager({
      hostPin: '1234',
      externalScheduler: true,
      onStateChange: () => {
        stateChanges += 1;
      },
    });
    const host = createMockSocket();
    room.handleOpen(host.socket);
    const countBefore = host.messages.length;
    const changesBefore = stateChanges;

    send(room, host.socket, { type: 'PING' });

    expect(host.messages.length).toBe(countBefore + 1);
    expect(host.messages[host.messages.length - 1].type).toBe('PONG');
    expect(stateChanges).toBe(changesBefore);
    room.dispose();
  });

  it('persists and restores snapshots across hibernated RoomManager restarts with socket reattach', () => {
    const bound = new Map<unknown, string>();
    const room1 = new RoomManager({
      hostPin: '9999',
      externalScheduler: true,
      onSessionBound: (socket, token) => bound.set(socket, token),
    });

    const host = createMockSocket();
    const g1 = createMockSocket();
    const g2 = createMockSocket();

    room1.handleOpen(host.socket);
    room1.handleOpen(g1.socket);
    room1.handleOpen(g2.socket);

    send(room1, host.socket, { type: 'CLAIM_HOST', pin: '9999' });
    send(room1, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room1, g1.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room1, g2.socket, { type: 'JOIN_ROOM', name: 'James' });
    send(room1, host.socket, {
      type: 'HOST_UPLOAD_ART',
      images: [{ id: 'art-1', title: 'Sunset', dataUrl: 'data:image/png;base64,AA==' }],
    });
    send(room1, host.socket, { type: 'HOST_START_GAME' });

    const beforeRestart = host.lastOf('ROOM_UPDATE')!;
    const p1 = beforeRestart.state.players[0];
    send(room1, host.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: p1.id, cardId: p1.hand[0].id },
    });

    const afterPlay = host.lastOf('ROOM_UPDATE')!;
    const snap = room1.exportSnapshot();
    const hostToken = bound.get(host.socket)!;
    const g1Token = bound.get(g1.socket)!;
    const g2Token = bound.get(g2.socket)!;
    room1.dispose();

    // Simulate Durable Object eviction + restart with hibernated sockets reattached
    const room2 = new RoomManager({ hostPin: '9999', externalScheduler: true });
    room2.loadSnapshot(snap);
    const host2 = createMockSocket();
    const g1b = createMockSocket();
    const g2b = createMockSocket();
    room2.reattachSocket(host2.socket, hostToken);
    room2.reattachSocket(g1b.socket, g1Token);
    room2.reattachSocket(g2b.socket, g2Token);

    expect(room2.getActiveConnectionCount()).toBe(3);

    // Host status, game phase, custom art, and undo stack all survived
    send(room2, host2.socket, { type: 'HELLO', sessionToken: hostToken });
    const restored = host2.lastOf('WELCOME')!;
    expect(restored.isHost).toBe(true);
    expect(restored.room.customArtCount).toBe(1);
    expect(restored.room.canUndo).toBe(true);
    expect(restored.state.phase).toBe(afterPlay.state.phase);
    expect(restored.state.players.every((p) => p.connected)).toBe(true);

    // Host can still undo the pre-restart move seamlessly
    send(room2, host2.socket, { type: 'HOST_UNDO' });
    expect(host2.lastOf('ROOM_UPDATE')!.state.phase).toBe('AWAITING_CARD_PLAY');
    room2.dispose();
  });

  it('advances Timed Party beats and Bot Auto-Play via external handleScheduledWake', () => {
    const wakes: Array<number | null> = [];
    const room = new RoomManager({
      hostPin: '1234',
      externalScheduler: true,
      onScheduleNextWake: (ts) => wakes.push(ts),
    });

    const host = createMockSocket();
    room.handleOpen(host.socket);
    send(room, host.socket, { type: 'CLAIM_HOST', pin: '1234' });
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { timersEnabled: true, timerSpeed: 'NORMAL', botAutoPlay: true },
    });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 2' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const started = host.lastOf('ROOM_UPDATE')!;
    expect(started.state.activeTimer?.kind).toBe('BEAT');
    const firstEnd = started.state.activeTimer!.endsAt;
    expect(wakes[wakes.length - 1]).not.toBeNull();

    // Advance past intro beats via external scheduler alarm
    expect(room.handleScheduledWake(firstEnd + 10)).toBe(true);
    const beat2 = host.lastOf('ROOM_UPDATE')!;
    expect(beat2.state.announcement?.kind).toBe('PLAYER_SEQUENCE');

    expect(room.handleScheduledWake(beat2.state.activeTimer!.endsAt + 10)).toBe(true);
    const beat3 = host.lastOf('ROOM_UPDATE')!;
    expect(beat3.state.announcement?.kind).toBe('CURRENT_PLAYER');

    expect(room.handleScheduledWake(beat3.state.activeTimer!.endsAt + 10)).toBe(true);
    const cardSelect = host.lastOf('ROOM_UPDATE')!;
    expect(cardSelect.state.activeTimer?.kind).toBe('CARD_SELECT');
    room.dispose();
  });

  it('auto-resets abandoned rooms after idleTimeoutMs and preserves active rooms until hardIdleTimeoutMs', () => {
    const room = new RoomManager({
      hostPin: '1234',
      externalScheduler: true,
      idleTimeoutMs: 5_000,
      hardIdleTimeoutMs: 20_000,
    });

    const host = createMockSocket();
    room.handleOpen(host.socket);
    send(room, host.socket, { type: 'CLAIM_HOST', pin: '1234' });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 2' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const snap = room.exportSnapshot();
    const baseTime = snap.lastActivityAt;

    // While connected, room does NOT reset at idleTimeoutMs (5s)
    expect(room.resetIfIdle(baseTime + 6_000)).toBe(false);
    expect(room.isEmptyRoom()).toBe(false);

    // After everyone disconnects, still does NOT reset before 5s
    room.handleClose(host.socket);
    expect(room.resetIfIdle(baseTime + 4_000)).toBe(false);

    // At >= 5s with 0 connections, handleScheduledWake resets to clean lobby
    expect(room.handleScheduledWake(baseTime + 5_500)).toBe(true);
    expect(room.isEmptyRoom()).toBe(true);

    // With an active socket connected, hard cap (20s) still resets abandoned sessions
    const host2 = createMockSocket();
    room.handleOpen(host2.socket);
    send(room, host2.socket, { type: 'CLAIM_HOST', pin: '1234' });
    send(room, host2.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    const base2 = room.exportSnapshot().lastActivityAt;
    expect(room.resetIfIdle(base2 + 10_000)).toBe(false);
    expect(room.resetIfIdle(base2 + 21_000)).toBe(true);
    expect(room.isEmptyRoom()).toBe(true);
    expect(host2.lastOf('ROOM_UPDATE')!.state.phase).toBe('LOBBY');
    expect(host2.lastOf('ROOM_UPDATE')!.room.players.length).toBe(0);
    room.dispose();
  });

  it('allows unseated Host-only TV spectator to dispatch CONTINUE_AFTER_AUCTION', () => {
    const room = new RoomManager({ hostPin: '5555' });
    const tvHost = createMockSocket();
    const p1 = createMockSocket();
    const p2 = createMockSocket();
    const p3 = createMockSocket();

    room.handleOpen(tvHost.socket);
    room.handleOpen(p1.socket);
    room.handleOpen(p2.socket);
    room.handleOpen(p3.socket);

    send(room, tvHost.socket, { type: 'CLAIM_HOST', pin: '5555' });
    send(room, p1.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, p2.socket, { type: 'JOIN_ROOM', name: 'Bob' });
    send(room, p3.socket, { type: 'JOIN_ROOM', name: 'Cara' });
    send(room, tvHost.socket, { type: 'HOST_START_GAME' });

    const started = p1.lastOf('ROOM_UPDATE')!;
    const [a, b, c] = started.state.players;

    // Force an OPEN card so all-pass settles cleanly onto the SOLD! hold
    const internalState = (room as unknown as {
      state: { players: Array<{ hand: Array<{ id: string; artist: string; auctionType: string; title: string; artSeed: number }> }> };
    }).state;
    internalState.players[0].hand[0] = {
      id: 'tv-open-1',
      artist: 'lite_metal',
      auctionType: 'OPEN',
      title: 'Gallery Piece',
      artSeed: 2,
    };

    send(room, p1.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: a.id, cardId: 'tv-open-1' },
    });
    send(room, p2.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_BID', playerId: b.id, amount: 25 } });
    send(room, p1.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_PASS', playerId: a.id } });
    send(room, p3.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_PASS', playerId: c.id } });

    expect(tvHost.lastOf('ROOM_UPDATE')!.state.announcement?.kind).toBe('BID_WINNER');
    expect(tvHost.lastOf('ROOM_UPDATE')!.state.activeTimer?.manualOnly).toBe(true);

    // Unseated TV host advances cleanly
    send(room, tvHost.socket, {
      type: 'GAME_ACTION',
      action: { type: 'CONTINUE_AFTER_AUCTION', playerId: '' },
    });
    expect(tvHost.lastOf('ROOM_UPDATE')!.state.activeTimer).toBeNull();
    expect(tvHost.lastOf('ROOM_UPDATE')!.state.phase).toBe('AWAITING_CARD_PLAY');
    room.dispose();
  });

  it('hides both friends and bots cash/hands from Host when botAutoPlay is enabled', () => {
    const room = new RoomManager({ hostPin: '8888', externalScheduler: true });
    const host = createMockSocket();
    const friend = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(friend.socket);

    send(room, host.socket, { type: 'CLAIM_HOST', pin: '8888' });
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { botAutoPlay: true },
    });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, friend.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const hostView = host.lastOf('ROOM_UPDATE')!;
    const hostPlayer = hostView.state.players.find((p) => p.name === 'Howard')!;
    const friendPlayer = hostView.state.players.find((p) => p.name === 'Alex')!;
    const botPlayer = hostView.state.players.find((p) => p.name === 'Bot 1')!;

    expect(hostPlayer.cash).toBe(100);
    expect(friendPlayer.cash).toBeNull();
    expect(friendPlayer.hand).toEqual([]);
    expect(botPlayer.cash).toBeNull();
    expect(botPlayer.hand).toEqual([]);
    room.dispose();
  });

  it('reindexes player tags P1..PN on HOST_REINDEX_PLAYERS and resets counters when lobby empties', () => {
    const room = new RoomManager({ hostPin: '8888', externalScheduler: true });
    const host = createMockSocket();
    const guest = createMockSocket();

    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);
    send(room, host.socket, { type: 'CLAIM_HOST', pin: '8888' });

    // Create gaps by adding and removing players
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER' }); // P1 Bot 1
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER' }); // P2 Bot 2
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER' }); // P3 Bot 3
    const snap1 = host.lastOf('ROOM_UPDATE')!;
    const bot1Id = snap1.room.players[0].id;
    const bot2Id = snap1.room.players[1].id;
    const bot3Id = snap1.room.players[2].id;

    // Remove Bot 1 and Bot 2 -> only P3 Bot 3 left
    send(room, host.socket, { type: 'HOST_REMOVE_PLAYER', playerId: bot1Id });
    send(room, host.socket, { type: 'HOST_REMOVE_PLAYER', playerId: bot2Id });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' }); // P4
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER' }); // P5 Bot 4

    // Non-host rejected
    send(room, guest.socket, { type: 'HOST_REINDEX_PLAYERS' });
    expect(guest.lastOf('ERROR')?.message).toBe('Host PIN required.');

    // Host reindexes P3, P4, P5 -> P1, P2, P3
    send(room, host.socket, { type: 'HOST_REINDEX_PLAYERS' });
    const afterReindex = host.lastOf('ROOM_UPDATE')!;
    expect(afterReindex.room.players.map((p) => p.joinOrder)).toEqual([1, 2, 3]);
    expect(afterReindex.room.players[0].id).toBe(bot3Id);
    expect(host.lastOf('INFO')?.message).toBe('Reindexed seats to P1..P3.');

    // Next player gets P4
    send(room, guest.socket, { type: 'JOIN_ROOM', name: 'Bob' });
    const afterJoin = host.lastOf('ROOM_UPDATE')!;
    expect(afterJoin.room.players.find((p) => p.name === 'Bob')?.joinOrder).toBe(4);

    // Mid-game reindex rejected
    send(room, host.socket, { type: 'HOST_START_GAME' });
    send(room, host.socket, { type: 'HOST_REINDEX_PLAYERS' });
    expect(host.lastOf('ERROR')?.message).toBe('Can only reindex player tags in the lobby.');

    // Return to lobby & remove all -> counters reset cleanly to P1 / Bot 1
    send(room, host.socket, { type: 'HOST_RESET_TO_LOBBY' });
    for (const p of host.lastOf('ROOM_UPDATE')!.room.players) {
      send(room, host.socket, { type: 'HOST_REMOVE_PLAYER', playerId: p.id });
    }
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER' });
    const freshBot = host.lastOf('ROOM_UPDATE')!.room.players[0];
    expect(freshBot.joinOrder).toBe(1);
    expect(freshBot.name).toBe('Bot 1');

    room.dispose();
  });

  it('allows unseated Host to CONTINUE_AFTER_AUCTION even with empty actAsPlayerId string', () => {
    const room = new RoomManager({ hostPin: '8888', externalScheduler: true });
    const tvHost = createMockSocket();
    const p1 = createMockSocket();
    const p2 = createMockSocket();
    const p3 = createMockSocket();

    for (const s of [tvHost, p1, p2, p3]) room.handleOpen(s.socket);
    send(room, tvHost.socket, { type: 'CLAIM_HOST', pin: '8888' });
    send(room, tvHost.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { timersEnabled: false, pauseOnAuctionResult: true },
    });
    send(room, p1.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, p2.socket, { type: 'JOIN_ROOM', name: 'Bob' });
    send(room, p3.socket, { type: 'JOIN_ROOM', name: 'Cara' });
    send(room, tvHost.socket, { type: 'HOST_START_GAME' });

    const snap = room.exportSnapshot();
    const firstPlayer = snap.state.players[0];
    send(room, p1.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: firstPlayer.id, cardId: firstPlayer.hand[0].id },
    });
    // Settle whatever auction opened
    const afterPlay = room.exportSnapshot().state;
    if (afterPlay.phase === 'AUCTION_OPEN') {
      for (const sock of [p1, p2, p3]) {
        send(room, sock.socket, { type: 'GAME_ACTION', action: { type: 'OPEN_PASS', playerId: '' } });
      }
    } else {
      // Force sale beat cleanly
      const snap2 = room.exportSnapshot();
      snap2.state.announcement = {
        seq: 99,
        kind: 'BID_WINNER',
        season: 1,
        kicker: 'TEST',
        title: 'SOLD!',
        subtitle: 'Test',
      };
      snap2.state.activeTimer = {
        id: snap2.state.nextTimerId++,
        kind: 'BEAT',
        label: 'Test',
        durationMs: 0,
        startedAt: Date.now(),
        endsAt: Date.now(),
        manualOnly: true,
      };
      room.loadSnapshot(snap2);
    }

    send(room, tvHost.socket, {
      type: 'GAME_ACTION',
      actAsPlayerId: '',
      action: { type: 'CONTINUE_AFTER_AUCTION', playerId: '' },
    });
    expect(tvHost.lastOf('ERROR')).toBeUndefined();
    expect(tvHost.lastOf('ROOM_UPDATE')!.state.activeTimer).toBeNull();
    room.dispose();
  });

  it('clears non-manual timers when HOST_UPDATE_CONFIG disables timers mid-game and preserves live state on HOST_UNDO', () => {
    const room = new RoomManager({ hostPin: '8888', externalScheduler: true });
    const host = createMockSocket();
    const guest = createMockSocket();
    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);
    send(room, host.socket, { type: 'CLAIM_HOST', pin: '8888' });
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { timersEnabled: true },
    });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });
    send(room, guest.socket, { type: 'JOIN_ROOM', name: 'Alex' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    expect(room.exportSnapshot().state.activeTimer?.kind).toBe('BEAT');

    // Disabling timers mid-game drains non-manual beats and clears active timer
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { timersEnabled: false },
    });
    const afterDisable = room.exportSnapshot();
    expect(afterDisable.state.activeTimer).toBeNull();
    expect(afterDisable.state.phase).toBe('AWAITING_CARD_PLAY');

    // Perform an action to populate undo stack while guest is connected
    const p1 = afterDisable.state.players[0];
    send(room, host.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: p1.id, cardId: p1.hand[0].id },
    });

    // Disconnect guest and enable autoPilot, then reconnect guest, then undo
    room.handleClose(guest.socket);
    const guestId = room.exportSnapshot().state.players[1].id;
    send(room, host.socket, { type: 'HOST_SET_AUTOPILOT', playerId: guestId, enabled: true });
    const guestToken = room.exportSnapshot().sessions.find((s) => s.playerId === guestId)!.sessionToken;
    const guest2 = createMockSocket();
    room.handleOpen(guest2.socket);
    send(room, guest2.socket, { type: 'HELLO', sessionToken: guestToken });
    send(room, host.socket, {
      type: 'HOST_UPDATE_CONFIG',
      configPatch: { publicCash: true },
    });
    send(room, host.socket, { type: 'HOST_UNDO' });

    const afterUndo = room.exportSnapshot();
    const guestAfterUndo = afterUndo.state.players.find((p) => p.id === guestId)!;
    expect(guestAfterUndo.connected).toBe(true);
    expect(guestAfterUndo.autoPilot).toBe(false);
    expect(afterUndo.state.config.publicCash).toBe(true);
    room.dispose();
  });

  it('does not rotate lobbyPlayers when HOST_REMATCH fails startNewGame', () => {
    const room = new RoomManager({ hostPin: '8888', externalScheduler: true });
    const host = createMockSocket();
    room.handleOpen(host.socket);
    send(room, host.socket, { type: 'CLAIM_HOST', pin: '8888' });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 2' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const snap = room.exportSnapshot();
    const originalOrder = snap.lobbyPlayers.map((p) => p.id);
    snap.state.phase = 'GAME_OVER';
    // Force failure by dropping a player from lobbyPlayers so startNewGame rejects <3 players
    snap.lobbyPlayers = snap.lobbyPlayers.slice(0, 2);
    room.loadSnapshot(snap);
    room.reattachSocket(host.socket, snap.hostSessionToken!);

    send(room, host.socket, { type: 'HOST_REMATCH' });
    expect(host.lastOf('ERROR')).toBeDefined();
    expect(room.exportSnapshot().lobbyPlayers.map((p) => p.id)).toEqual(originalOrder.slice(0, 2));
    room.dispose();
  });

  it('refreshes idle grace clock on last socket disconnect and prunes unseated non-host sessions', () => {
    const room = new RoomManager({
      hostPin: '8888',
      externalScheduler: true,
      idleTimeoutMs: 60_000,
      hardIdleTimeoutMs: 24 * 60 * 60_000,
    });
    const host = createMockSocket();
    const lurker = createMockSocket();
    room.handleOpen(host.socket);
    room.handleOpen(lurker.socket);
    send(room, host.socket, { type: 'CLAIM_HOST', pin: '8888' });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Howard' });

    // Closing unseated non-host lurker prunes its session
    const sessionCountBefore = room.exportSnapshot().sessions.length;
    room.handleClose(lurker.socket);
    expect(room.exportSnapshot().sessions.length).toBe(sessionCountBefore - 1);

    // Simulate room having been active for > idleTimeoutMs before last socket drops
    const snap = room.exportSnapshot();
    snap.lastActivityAt = Date.now() - 120_000;
    room.loadSnapshot(snap);
    room.reattachSocket(host.socket, snap.hostSessionToken!);

    room.handleClose(host.socket);
    // Should NOT reset immediately because touchActivity() restarted the grace window
    expect(room.resetIfIdle(Date.now())).toBe(false);
    room.dispose();
  });
});

describe('RoomManager Multi-Room Host Lifecycle', () => {
  it('auto-assigns creator Host & optional room PIN on HELLO, and allows unclaimed CLAIM_HOST', () => {
    const room = new RoomManager({
      hostPin: '9999',
      roomCode: 'K7MP',
      autoClaimFirstHost: true,
      externalScheduler: true,
    });
    const creator = createMockSocket();
    const guest = createMockSocket();
    room.handleOpen(creator.socket);
    send(room, creator.socket, {
      type: 'HELLO',
      claimCreatorHost: true,
      customHostPin: '4242',
    });

    const cState = creator.lastOf('ROOM_UPDATE')!;
    expect(cState.isHost).toBe(true);
    expect(cState.room.roomCode).toBe('K7MP');
    expect(cState.room.hasRoomPin).toBe(true);

    // Guest cannot steal Host with wrong PIN, succeeds with custom room PIN
    room.handleOpen(guest.socket);
    send(room, guest.socket, { type: 'CLAIM_HOST', pin: '0000' });
    expect(guest.lastOf('ERROR')?.message).toBe('Incorrect Host PIN.');
    send(room, guest.socket, { type: 'CLAIM_HOST', pin: '4242' });
    expect(guest.lastOf('ROOM_UPDATE')?.isHost).toBe(true);

    // Snapshot preserves roomCode & roomHostPin across hibernation
    const snap = room.exportSnapshot();
    const restored = new RoomManager({ hostPin: '9999', externalScheduler: true });
    restored.loadSnapshot(snap);
    expect(restored.getRoomCode()).toBe('K7MP');
    const guest2 = createMockSocket();
    restored.handleOpen(guest2.socket);
    send(restored, guest2.socket, { type: 'CLAIM_HOST', pin: '4242' });
    expect(guest2.lastOf('ROOM_UPDATE')?.isHost).toBe(true);

    // Unclaimed room with autoClaimFirstHost allows empty-PIN claim
    const openRoom = new RoomManager({
      hostPin: '9999',
      roomCode: 'OPEN',
      autoClaimFirstHost: true,
      externalScheduler: true,
    });
    const first = createMockSocket();
    openRoom.handleOpen(first.socket);
    send(openRoom, first.socket, { type: 'CLAIM_HOST', pin: '' });
    expect(first.lastOf('ROOM_UPDATE')?.isHost).toBe(true);

    room.dispose();
    restored.dispose();
    openRoom.dispose();
  });

  it('supports HOST_SET_ROOM_PIN and HOST_TRANSFER_HOST with strict validation', () => {
    const room = new RoomManager({
      hostPin: '9999',
      roomCode: 'ART4',
      autoClaimFirstHost: true,
      externalScheduler: true,
    });
    const host = createMockSocket();
    const p2 = createMockSocket();
    const p3 = createMockSocket();
    room.handleOpen(host.socket);
    room.handleOpen(p2.socket);
    room.handleOpen(p3.socket);

    send(room, host.socket, { type: 'HELLO', claimCreatorHost: true });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, p2.socket, { type: 'JOIN_ROOM', name: 'Bob' });
    send(room, p3.socket, { type: 'JOIN_ROOM', name: 'Cara' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });

    // Host sets and clears room PIN
    send(room, host.socket, { type: 'HOST_SET_ROOM_PIN', pin: '7777' });
    expect(host.lastOf('ROOM_UPDATE')?.room.hasRoomPin).toBe(true);
    send(room, p3.socket, { type: 'CLAIM_HOST', pin: '7777' });
    expect(p3.lastOf('ROOM_UPDATE')?.isHost).toBe(true);
    send(room, p3.socket, { type: 'HOST_SET_ROOM_PIN', pin: '' });
    expect(p3.lastOf('ROOM_UPDATE')?.room.hasRoomPin).toBe(false);

    // Reject transfer to non-host, bot, and disconnected human
    const players = p3.lastOf('ROOM_UPDATE')!.room.players;
    const bob = players.find((p) => p.name === 'Bob')!;
    const bot = players.find((p) => p.isTestPlayer)!;
    send(room, host.socket, { type: 'HOST_TRANSFER_HOST', targetPlayerId: bob.id });
    expect(host.lastOf('ERROR')?.message).toBe('Host PIN required.');
    send(room, p3.socket, { type: 'HOST_TRANSFER_HOST', targetPlayerId: bot.id });
    expect(p3.lastOf('ERROR')?.message).toBe('Select a connected human player to transfer Host.');

    // Valid transfer to Bob succeeds
    send(room, p3.socket, { type: 'HOST_TRANSFER_HOST', targetPlayerId: bob.id });
    expect(p2.lastOf('ROOM_UPDATE')?.isHost).toBe(true);
    expect(p3.lastOf('ROOM_UPDATE')?.isHost).toBe(false);

    // Normal disconnect keeps Host seat intact
    room.handleClose(p2.socket);
    expect(room.exportSnapshot().hostSessionToken).not.toBeNull();

    room.dispose();
  });

  it('removes lobby player and auto-transfers Host on explicit LEAVE_ROOM', () => {
    const room = new RoomManager({
      hostPin: '9999',
      roomCode: 'LV22',
      autoClaimFirstHost: true,
      externalScheduler: true,
    });
    const host = createMockSocket();
    const guest = createMockSocket();
    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);
    send(room, host.socket, { type: 'HELLO', claimCreatorHost: true });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, guest.socket, { type: 'JOIN_ROOM', name: 'Bob' });

    send(room, host.socket, { type: 'LEAVE_ROOM' });
    const guestUpdate = guest.lastOf('ROOM_UPDATE')!;
    expect(guestUpdate.room.players.map((p) => p.name)).toEqual(['Bob']);
    expect(guestUpdate.isHost).toBe(true);

    // Last player leaves -> Host clears so room can be reclaimed cleanly
    send(room, guest.socket, { type: 'LEAVE_ROOM' });
    expect(room.exportSnapshot().hostSessionToken).toBeNull();
    expect(room.isEmptyRoom()).toBe(true);
    room.dispose();
  });
});

describe('RoomManager Secret PIN Easter Egg', () => {
  const secretConfig: EasterEggServerConfig = {
    pin: 'my-party-pin-secret',
    label: 'Friday Party Edition',
    badge: '🎉 VIP',
    artists: {
      lite_metal: { name: 'Friend One', shortName: 'FR1', accentColor: '#112233' },
      yoko: { name: 'Friend Two', shortName: 'FR2' },
    },
    artPackUrl: 'https://your-private-bucket.example.com/party-pack.json',
    artPackToken: 'super-secret-bearer-token',
  };

  async function flushAsync() {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('activates via HELLO, hydrates photos asynchronously, propagates artistOverrides into game/logs/rematch, and survives snapshots without leaking secrets', async () => {
    const fetchPack = vi.fn().mockResolvedValue({
      ok: true as const,
      packName: 'Party Pack',
      items: [
        {
          id: 'ee-1',
          title: 'Memory 1',
          artistId: 'lite_metal' as const,
          dataUrl: 'https://your-private-bucket.example.com/photo-1.jpg',
        },
        {
          id: 'ee-2',
          title: 'Memory 2',
          artistId: 'yoko' as const,
          dataUrl: 'data:image/png;base64,AA==',
        },
      ],
    });

    const room = new RoomManager({
      hostPin: '9999',
      roomCode: 'VIP1',
      autoClaimFirstHost: true,
      externalScheduler: true,
      easterEggConfig: secretConfig,
      fetchEasterEggPack: fetchPack,
    });
    const host = createMockSocket();
    const g1 = createMockSocket();
    const g2 = createMockSocket();
    for (const s of [host, g1, g2]) room.handleOpen(s.socket);

    send(room, host.socket, {
      type: 'HELLO',
      claimCreatorHost: true,
      customHostPin: secretConfig.pin,
    });

    const activated = host.lastOf('ROOM_UPDATE')!;
    expect(activated.isHost).toBe(true);
    expect(activated.room.roomName).toBe('Friday Party Edition');
    expect(activated.room.easterEgg).toEqual({
      active: true,
      label: 'Friday Party Edition',
      badge: '🎉 VIP',
      artists: secretConfig.artists,
      hasPhotoPackUrl: true,
      photoPackStatus: 'LOADING',
      photoPackCount: 0,
    });
    expect(
      host.messages.some((m) => m.type === 'INFO' && m.message === 'Party Easter Egg unlocked!')
    ).toBe(true);
    expect(fetchPack).toHaveBeenCalledTimes(1);

    await flushAsync();
    const hydrated = host.lastOf('ROOM_UPDATE')!;
    expect(hydrated.room.easterEgg?.photoPackStatus).toBe('LOADED');
    expect(hydrated.room.easterEgg?.photoPackCount).toBe(2);
    expect(hydrated.room.customArtCount).toBe(2);
    expect(hydrated.room.customArt.map((a) => a.id)).toEqual(['ee-1', 'ee-2']);
    expect(
      host.messages.some((m) => m.type === 'INFO' && m.message === 'Party photos loaded.')
    ).toBe(true);

    // Start game and verify artistOverrides propagate into state & game logs
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, g1.socket, { type: 'JOIN_ROOM', name: 'Bob' });
    send(room, g2.socket, { type: 'JOIN_ROOM', name: 'Cara' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    const started = host.lastOf('ROOM_UPDATE')!;
    expect(started.state.artistOverrides).toEqual(secretConfig.artists);

    // Force an overridden artist card to be played so log uses overridden name
    const internalState = (room as unknown as {
      state: {
        players: Array<{
          hand: Array<{ id: string; artist: string; auctionType: string; title: string; artSeed: number }>;
        }>;
      };
    }).state;
    internalState.players[0].hand[0] = {
      id: 'ee-open-card',
      artist: 'lite_metal',
      auctionType: 'OPEN',
      title: 'Memory 1',
      artSeed: 1,
    };
    send(room, host.socket, {
      type: 'GAME_ACTION',
      action: { type: 'PLAY_CARD', playerId: started.state.players[0].id, cardId: 'ee-open-card' },
    });

    const afterPlay = host.lastOf('ROOM_UPDATE')!;
    expect(afterPlay.state.log.some((entry) => entry.text.includes('Friend One'))).toBe(true);
    expect(afterPlay.state.log.some((entry) => entry.text.includes('Crimson Vale'))).toBe(false);

    // Force GAME_OVER and verify HOST_REMATCH preserves artistOverrides
    (room as unknown as { state: { phase: string } }).state.phase = 'GAME_OVER';
    send(room, host.socket, { type: 'HOST_REMATCH' });
    const rematch = host.lastOf('ROOM_UPDATE')!;
    expect(rematch.state.phase).toBe('AWAITING_CARD_PLAY');
    expect(rematch.state.artistOverrides).toEqual(secretConfig.artists);

    // Snapshot & ROOM_UPDATE messages must NOT leak Easter Egg pin, artPackUrl, or artPackToken
    // (roomHostPin is the existing per-room Host PIN persistence field, never broadcast in ROOM_UPDATE)
    const snap = room.exportSnapshot();
    expect(Object.keys(snap.easterEggMeta ?? {}).sort()).toEqual(['artists', 'badge', 'label']);
    const { roomHostPin: _roomHostPin, ...snapWithoutRoomPin } = snap;
    expect(JSON.stringify(snapWithoutRoomPin)).not.toContain(secretConfig.pin);
    const snapJson = JSON.stringify(snap);
    expect(snapJson).not.toContain(secretConfig.artPackUrl!);
    expect(snapJson).not.toContain(secretConfig.artPackToken!);
    const allMessagesJson = JSON.stringify([...host.messages, ...g1.messages, ...g2.messages]);
    expect(allMessagesJson).not.toContain(secretConfig.pin);
    expect(allMessagesJson).not.toContain(secretConfig.artPackUrl!);
    expect(allMessagesJson).not.toContain(secretConfig.artPackToken!);

    // Restore into a fresh RoomManager without even passing easterEggConfig
    const restored = new RoomManager({
      hostPin: '9999',
      roomCode: 'VIP1',
      externalScheduler: true,
    });
    restored.loadSnapshot(snap);
    const host2 = createMockSocket();
    restored.reattachSocket(host2.socket, snap.hostSessionToken!);
    send(restored, host2.socket, { type: 'HELLO', sessionToken: snap.hostSessionToken! });

    const welcomed = host2.lastOf('WELCOME')!;
    expect(welcomed.room.roomName).toBe('Friday Party Edition');
    expect(welcomed.room.easterEgg?.active).toBe(true);
    expect(welcomed.room.easterEgg?.label).toBe('Friday Party Edition');
    expect(welcomed.room.easterEgg?.badge).toBe('🎉 VIP');
    expect(welcomed.room.easterEgg?.artists).toEqual(secretConfig.artists);
    expect(welcomed.room.easterEgg?.photoPackStatus).toBe('LOADED');
    expect(welcomed.room.easterEgg?.photoPackCount).toBe(2);
    expect(welcomed.state.artistOverrides).toEqual(secretConfig.artists);

    room.dispose();
    restored.dispose();
  });

  it('never exposes easterEgg or artistOverrides on public rooms (no PIN or wrong PIN)', async () => {
    const fetchPack = vi.fn();
    for (const customHostPin of [undefined, '', 'wrong-pin']) {
      const room = new RoomManager({
        hostPin: '9999',
        roomCode: 'PUB1',
        autoClaimFirstHost: true,
        externalScheduler: true,
        easterEggConfig: secretConfig,
        fetchEasterEggPack: fetchPack,
      });
      const host = createMockSocket();
      const g1 = createMockSocket();
      const g2 = createMockSocket();
      for (const s of [host, g1, g2]) room.handleOpen(s.socket);

      send(room, host.socket, {
        type: 'HELLO',
        claimCreatorHost: true,
        ...(customHostPin !== undefined ? { customHostPin } : {}),
      });
      send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
      send(room, g1.socket, { type: 'JOIN_ROOM', name: 'Bob' });
      send(room, g2.socket, { type: 'JOIN_ROOM', name: 'Cara' });
      send(room, host.socket, { type: 'HOST_START_GAME' });

      await flushAsync();
      const update = host.lastOf('ROOM_UPDATE')!;
      expect(update.room.easterEgg).toBeUndefined();
      expect(update.room.roomName).toBe('ROOM PUB1');
      expect(update.state.artistOverrides).toBeUndefined();
      const serialized = JSON.stringify(host.messages);
      expect(serialized).not.toContain('easterEgg');
      expect(serialized).not.toContain(secretConfig.label);
      expect(serialized).not.toContain(secretConfig.pin);
      room.dispose();
    }
    expect(fetchPack).not.toHaveBeenCalled();
  });

  it('activates via HOST_SET_ROOM_PIN in lobby, reloads/clears photos, handles fetch errors, and resets on idle', async () => {
    const fetchPack = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        packName: 'First',
        items: [{ id: 'p-1', title: 'Pic 1', dataUrl: 'data:image/png;base64,AA==' }],
      })
      .mockResolvedValueOnce({
        ok: false as const,
        error: 'Art pack fetch failed (HTTP 503).',
      });

    const room = new RoomManager({
      hostPin: '9999',
      roomCode: 'SET9',
      autoClaimFirstHost: true,
      externalScheduler: true,
      idleTimeoutMs: 5_000,
      hardIdleTimeoutMs: 20_000,
      easterEggConfig: secretConfig,
      fetchEasterEggPack: fetchPack,
    });
    const host = createMockSocket();
    const guest = createMockSocket();
    room.handleOpen(host.socket);
    room.handleOpen(guest.socket);
    send(room, host.socket, { type: 'HELLO', claimCreatorHost: true });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });

    // Wrong PIN does not activate
    send(room, host.socket, { type: 'HOST_SET_ROOM_PIN', pin: '0000' });
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg).toBeUndefined();

    // Matching PIN activates in Lobby
    send(room, host.socket, { type: 'HOST_SET_ROOM_PIN', pin: secretConfig.pin });
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg?.active).toBe(true);
    expect(host.lastOf('ROOM_UPDATE')?.room.roomName).toBe('Friday Party Edition');
    await flushAsync();
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg?.photoPackStatus).toBe('LOADED');
    expect(host.lastOf('ROOM_UPDATE')?.room.customArtCount).toBe(1);

    // Non-host cannot reload Easter Egg art
    send(room, guest.socket, { type: 'HOST_RELOAD_EASTER_EGG_ART' });
    expect(guest.lastOf('ERROR')?.message).toBe('Host PIN required.');

    // Host reload triggers second fetch which returns error
    send(room, host.socket, { type: 'HOST_RELOAD_EASTER_EGG_ART' });
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg?.photoPackStatus).toBe('LOADING');
    await flushAsync();
    expect(fetchPack).toHaveBeenCalledTimes(2);
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg?.photoPackStatus).toBe('ERROR');
    expect(
      host.messages.some((m) => m.type === 'INFO' && m.message === 'Failed to load party photos.')
    ).toBe(true);

    // Clear art resets photo status to IDLE
    send(room, host.socket, { type: 'HOST_CLEAR_ART' });
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg?.photoPackStatus).toBe('IDLE');
    expect(host.lastOf('ROOM_UPDATE')?.room.customArtCount).toBe(0);

    // Idle reset clears Easter Egg state & restores room name
    const baseTime = room.exportSnapshot().lastActivityAt;
    expect(room.resetIfIdle(baseTime + 25_000)).toBe(true);
    const afterReset = host.lastOf('ROOM_UPDATE')!;
    expect(afterReset.room.easterEgg).toBeUndefined();
    expect(afterReset.room.roomName).toBe('ROOM SET9');
    expect(afterReset.room.hasRoomPin).toBe(false);

    room.dispose();
  });

  it('does not activate Easter Egg via HOST_SET_ROOM_PIN once a game has already started', () => {
    const fetchPack = vi.fn();
    const room = new RoomManager({
      hostPin: '9999',
      roomCode: 'MID1',
      autoClaimFirstHost: true,
      externalScheduler: true,
      easterEggConfig: secretConfig,
      fetchEasterEggPack: fetchPack,
    });
    const host = createMockSocket();
    const g1 = createMockSocket();
    const g2 = createMockSocket();
    for (const s of [host, g1, g2]) room.handleOpen(s.socket);

    send(room, host.socket, { type: 'HELLO', claimCreatorHost: true });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, g1.socket, { type: 'JOIN_ROOM', name: 'Bob' });
    send(room, g2.socket, { type: 'JOIN_ROOM', name: 'Cara' });
    send(room, host.socket, { type: 'HOST_START_GAME' });

    send(room, host.socket, { type: 'HOST_SET_ROOM_PIN', pin: secretConfig.pin });
    expect(host.lastOf('ROOM_UPDATE')?.room.easterEgg).toBeUndefined();
    expect(fetchPack).not.toHaveBeenCalled();

    room.dispose();
  });

  it('delta-skips unchanged customArt on gameplay broadcasts and deduplicates uploaded IDs', () => {
    const room = new RoomManager({
      hostPin: '8888',
      roomCode: 'ARTD',
      autoClaimFirstHost: true,
      externalScheduler: true,
    });
    const host = createMockSocket();
    room.handleOpen(host.socket);
    send(room, host.socket, { type: 'HELLO', claimCreatorHost: true });
    send(room, host.socket, { type: 'JOIN_ROOM', name: 'Alice' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 1' });
    send(room, host.socket, { type: 'HOST_ADD_TEST_PLAYER', name: 'Bot 2' });

    const imgData = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    send(room, host.socket, {
      type: 'HOST_UPLOAD_ART',
      images: [
        { id: 'dup', title: 'One', dataUrl: imgData },
        { id: 'dup', title: 'Two', dataUrl: imgData },
      ],
    });
    const afterUpload = host.lastOf('ROOM_UPDATE')!;
    expect(afterUpload.room.customArtCount).toBe(2);
    expect(afterUpload.room.customArtUnchanged).toBeUndefined();
    expect(afterUpload.room.customArt).toHaveLength(2);
    expect(new Set(afterUpload.room.customArt.map((a) => a.id)).size).toBe(2);

    // Subsequent game start should send customArtUnchanged=true with empty array
    send(room, host.socket, { type: 'HOST_START_GAME' });
    const afterStart = host.lastOf('ROOM_UPDATE')!;
    expect(afterStart.room.customArtUnchanged).toBe(true);
    expect(afterStart.room.customArt).toEqual([]);
    expect(afterStart.room.customArtCount).toBe(2);

    // Game state deck cards use customArtId instead of embedded base64 dataUrl
    const snap = room.exportSnapshot();
    const allCards = [...snap.state.deck, ...snap.state.players.flatMap((p) => p.hand)];
    expect(allCards.length).toBe(70);
    expect(allCards.every((c) => Boolean(c.customArtId) && !c.customImageUrl)).toBe(true);

    room.dispose();
  });

  it('supports HOST_ASSIGN_ART reassignment and scoped HOST_CLEAR_ART (by artistId, artId, and all)', () => {
    const room = new RoomManager({
      hostPin: '8888',
      roomCode: 'ARTA',
      autoClaimFirstHost: true,
      externalScheduler: true,
    });
    const host = createMockSocket();
    room.handleOpen(host.socket);
    send(room, host.socket, { type: 'HELLO', claimCreatorHost: true });

    const imgData = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    send(room, host.socket, {
      type: 'HOST_UPLOAD_ART',
      images: [
        { id: 'img-auto', title: 'Auto', dataUrl: imgData },
        { id: 'img-v1', title: 'Vale 1', dataUrl: imgData },
        { id: 'img-y1', title: 'Yoko 1', dataUrl: imgData },
      ],
    });
    const revAfterUpload = host.lastOf('ROOM_UPDATE')!.room.artRevision!;

    // Reassign img-auto -> lite_metal, img-v1 -> lite_metal, img-y1 -> yoko
    send(room, host.socket, { type: 'HOST_ASSIGN_ART', artId: 'img-auto', artistId: 'lite_metal' });
    send(room, host.socket, { type: 'HOST_ASSIGN_ART', artId: 'img-v1', artistId: 'lite_metal' });
    send(room, host.socket, { type: 'HOST_ASSIGN_ART', artId: 'img-y1', artistId: 'yoko' });

    const afterAssign = host.lastOf('ROOM_UPDATE')!;
    expect(afterAssign.room.artRevision).toBe(revAfterUpload + 3);
    expect(afterAssign.room.customArt.map((a) => [a.id, a.artistId])).toEqual([
      ['img-auto', 'lite_metal'],
      ['img-v1', 'lite_metal'],
      ['img-y1', 'yoko'],
    ]);

    // Reassign img-auto -> krypto
    send(room, host.socket, { type: 'HOST_ASSIGN_ART', artId: 'img-auto', artistId: 'krypto' });
    expect(
      host.lastOf('ROOM_UPDATE')!.room.customArt.find((a) => a.id === 'img-auto')?.artistId
    ).toBe('krypto');

    // Clear only lite_metal
    send(room, host.socket, { type: 'HOST_CLEAR_ART', artistId: 'lite_metal' });
    expect(host.lastOf('ROOM_UPDATE')!.room.customArt.map((a) => a.id)).toEqual([
      'img-auto',
      'img-y1',
    ]);

    // Remove single photo by artId
    send(room, host.socket, { type: 'HOST_CLEAR_ART', artId: 'img-y1' });
    expect(host.lastOf('ROOM_UPDATE')!.room.customArt.map((a) => a.id)).toEqual(['img-auto']);

    // Clear all
    send(room, host.socket, { type: 'HOST_CLEAR_ART' });
    expect(host.lastOf('ROOM_UPDATE')!.room.customArt).toEqual([]);
    expect(host.lastOf('ROOM_UPDATE')!.room.customArtCount).toBe(0);

    room.dispose();
  });
});
