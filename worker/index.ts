import { generateRoomCode, parseValidRoomCode } from '../shared/protocol';
import type { Env } from './room';

export { CoffinRoom } from './room';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health' && request.method === 'GET') {
      return Response.json({ ok: true, service: 'dead-weight' });
    }

    // POST /api/rooms -> create a fresh unused 4-char room code
    if (pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 8; attempt++) {
        const roomCode = generateRoomCode();
        const stub = env.COFFIN_ROOMS.getByName(roomCode);
        const res = await stub.fetch(`https://room.internal/init?code=${roomCode}`, {
          method: 'POST'
        });
        if (res.ok) {
          return Response.json(
            { roomCode },
            {
              status: 201,
              headers: { 'Cache-Control': 'no-store' }
            }
          );
        }
      }
      return Response.json({ error: 'Could not allocate room code. Retry.' }, { status: 503 });
    }

    // GET /api/rooms/:code -> inspect room status
    const apiRoomMatch = pathname.match(/^\/api\/rooms\/([^/]+)$/);
    if (apiRoomMatch && request.method === 'GET') {
      const roomCode = parseValidRoomCode(apiRoomMatch[1]);
      if (!roomCode) {
        return Response.json({ error: 'Invalid room code.' }, { status: 400 });
      }
      const stub = env.COFFIN_ROOMS.getByName(roomCode);
      return stub.fetch(`https://room.internal/status?code=${roomCode}`);
    }

    // GET /ws/room/:code -> upgrade WebSocket into room Durable Object
    const wsMatch = pathname.match(/^\/ws\/room\/([^/]+)$/);
    if (wsMatch) {
      const roomCode = parseValidRoomCode(wsMatch[1]);
      if (!roomCode) {
        return new Response('Invalid room code', { status: 400 });
      }
      const stub = env.COFFIN_ROOMS.getByName(roomCode);
      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('code', roomCode);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    // Serve static SPA assets
    return env.ASSETS.fetch(request);
  }
} satisfies ExportedHandler<Env>;
