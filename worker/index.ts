import { generateRoomCode, parseValidRoomCode } from '../shared/protocol';
import type { Env } from './room';

export { CoffinRoom } from './room';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store'
};

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: SECURITY_HEADERS
  });
}

function isSameOrigin(originHeader: string | null, requestOrigin: string): boolean {
  if (!originHeader) return false;
  try {
    return new URL(originHeader).origin === requestOrigin;
  } catch {
    return false;
  }
}

function checkApiOrigin(request: Request, url: URL): Response | null {
  const origin = request.headers.get('Origin');
  // Browser cross-origin POSTs always send Origin; reject any mismatched Origin.
  if (origin !== null && !isSameOrigin(origin, url.origin)) {
    return jsonResponse({ error: 'Cross-origin request forbidden.' }, 403);
  }
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return jsonResponse({ error: 'Cross-site request forbidden.' }, 403);
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      // Explicitly reject cross-origin CORS preflight on API/WS routes (never allow wildcard '*')
      if (request.method === 'OPTIONS' && (pathname.startsWith('/api/') || pathname.startsWith('/ws/'))) {
        return new Response(null, { status: 403, headers: SECURITY_HEADERS });
      }

      if (pathname === '/api/health' && request.method === 'GET') {
        return jsonResponse({ ok: true, service: 'dead-weight' }, 200);
      }

      // POST /api/rooms -> create a fresh unused 4-char room code
      if (pathname === '/api/rooms' && request.method === 'POST') {
        const originErr = checkApiOrigin(request, url);
        if (originErr) return originErr;

        for (let attempt = 0; attempt < 8; attempt++) {
          const roomCode = generateRoomCode();
          const stub = env.COFFIN_ROOMS.getByName(roomCode);
          const res = await stub.fetch(`https://room.internal/init?code=${roomCode}`, {
            method: 'POST'
          });
          if (res.ok) {
            return jsonResponse({ roomCode }, 201);
          }
        }
        return jsonResponse({ error: 'Could not allocate room code. Retry.' }, 503);
      }

      // GET /api/rooms/:code -> inspect public room status (no client secrets)
      const apiRoomMatch = pathname.match(/^\/api\/rooms\/([^/]+)$/);
      if (apiRoomMatch && request.method === 'GET') {
        const roomCode = parseValidRoomCode(apiRoomMatch[1]);
        if (!roomCode) {
          return jsonResponse({ error: 'Invalid room code.' }, 400);
        }
        const stub = env.COFFIN_ROOMS.getByName(roomCode);
        const res = await stub.fetch(`https://room.internal/status?code=${roomCode}`);
        const headers = new Headers(res.headers);
        for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
          headers.set(k, v);
        }
        return new Response(res.body, { status: res.status, headers });
      }

      // GET /ws/room/:code -> upgrade WebSocket into room Durable Object (strict same-origin!)
      const wsMatch = pathname.match(/^\/ws\/room\/([^/]+)$/);
      if (wsMatch) {
        if (request.method !== 'GET') {
          return new Response('Method not allowed', { status: 405, headers: SECURITY_HEADERS });
        }
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
          return new Response('Expected WebSocket upgrade', { status: 426, headers: SECURITY_HEADERS });
        }
        const origin = request.headers.get('Origin');
        if (!isSameOrigin(origin, url.origin)) {
          return new Response('Forbidden origin', { status: 403, headers: SECURITY_HEADERS });
        }
        const roomCode = parseValidRoomCode(wsMatch[1]);
        if (!roomCode) {
          return new Response('Invalid room code', { status: 400, headers: SECURITY_HEADERS });
        }
        const stub = env.COFFIN_ROOMS.getByName(roomCode);
        const forwardUrl = new URL(request.url);
        forwardUrl.searchParams.set('code', roomCode);
        return stub.fetch(new Request(forwardUrl.toString(), request));
      }

      // Serve static SPA assets
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'worker_unhandled_error',
          path: pathname,
          method: request.method,
          error: err instanceof Error ? err.name : 'unknown'
        })
      );
      return jsonResponse({ error: 'Internal server error.' }, 500);
    }
  }
} satisfies ExportedHandler<Env>;
