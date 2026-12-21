import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import { WebSocketServer } from 'ws';
import { RoomManager } from './roomManager';

export function modernArtWsPlugin(): Plugin {
  const hostPin = process.env.HOST_PIN || '1234';
  const room = new RoomManager({ hostPin });
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    room.handleOpen(ws);
    ws.on('message', (data) => {
      room.handleMessage(ws, String(data));
    });
    ws.on('close', () => {
      room.handleClose(ws);
    });
  });

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = req.url || '';
    if (!url.startsWith('/ws')) return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  return {
    name: 'modern-art-ws-plugin',
    configureServer(server) {
      server.httpServer?.on('upgrade', handleUpgrade);
      server.httpServer?.once('listening', () => {
        console.log(`\n  [MODERN ART] Private Room WebSocket ready at /ws`);
        console.log(`  [MODERN ART] Host PIN: ${room.getHostPin()} (override via HOST_PIN env)\n`);
      });
    },
    configurePreviewServer(server) {
      server.httpServer?.on('upgrade', handleUpgrade);
    },
  };
}
