import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { parseEasterEggEnv } from './easterEgg';
import { getLanJoinUrl } from './lanUrl';
import { RoomRegistry } from './roomRegistry';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 8787);
const HOST_PIN = process.env.HOST_PIN || '1234';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const registry = new RoomRegistry({
  hostPin: HOST_PIN,
  easterEggConfig: parseEasterEggEnv(process.env),
});
const wss = new WebSocketServer({ noServer: true });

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

const server = http.createServer((req, res) => {
  const reqPath = (req.url || '/').split('?')[0];
  if (reqPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'once-twice-sold-room',
        activeRooms: registry.getRoomCount(),
      })
    );
    return;
  }
  if (reqPath === '/api/lan-url') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url: getLanJoinUrl(PORT) }));
    return;
  }

  let filePath = path.join(DIST_DIR, reqPath === '/' ? 'index.html' : reqPath);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Build not found. Run "npm run build" first.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.on('upgrade', (req, socket, head) => {
  const url = req.url || '';
  if (!url.startsWith('/ws')) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ONCE, TWICE, SOLD!] Server listening on http://0.0.0.0:${PORT}`);
  console.log(`[ONCE, TWICE, SOLD!] Multi-Room WebSocket ready at /ws?room=XXXX`);
  console.log(`[ONCE, TWICE, SOLD!] Fallback Host PIN: ${HOST_PIN}`);
});
