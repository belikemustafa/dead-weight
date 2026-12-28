import { DurableObject } from 'cloudflare:workers';
import {
  MAX_SNAPSHOT_WIRE_LEN,
  MAX_WS_MESSAGE_BYTES,
  parseInputMaskString,
  parseStageIndex,
  type ClientMessage,
  type PlayerSlot,
  type RoomLobbyState,
  type RoomParticipant,
  type ServerMessage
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
  playerId: string;
  slot: PlayerSlot;
  isHost: boolean;
}

const DISCONNECT_GRACE_MS = 15_000;
const EMOTE_COOLDOWN_MS = 350;
const PING_FRAME_RE = /^P:\d{1,12}(\.\d{1,3})?$/;

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function generatePublicPlayerId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return 'p_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeLabel(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export class CoffinRoom extends DurableObject<Env> {
  private lastEmoteAt = new Map<string, number>();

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
        DROP TABLE IF EXISTS participants;
        CREATE TABLE IF NOT EXISTS participants_v2 (
          player_id TEXT PRIMARY KEY,
          token_hash TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          slot TEXT NOT NULL,
          is_host INTEGER NOT NULL,
          last_seen INTEGER NOT NULL,
          disconnected_at INTEGER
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

  private getConnectedPlayerIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.playerId) {
        ids.add(att.playerId);
      }
    }
    return ids;
  }

  private getStoredParticipants(): Array<
    RoomParticipant & { tokenHash: string; disconnectedAt: number | null }
  > {
    const connected = this.getConnectedPlayerIds();
    const rows = this.ctx.storage.sql
      .exec<{
        player_id: string;
        token_hash: string;
        name: string;
        slot: PlayerSlot;
        is_host: number;
        disconnected_at: number | null;
      }>(
        'SELECT player_id, token_hash, name, slot, is_host, disconnected_at FROM participants_v2 ORDER BY is_host DESC, slot ASC'
      )
      .toArray();
    return rows.map((r) => ({
      playerId: r.player_id,
      tokenHash: r.token_hash,
      name: r.name,
      slot: r.slot,
      isHost: r.is_host === 1,
      connected: connected.has(r.player_id),
      disconnectedAt: r.disconnected_at
    }));
  }

  private getPublicParticipants(): RoomParticipant[] {
    return this.getStoredParticipants().map(({ playerId, name, slot, isHost, connected }) => ({
      playerId,
      name,
      slot,
      isHost,
      connected
    }));
  }

  private buildLobbyState(): RoomLobbyState | null {
    const meta = this.getMeta();
    if (!meta) return null;
    return {
      roomCode: meta.roomCode,
      stageIndex: meta.stageIndex,
      phase: meta.phase,
      players: this.getPublicParticipants()
    };
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore broken socket
    }
  }

  private broadcast(msg: ServerMessage, excludePlayerId?: string): void {
    this.broadcastRaw(JSON.stringify(msg), excludePlayerId);
  }

  private broadcastRaw(encoded: string, excludePlayerId?: string): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (excludePlayerId) {
        const att = ws.deserializeAttachment() as WsAttachment | null;
        if (att?.playerId === excludePlayerId) continue;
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
      const stale =
        existing &&
        now - existing.createdAt > 1000 * 60 * 60 * 6 &&
        this.ctx.getWebSockets().length === 0;
      if (existing && !stale) {
        return Response.json({ error: 'Room already active' }, { status: 409 });
      }
      this.ctx.storage.sql.exec('DELETE FROM participants_v2');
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
      // Fail-closed: refuse WebSocket connections to uninitialized rooms (no silent DO creation!)
      const meta = this.getMeta();
      if (!meta) {
        return new Response('Room not found', { status: 404 });
      }
      // Cap total open sockets per room (max 4 to allow clean reconnect handoff while blocking DoS)
      if (this.ctx.getWebSockets().length >= 4) {
        return new Response('Room connection limit reached', { status: 429 });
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
    if (rawMessage.length === 0 || rawMessage.length > MAX_WS_MESSAGE_BYTES) {
      this.sendTo(ws, { type: 'error', message: 'Message too large.' });
      return;
    }

    // =========================================================================
    // ZERO-SQL, ZERO-JSON VALIDATED FAST PATH FOR REAL-TIME GAMEPLAY FRAMES
    // =========================================================================
    const prefix = rawMessage.charCodeAt(0);

    // 'P' -> Ping: "P:<numeric_ts>" => reply "Q:<numeric_ts>"
    if (prefix === 80 && rawMessage.charCodeAt(1) === 58) {
      if (PING_FRAME_RE.test(rawMessage)) {
        try {
          ws.send('Q' + rawMessage.slice(1));
        } catch {
          // ignore
        }
      }
      return;
    }

    // 'S' -> Compact State Snapshot from Host: validated length <= 600, host-only
    if (prefix === 83 && rawMessage.charCodeAt(1) === 58) {
      if (rawMessage.length > MAX_SNAPSHOT_WIRE_LEN) return;
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att?.isHost) {
        this.broadcastRaw(rawMessage, att.playerId);
      }
      return;
    }

    // 'I' -> Compact Input Bitmask: "I:0" .. "I:15"
    if (prefix === 73 && rawMessage.charCodeAt(1) === 58) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (!att?.playerId) return;
      const mask = parseInputMaskString(rawMessage.slice(2));
      if (mask === null) return;
      this.broadcastRaw(`I:${att.slot}:${mask}`, att.playerId);
      return;
    }

    // Standard JSON control messages (join, lobby actions, emotes)
    let msg: ClientMessage;
    try {
      const parsed: unknown = JSON.parse(rawMessage);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        this.sendTo(ws, { type: 'error', message: 'Invalid message payload.' });
        return;
      }
      msg = parsed as ClientMessage;
    } catch {
      this.sendTo(ws, { type: 'error', message: 'Invalid message payload.' });
      return;
    }

    if (msg.type === 'join') {
      await this.handleJoin(ws, msg.clientToken, msg.name);
      return;
    }

    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (!att?.playerId) {
      this.sendTo(ws, { type: 'error', message: 'Must join room first.' });
      return;
    }

    const participants = this.getStoredParticipants();
    const sender = participants.find((p) => p.playerId === att.playerId);
    if (!sender) {
      this.sendTo(ws, { type: 'error', message: 'Not a participant in this room.' });
      return;
    }

    switch (msg.type) {
      case 'select_stage': {
        if (!sender.isHost) return;
        const idx = parseStageIndex(msg.stageIndex);
        if (idx === null) {
          this.sendTo(ws, { type: 'error', message: 'Invalid stage selection.' });
          return;
        }
        this.ctx.storage.sql.exec('UPDATE room_meta SET stage_index = ? WHERE id = 1', idx);
        const lobby = this.buildLobbyState();
        if (lobby) this.broadcast({ type: 'lobby', lobby });
        break;
      }
      case 'swap_roles': {
        if (!sender.isHost) return;
        const nextByPlayer = new Map<string, PlayerSlot>();
        for (const p of participants) {
          const nextSlot: PlayerSlot = p.slot === 'p1' ? 'p2' : 'p1';
          nextByPlayer.set(p.playerId, nextSlot);
          this.ctx.storage.sql.exec(
            'UPDATE participants_v2 SET slot = ? WHERE player_id = ?',
            nextSlot,
            p.playerId
          );
        }
        for (const sock of this.ctx.getWebSockets()) {
          const sAtt = sock.deserializeAttachment() as WsAttachment | null;
          if (sAtt && nextByPlayer.has(sAtt.playerId)) {
            sock.serializeAttachment({
              ...sAtt,
              slot: nextByPlayer.get(sAtt.playerId)!
            } satisfies WsAttachment);
          }
        }
        const lobby = this.buildLobbyState();
        if (lobby) this.broadcast({ type: 'lobby', lobby });
        break;
      }
      case 'start_game': {
        if (!sender.isHost) return;
        const idx = parseStageIndex(msg.stageIndex);
        if (idx === null) {
          this.sendTo(ws, { type: 'error', message: 'Invalid stage selection.' });
          return;
        }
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
        const now = Date.now();
        const prev = this.lastEmoteAt.get(sender.playerId) ?? 0;
        if (now - prev < EMOTE_COOLDOWN_MS) return;
        this.lastEmoteAt.set(sender.playerId, now);

        const cleanText = sanitizeLabel(msg.text, 16, '');
        if (!cleanText) return;
        const meta = this.getMeta();
        const nextId = (meta?.emoteSeq ?? 0) + 1;
        this.ctx.storage.sql.exec('UPDATE room_meta SET emote_seq = ? WHERE id = 1', nextId);
        this.broadcast({ type: 'emote', slot: sender.slot, text: cleanText, id: nextId });
        break;
      }
    }
  }

  private async handleJoin(ws: WebSocket, rawToken: unknown, rawName: unknown): Promise<void> {
    if (typeof rawToken !== 'string') {
      this.sendTo(ws, { type: 'error', message: 'Invalid client credentials.' });
      return;
    }
    const token = rawToken.trim();
    // Require sufficient entropy (at least 16 chars, max 96 chars)
    if (token.length < 16 || token.length > 96) {
      this.sendTo(ws, { type: 'error', message: 'Invalid client credentials.' });
      return;
    }
    const tokenHash = await sha256Hex(token);
    const name = sanitizeLabel(rawName, 18, 'Pallbearer');
    const now = Date.now();

    const existing = this.getStoredParticipants();
    const mine = existing.find((p) => p.tokenHash === tokenHash);

    if (mine) {
      // Close any stale socket belonging to the SAME authenticated token owner
      for (const sock of this.ctx.getWebSockets()) {
        if (sock === ws) continue;
        const sAtt = sock.deserializeAttachment() as WsAttachment | null;
        if (sAtt?.playerId === mine.playerId) {
          try {
            sock.close(1000, 'Reconnected from another tab');
          } catch {
            // ignore
          }
        }
      }
      this.ctx.storage.sql.exec(
        'UPDATE participants_v2 SET name = ?, last_seen = ?, disconnected_at = NULL WHERE player_id = ?',
        name,
        now,
        mine.playerId
      );
      ws.serializeAttachment({
        playerId: mine.playerId,
        slot: mine.slot,
        isHost: mine.isHost
      } satisfies WsAttachment);
      const lobby = this.buildLobbyState();
      if (lobby) {
        this.sendTo(ws, {
          type: 'welcome',
          playerId: mine.playerId,
          slot: mine.slot,
          isHost: mine.isHost,
          lobby
        });
        this.broadcast({ type: 'lobby', lobby }, mine.playerId);
      }
      return;
    }

    const connectedIds = this.getConnectedPlayerIds();
    if (existing.length >= 2) {
      // Only reclaim a slot after the previous occupant has been disconnected past the grace window
      const reclaimable = existing.filter(
        (p) =>
          !connectedIds.has(p.playerId) &&
          p.disconnectedAt !== null &&
          now - p.disconnectedAt >= DISCONNECT_GRACE_MS
      );
      const target = reclaimable.find((p) => !p.isHost) || reclaimable[0];
      if (!target) {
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

      const newPlayerId = generatePublicPlayerId();
      this.ctx.storage.sql.exec('DELETE FROM participants_v2 WHERE player_id = ?', target.playerId);
      this.ctx.storage.sql.exec(
        `INSERT INTO participants_v2 (player_id, token_hash, name, slot, is_host, last_seen, disconnected_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        newPlayerId,
        tokenHash,
        name,
        target.slot,
        target.isHost ? 1 : 0,
        now
      );
      ws.serializeAttachment({
        playerId: newPlayerId,
        slot: target.slot,
        isHost: target.isHost
      } satisfies WsAttachment);
      const lobby = this.buildLobbyState();
      if (lobby) {
        this.sendTo(ws, {
          type: 'welcome',
          playerId: newPlayerId,
          slot: target.slot,
          isHost: target.isHost,
          lobby
        });
        this.broadcast({ type: 'lobby', lobby }, newPlayerId);
      }
      return;
    }

    const isHost = existing.length === 0;
    const usedSlots = new Set(existing.map((p) => p.slot));
    const slot: PlayerSlot = usedSlots.has('p1') ? 'p2' : 'p1';
    const newPlayerId = generatePublicPlayerId();

    this.ctx.storage.sql.exec(
      `INSERT INTO participants_v2 (player_id, token_hash, name, slot, is_host, last_seen, disconnected_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      newPlayerId,
      tokenHash,
      name,
      slot,
      isHost ? 1 : 0,
      now
    );

    ws.serializeAttachment({
      playerId: newPlayerId,
      slot,
      isHost
    } satisfies WsAttachment);
    const lobby = this.buildLobbyState();
    if (lobby) {
      this.sendTo(ws, {
        type: 'welcome',
        playerId: newPlayerId,
        slot,
        isHost,
        lobby
      });
      this.broadcast({ type: 'lobby', lobby }, newPlayerId);
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    const att = ws.deserializeAttachment() as WsAttachment | null;
    try {
      ws.close();
    } catch {
      // ignore
    }
    if (att?.playerId) {
      this.ctx.storage.sql.exec(
        'UPDATE participants_v2 SET disconnected_at = ? WHERE player_id = ?',
        Date.now(),
        att.playerId
      );
    }
    const lobby = this.buildLobbyState();
    if (lobby) {
      this.broadcast({ type: 'lobby', lobby });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }
}
