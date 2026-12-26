export type PlayerSlot = 'p1' | 'p2';

export interface PlayerInput {
  left: boolean;
  right: boolean;
  jump: boolean;
  crouch: boolean;
}

export const INPUT_LEFT = 1;
export const INPUT_RIGHT = 2;
export const INPUT_JUMP = 4;
export const INPUT_CROUCH = 8;

export function encodeInput(inp: PlayerInput): number {
  return (
    (inp.left ? INPUT_LEFT : 0) |
    (inp.right ? INPUT_RIGHT : 0) |
    (inp.jump ? INPUT_JUMP : 0) |
    (inp.crouch ? INPUT_CROUCH : 0)
  );
}

export function decodeInput(mask: number): PlayerInput {
  return {
    left: (mask & INPUT_LEFT) !== 0,
    right: (mask & INPUT_RIGHT) !== 0,
    jump: (mask & INPUT_JUMP) !== 0,
    crouch: (mask & INPUT_CROUCH) !== 0
  };
}

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export function parseValidRoomCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (cleaned.length !== 4) return null;
  for (const ch of cleaned) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

export interface RoomParticipant {
  clientId: string;
  name: string;
  slot: PlayerSlot;
  isHost: boolean;
  connected: boolean;
}

export interface RoomLobbyState {
  roomCode: string;
  stageIndex: number;
  phase: 'lobby' | 'playing';
  players: RoomParticipant[];
}

export interface RagdollNodeSnapshot {
  x: number;
  y: number;
}

export interface GameSnapshot {
  t: number;
  stageIndex: number;
  status: 'playing' | 'dropped' | 'finished';
  dropReason: string;
  dropTimer: number;
  elapsed: number;
  drops: number;
  catches: number;
  checkpointIndex: number;
  cameraX: number;
  cameraY: number;
  boatX: number;
  boatY: number;
  boatAngle: number;
  p1: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    crouch: number;
    grounded: boolean;
    stride: number;
    facing: number;
    hatBounce: number;
    panic: number;
    inWater: boolean;
  };
  p2: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    crouch: number;
    grounded: boolean;
    stride: number;
    facing: number;
    hatBounce: number;
    panic: number;
    inWater: boolean;
  };
  coffin: {
    x: number;
    y: number;
    angle: number;
    angularVel: number;
    lidOpen: number;
    stress: number;
  };
  corpse: {
    inCoffin: boolean;
    slidePos: number;
    slideVel: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
    angVel: number;
    nodes: RagdollNodeSnapshot[];
  };
  soundCue?: { id: number; kind: string };
  callout?: { id: number; text: string; tone: 'gold' | 'red' | 'mist' };
}

export type ClientMessage =
  | { type: 'join'; clientId: string; name: string }
  | { type: 'select_stage'; stageIndex: number }
  | { type: 'swap_roles' }
  | { type: 'start_game'; stageIndex: number }
  | { type: 'return_lobby' }
  | { type: 'restart_stage' }
  | { type: 'input'; mask: number }
  | { type: 'state'; snapshot: GameSnapshot }
  | { type: 'emote'; text: string }
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | { type: 'welcome'; clientId: string; slot: PlayerSlot; isHost: boolean; lobby: RoomLobbyState }
  | { type: 'lobby'; lobby: RoomLobbyState }
  | { type: 'game_started'; stageIndex: number }
  | { type: 'returned_lobby' }
  | { type: 'restarted_stage' }
  | { type: 'peer_input'; slot: PlayerSlot; mask: number }
  | { type: 'state'; snapshot: GameSnapshot }
  | { type: 'emote'; slot: PlayerSlot; text: string; id: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };
