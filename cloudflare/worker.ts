/**
 * Cloudflare Worker + Durable Object entry point for single private room deployment.
 * Deploy with:
 *   npm run build
 *   npx wrangler deploy
 * Set secret PIN:
 *   npx wrangler secret put HOST_PIN
 */
import { RoomManager } from '../server/roomManager';

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  MODERN_ART_ROOM: DurableObjectNamespace;
  HOST_PIN?: string;
}

export class ModernArtRoom {
  private room: RoomManager;

  constructor(_state: DurableObjectState, env: Env) {
    this.room = new RoomManager({
      hostPin: env.HOST_PIN || '1234',
      roomName: 'PRIVATE GALLERY',
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const socketAdapter = {
      send: (data: string) => server.send(data),
    };

    this.room.handleOpen(socketAdapter);

    server.addEventListener('message', (event) => {
      if (typeof event.data === 'string') {
        this.room.handleMessage(socketAdapter, event.data);
      }
    });

    server.addEventListener('close', () => {
      this.room.handleClose(socketAdapter);
    });

    server.addEventListener('error', () => {
      this.room.handleClose(socketAdapter);
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      const id = env.MODERN_ART_ROOM.idFromName('PRIVATE_GALLERY');
      const stub = env.MODERN_ART_ROOM.get(id);
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
