import {
  packSnapshot,
  unpackSnapshot,
  type ClientMessage,
  type GameSnapshot,
  type PlayerSlot,
  type RoomLobbyState,
  type ServerMessage
} from '../../shared/protocol';

export interface RoomClientHandlers {
  onWelcome: (info: { playerId: string; slot: PlayerSlot; isHost: boolean; lobby: RoomLobbyState }) => void;
  onLobby: (lobby: RoomLobbyState) => void;
  onGameStarted: (stageIndex: number) => void;
  onReturnedLobby: () => void;
  onRestartedStage: () => void;
  onPeerInput: (slot: PlayerSlot, mask: number) => void;
  onState: (snapshot: GameSnapshot) => void;
  onEmote: (slot: PlayerSlot, text: string, id: number) => void;
  onLatency: (ms: number) => void;
  onError: (msg: string) => void;
  onConnectionChange: (status: 'connecting' | 'open' | 'reconnecting' | 'closed') => void;
}

function generateSecureToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return 'dw_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOrCreateClientToken(): string {
  const key = 'dead_weight_client_token_v2';
  try {
    const existing = sessionStorage.getItem(key);
    if (existing && existing.length >= 16) return existing;
    const fresh = generateSecureToken();
    sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return generateSecureToken();
  }
}

export async function createRoom(): Promise<string> {
  const res = await fetch('/api/rooms', { method: 'POST' });
  if (!res.ok) {
    throw new Error('Could not create room. Please try again.');
  }
  const data = (await res.json()) as { roomCode: string };
  return data.roomCode;
}

export async function checkRoomExists(roomCode: string): Promise<boolean> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, { cache: 'no-store' });
  return res.ok;
}

export class RoomClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private hasOpenedOnce = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private roomCode: string;
  private clientToken: string;
  private name: string;
  private handlers: RoomClientHandlers;

  constructor(roomCode: string, name: string, handlers: RoomClientHandlers) {
    this.roomCode = roomCode.trim().toUpperCase();
    this.clientToken = getOrCreateClientToken();
    this.name = name;
    this.handlers = handlers;
  }

  connect(): void {
    this.closedByUser = false;
    this.hasOpenedOnce = false;
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    this.handlers.onConnectionChange(isReconnect ? 'reconnecting' : 'connecting');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/room/${this.roomCode}`;

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.hasOpenedOnce = true;
      this.handlers.onConnectionChange('open');
      this.send({ type: 'join', clientToken: this.clientToken, name: this.name });
      this.startPing();
    };

    ws.onmessage = (ev) => {
      const raw = String(ev.data);

      // Fast-path compact frames (zero JSON parse!)
      const first = raw.charCodeAt(0);
      if (first === 81 && raw.charCodeAt(1) === 58) {
        const sent = Number(raw.slice(2));
        if (Number.isFinite(sent)) {
          this.handlers.onLatency(Math.max(1, Math.round(performance.now() - sent)));
        }
        return;
      }
      if (first === 83 && raw.charCodeAt(1) === 58) {
        const snap = unpackSnapshot(raw);
        if (snap) this.handlers.onState(snap);
        return;
      }
      if (first === 73 && raw.charCodeAt(1) === 58) {
        const parts = raw.split(':');
        if (parts.length === 3 && (parts[1] === 'p1' || parts[1] === 'p2')) {
          const mask = Number(parts[2]);
          if (Number.isInteger(mask) && mask >= 0 && mask <= 15) {
            this.handlers.onPeerInput(parts[1], mask);
          }
        }
        return;
      }

      let msg: ServerMessage;
      try {
        msg = JSON.parse(raw) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'welcome':
          this.handlers.onWelcome({
            playerId: msg.playerId,
            slot: msg.slot,
            isHost: msg.isHost,
            lobby: msg.lobby
          });
          break;
        case 'lobby':
          this.handlers.onLobby(msg.lobby);
          break;
        case 'game_started':
          this.handlers.onGameStarted(msg.stageIndex);
          break;
        case 'returned_lobby':
          this.handlers.onReturnedLobby();
          break;
        case 'restarted_stage':
          this.handlers.onRestartedStage();
          break;
        case 'peer_input':
          this.handlers.onPeerInput(msg.slot, msg.mask);
          break;
        case 'emote':
          this.handlers.onEmote(msg.slot, msg.text, msg.id);
          break;
        case 'error':
          this.handlers.onError(msg.message);
          break;
      }
    };

    ws.onclose = (ev) => {
      this.stopPing();
      if (this.closedByUser || ev.code === 4000) {
        this.handlers.onConnectionChange('closed');
        return;
      }
      // If initial handshake failed (e.g. 404 room not found), stop instead of spinning forever
      if (!this.hasOpenedOnce) {
        this.handlers.onConnectionChange('closed');
        this.handlers.onError('Room not found or expired. Ask your friend for a fresh link.');
        return;
      }
      this.handlers.onConnectionChange('reconnecting');
      this.reconnectTimer = window.setTimeout(() => {
        if (!this.closedByUser) this.openSocket(true);
      }, 1200);
    };

    ws.onerror = () => {
      // onclose handles reconnect / error
    };
  }

  private startPing(): void {
    this.stopPing();
    const doPing = () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 1024) {
        this.ws.send(`P:${Math.round(performance.now())}`);
      }
    };
    doPing();
    this.pingTimer = window.setInterval(doPing, 2500);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  /** Fast-path compact state streaming with backpressure guard (prevents mobile bufferbloat). */
  sendSnapshot(snapshot: GameSnapshot): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.ws.bufferedAmount > 1536) return;
    this.ws.send(packSnapshot(snapshot));
  }

  /** Fast-path compact 4-byte input packet ("I:15"). */
  sendInputMask(mask: number): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(`I:${mask & 15}`);
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Left room');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
