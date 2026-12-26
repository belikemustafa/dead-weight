import { DurableObject } from 'cloudflare:workers';
import type {
  ClientMessage,
  PlayerSlot,
  RoomLobbyState,
  RoomParticipant,
  ServerMessage
} from '../shared/protocol';

export interface Env {
  ASSETS: Fetcher;
  COFFIN_ROOMS: DurableObjectNamespace<CoffinRoom>;
}

interface StoredMeta {
  roomCode: string;
  stageIndex: number;
  phase: 'lobby' | 'playing';
  createdAt: number;
  emoteSeq: number;
}

interface WsAttachment {
  clientId: string;
  slot: PlayerSlot;
  isHost: boolean;
}

export class CoffinRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          room_code TEXT NOT NULL,
          stage_index INTEGER NOT NULL DEFAULT 0,
          phase TEXT NOT NULL DEFAULT 'lobby',
          created_at INTEGER NOT NULL,
          emote_seq INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS participants (
          client_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slot TEXT NOT NULL,
          is_host INTEGER NOT NULL,
          last_seen INTEGER NOT NULL
        );
      `);
    });
  }

  private getMeta(): StoredMeta | null {
    const rows = this.ctx.storage.sql
      .exec<{
        room_code: string;
        stage_index: number;
        phase: 'lobby' | 'playing';
        created_at: number;
        emote_seq: number;
      }>('SELECT room_code, stage_index, phase, created_at, emote_seq FROM room_meta WHERE id = 1')
      .toArray();
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      roomCode: row.room_code,
      stageIndex: row.stage_index,
      phase: row.phase,
      createdAt: row.created_at,
      emoteSeq: row.emote_seq
    };
  }

  private getConnectedClientIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.clientId) {
        ids.add(att.clientId);
      }
    }
    return ids;
  }

  private getParticipants(): RoomParticipant[] {
    const connected = this.getConnectedClientIds();
    const rows = this.ctx.storage.sql
      .exec<{
        client_id: string;
        name: string;
        slot: PlayerSlot;
        is_host: number;
      }>('SELECT client_id, name, slot, is_host FROM participants ORDER BY is_host DESC, slot ASC')
      .toArray();
    return rows.map((r) => ({
      clientId: r.client_id,
      name: r.name,
      slot: r.slot,
      isHost: r.is_host === 1,
      connected: connected.has(r.client_id)
    }));
  }

  private buildLobbyState(): RoomLobbyState | null {
    const meta = this.getMeta();
    if (!meta) return null;
    return {
      roomCode: meta.roomCode,
      stageIndex: meta.stageIndex,
      phase: meta.phase,
      players: this.getParticipants()
    };
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore broken socket
    }
  }

  private broadcast(msg: ServerMessage, excludeClientId?: string): void {
    const encoded = JSON.stringify(msg);
    this.broadcastRaw(encoded, excludeClientId);
  }

  private broadcastRaw(encoded: string, excludeClientId?: string): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (excludeClientId) {
        const att = ws.deserializeAttachment() as WsAttachment | null;
        if (att?.clientId === excludeClientId) continue;
      }
      try {
        ws.send(encoded);
      } catch {
        // Ignore broken socket
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const code = url.searchParams.get('code') || '';

    if (url.pathname === '/init' && request.method === 'POST') {
      const existing = this.getMeta();
      const now = Date.now();
      const stale = existing && now - existing.createdAt > 1000 * 60 * 60 * 6 && this.ctx.getWebSockets().length === 0;
      if (existing && !stale) {
        return Response.json({ error: 'Room already active' }, { status: 409 });
      }
      this.ctx.storage.sql.exec('DELETE FROM participants');
      this.ctx.storage.sql.exec('DELETE FROM room_meta');
      this.ctx.storage.sql.exec(
        `INSERT INTO room_meta (id, room_code, stage_index, phase, created_at, emote_seq)
         VALUES (1, ?, 0, 'lobby', ?, 0)`,
        code,
        now
      );
      return Response.json({ ok: true, roomCode: code }, { status: 201 });
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      const lobby = this.buildLobbyState();
      if (!lobby) {
        return Response.json({ exists: false }, { status: 404 });
      }
      return Response.json({ exists: true, lobby }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      let meta = this.getMeta();
      if (!meta && code) {
        this.ctx.storage.sql.exec(
          `INSERT INTO room_meta (id, room_code, stage_index, phase, created_at, emote_seq)
           VALUES (1, ?, 0, 'lobby', ?, 0)`,
          code,
          Date.now()
        );
        meta = this.getMeta();
      }
      if (!meta) {
        return new Response('Room not found', { status: 404 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (typeof rawMessage !== 'string') return;

    // =========================================================================
    // ZERO-SQL, ZERO-JSON FAST PATH FOR REAL-TIME GAMEPLAY FRAMES!
    // =========================================================================
    const prefix = rawMessage.charCodeAt(0);
    // 'P' -> Ping: "P:<ts>" => reply "Q:<ts>"
    if (prefix === 80 && rawMessage.charCodeAt(1) === 58) {
      try {
        ws.send('Q' + rawMessage.slice(1));
      } catch {
        // ignore
      }
      return;
    }

    // 'S' -> Compact State Snapshot from Host: "S:..." => forward verbatim to peer(s)
    if (prefix === 83 && rawMessage.charCodeAt(1) === 58) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.isHost) {
        this.broadcastRaw(rawMessage, att.clientId);
      }
      return;
    }

    // 'I' -> Compact Input Bitmask: "I:<mask>" => forward "I:<slot>:<mask>" to peer(s)
    if (prefix === 73 && rawMessage.charCodeAt(1) === 58) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.clientId) {
        const mask = Number(rawMessage.slice(2)) & 15;
        this.broadcastRaw(`I:${att.slot}:${mask}`, att.clientId);
      }
      return;
    }

    // Standard JSON control messages (lobby, join, start, swap, emotes)
    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawMessage) as ClientMessage;
    } catch {
      this.sendTo(ws, { type: 'error', message: 'Invalid message payload.' });
      return;
    }

    if (msg.type === 'ping') {
      this.sendTo(ws, { type: 'pong', ts: msg.ts });
      return;
    }

    if (msg.type === 'join') {
      this.handleJoin(ws, msg.clientId, msg.name);
      return;
    }

    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (!att?.clientId) {
      this.sendTo(ws, { type: 'error', message: 'Must join room first.' });
      return;
    }

    // Fast path for legacy JSON input/state too
    if (msg.type === 'input') {
      this.broadcast({ type: 'peer_input', slot: att.slot, mask: msg.mask & 15 }, att.clientId);
      return;
    }
    if (msg.type === 'state') {
      if (!att.isHost) return;
      this.broadcast({ type: 'state', snapshot: msg.snapshot }, att.clientId);
      return;
    }

    const participants = this.getParticipants();
    const sender = participants.find((p) => p.clientId === att.clientId);
    if (!sender) {
      this.sendTo(ws, { type: 'error', message: 'Not a participant in this room.' });
      return;
    }

    switch (msg.type) {
      case 'select_stage': {
        if (!sender.isHost) return;
        const idx = Math.max(0, Math.min(3, Math.floor(msg.stageIndex)));
        this.ctx.storage.sql.exec('UPDATE room_meta SET stage_index = ? WHERE id = 1', idx);
        const lobby = this.buildLobbyState();
        if (lobby) this.broadcast({ type: 'lobby', lobby });
        break;
      }
      case 'swap_roles': {
        if (!sender.isHost) return;
        const nextByClient = new Map<string, PlayerSlot>();
        for (const p of participants) {
          const nextSlot: PlayerSlot = p.slot === 'p1' ? 'p2' : 'p1';
          nextByClient.set(p.clientId, nextSlot);
          this.ctx.storage.sql.exec(
            'UPDATE participants SET slot = ? WHERE client_id = ?',
            nextSlot,
            p.clientId
          );
        }
        // Keep WebSocket attachments in sync so fast-path input uses updated slot!
        for (const sock of this.ctx.getWebSockets()) {
          const sAtt = sock.deserializeAttachment() as WsAttachment | null;
          if (sAtt && nextByClient.has(sAtt.clientId)) {
            sock.serializeAttachment({
              ...sAtt,
              slot: nextByClient.get(sAtt.clientId)!
            } satisfies WsAttachment);
          }
        }
        const lobby = this.buildLobbyState();
        if (lobby) this.broadcast({ type: 'lobby', lobby });
        break;
      }
      case 'start_game': {
        if (!sender.isHost) return;
        const idx = Math.max(0, Math.min(3, Math.floor(msg.stageIndex)));
        this.ctx.storage.sql.exec(
          "UPDATE room_meta SET stage_index = ?, phase = 'playing' WHERE id = 1",
          idx
        );
        this.broadcast({ type: 'game_started', stageIndex: idx });
        const lobby = this.buildLobbyState();
        if (lobby) this.broadcast({ type: 'lobby', lobby });
        break;
      }
      case 'return_lobby': {
        if (!sender.isHost) return;
        this.ctx.storage.sql.exec("UPDATE room_meta SET phase = 'lobby' WHERE id = 1");
        this.broadcast({ type: 'returned_lobby' });
        const lobby = this.buildLobbyState();
        if (lobby) this.broadcast({ type: 'lobby', lobby });
        break;
      }
      case 'restart_stage': {
        if (!sender.isHost) return;
        this.broadcast({ type: 'restarted_stage' });
        break;
      }
      case 'emote': {
        const cleanText = String(msg.text || '').trim().slice(0, 20);
        if (!cleanText) return;
        const meta = this.getMeta();
        const nextId = (meta?.emoteSeq ?? 0) + 1;
        this.ctx.storage.sql.exec('UPDATE room_meta SET emote_seq = ? WHERE id = 1', nextId);
        this.broadcast({ type: 'emote', slot: sender.slot, text: cleanText, id: nextId });
        break;
      }
    }
  }

  private handleJoin(ws: WebSocket, rawClientId: string, rawName: string): void {
    const clientId = String(rawClientId || '').trim().slice(0, 48);
    if (!clientId) {
      this.sendTo(ws, { type: 'error', message: 'Missing client ID.' });
      return;
    }
    const name = (String(rawName || '').trim() || 'Pallbearer').slice(0, 18);
    const now = Date.now();

    for (const sock of this.ctx.getWebSockets()) {
      if (sock === ws) continue;
      const att = sock.deserializeAttachment() as WsAttachment | null;
      if (att?.clientId === clientId) {
        try {
          sock.close(1000, 'Reconnected from another tab');
        } catch {
          // ignore
        }
      }
    }

    const existing = this.getParticipants();
    const mine = existing.find((p) => p.clientId === clientId);

    if (mine) {
      this.ctx.storage.sql.exec(
        'UPDATE participants SET name = ?, last_seen = ? WHERE client_id = ?',
        name,
        now,
        clientId
      );
      ws.serializeAttachment({
        clientId,
        slot: mine.slot,
        isHost: mine.isHost
      } satisfies WsAttachment);
      const lobby = this.buildLobbyState();
      if (lobby) {
        this.sendTo(ws, {
          type: 'welcome',
          clientId,
          slot: mine.slot,
          isHost: mine.isHost,
          lobby
        });
        this.broadcast({ type: 'lobby', lobby }, clientId);
      }
      return;
    }

    const connectedIds = this.getConnectedClientIds();
    if (existing.length >= 2) {
      const disconnectedNonHost = existing.find((p) => !connectedIds.has(p.clientId) && !p.isHost);
      const disconnectedAny = disconnectedNonHost || existing.find((p) => !connectedIds.has(p.clientId));
      if (!disconnectedAny) {
        this.sendTo(ws, {
          type: 'error',
          message: 'This coffin already has 2 pallbearers!'
        });
        try {
          ws.close(4000, 'Room full');
        } catch {
          // ignore
        }
        return;
      }
      this.ctx.storage.sql.exec('DELETE FROM participants WHERE client_id = ?', disconnectedAny.clientId);
      this.ctx.storage.sql.exec(
        'INSERT INTO participants (client_id, name, slot, is_host, last_seen) VALUES (?, ?, ?, ?, ?)',
        clientId,
        name,
        disconnectedAny.slot,
        disconnectedAny.isHost ? 1 : 0,
        now
      );
      ws.serializeAttachment({
        clientId,
        slot: disconnectedAny.slot,
        isHost: disconnectedAny.isHost
      } satisfies WsAttachment);
      const lobby = this.buildLobbyState();
      if (lobby) {
        this.sendTo(ws, {
          type: 'welcome',
          clientId,
          slot: disconnectedAny.slot,
          isHost: disconnectedAny.isHost,
          lobby
        });
        this.broadcast({ type: 'lobby', lobby }, clientId);
      }
      return;
    }

    const isHost = existing.length === 0;
    const usedSlots = new Set(existing.map((p) => p.slot));
    const slot: PlayerSlot = usedSlots.has('p1') ? 'p2' : 'p1';

    this.ctx.storage.sql.exec(
      'INSERT INTO participants (client_id, name, slot, is_host, last_seen) VALUES (?, ?, ?, ?, ?)',
      clientId,
      name,
      slot,
      isHost ? 1 : 0,
      now
    );

    ws.serializeAttachment({
      clientId,
      slot,
      isHost
    } satisfies WsAttachment);
    const lobby = this.buildLobbyState();
    if (lobby) {
      this.sendTo(ws, {
        type: 'welcome',
        clientId,
        slot,
        isHost,
        lobby
      });
      this.broadcast({ type: 'lobby', lobby }, clientId);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
    const lobby = this.buildLobbyState();
    if (lobby) {
      this.broadcast({ type: 'lobby', lobby });
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
    const lobby = this.buildLobbyState();
    if (lobby) {
      this.broadcast({ type: 'lobby', lobby });
    }
  }
}
