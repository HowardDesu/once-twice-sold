import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import { WebSocketServer } from 'ws';
import { parseEasterEggEnv } from './easterEgg';
import { getLanJoinUrl } from './lanUrl';
import { RoomRegistry } from './roomRegistry';

export function modernArtWsPlugin(): Plugin {
  const hostPin = process.env.HOST_PIN || '1234';
  const registry = new RoomRegistry({
    hostPin,
    easterEggConfig: parseEasterEggEnv(process.env),
  });
  const wss = new WebSocketServer({ noServer: true });
  let detectedPort = 5173;

  wss.on('connection', (ws, req) => {
    const parsed = new URL(req.url || '/ws', 'http://localhost');
    const { room } = registry.getOrCreateRoom(parsed.searchParams.get('room'));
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

  const attachLanEndpoint = (middlewares: {
    use: (
      path: string,
      handler: (
        req: IncomingMessage,
        res: { writeHead: (s: number, h: Record<string, string>) => void; end: (b: string) => void }
      ) => void
    ) => void;
  }) => {
    middlewares.use('/api/lan-url', (_req, res) => {
      const url = getLanJoinUrl(detectedPort);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url }));
    });
  };

  return {
    name: 'once-twice-sold-ws-plugin',
    configureServer(server) {
      detectedPort = server.config.server.port ?? 5173;
      attachLanEndpoint(server.middlewares);
      server.httpServer?.on('upgrade', handleUpgrade);
      server.httpServer?.once('listening', () => {
        const addr = server.httpServer?.address();
        if (addr && typeof addr === 'object') detectedPort = addr.port;
        const lanUrl = getLanJoinUrl(detectedPort);
        console.log(`\n  [ONCE, TWICE, SOLD!] Multi-Room WebSocket ready at /ws?room=XXXX`);
        if (lanUrl) console.log(`  [ONCE, TWICE, SOLD!] Mobile Join URL: ${lanUrl}`);
        console.log(`  [ONCE, TWICE, SOLD!] Fallback Host PIN: ${hostPin} (override via HOST_PIN env)\n`);
      });
    },
    configurePreviewServer(server) {
      detectedPort = server.config.preview.port ?? 4173;
      attachLanEndpoint(server.middlewares);
      server.httpServer?.on('upgrade', handleUpgrade);
    },
  };
}
