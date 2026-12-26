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

const STATUS_TO_NUM = { playing: 0, dropped: 1, finished: 2 } as const;
const NUM_TO_STATUS: Array<'playing' | 'dropped' | 'finished'> = ['playing', 'dropped', 'finished'];
const TONE_TO_NUM = { gold: 0, red: 1, mist: 2 } as const;
const NUM_TO_TONE: Array<'gold' | 'red' | 'mist'> = ['gold', 'red', 'mist'];

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Compact ~180-byte wire encoding for 25Hz state streaming over mobile networks.
 * Format: S:<numbers_csv>|<soundId>:<soundKind>|<calloutId>:<tone>:<text>|<dropReason>
 */
export function packSnapshot(s: GameSnapshot): string {
  const flags =
    (s.p1.grounded ? 1 : 0) |
    (s.p1.inWater ? 2 : 0) |
    (s.p2.grounded ? 4 : 0) |
    (s.p2.inWater ? 8 : 0) |
    (s.corpse.inCoffin ? 16 : 0) |
    (s.p1.facing < 0 ? 32 : 0) |
    (s.p2.facing < 0 ? 64 : 0);

  const nums = [
    r2(s.t),
    s.stageIndex,
    STATUS_TO_NUM[s.status],
    r1(s.dropTimer),
    r1(s.elapsed),
    s.drops,
    s.catches,
    s.checkpointIndex,
    r1(s.cameraX),
    r1(s.cameraY),
    r1(s.boatX),
    r1(s.boatY),
    r2(s.boatAngle),
    flags,
    r1(s.p1.x),
    r1(s.p1.y),
    r1(s.p1.vx),
    r1(s.p1.vy),
    r2(s.p1.crouch),
    r2(s.p1.stride),
    r1(s.p1.hatBounce),
    r2(s.p1.panic),
    r1(s.p2.x),
    r1(s.p2.y),
    r1(s.p2.vx),
    r1(s.p2.vy),
    r2(s.p2.crouch),
    r2(s.p2.stride),
    r1(s.p2.hatBounce),
    r2(s.p2.panic),
    r1(s.coffin.x),
    r1(s.coffin.y),
    r2(s.coffin.angle),
    r2(s.coffin.lidOpen),
    r2(s.coffin.stress),
    r2(s.corpse.slidePos),
    r1(s.corpse.x),
    r1(s.corpse.y),
    r2(s.corpse.angle)
  ];

  // Append 6 ragdoll nodes relative to corpse.x/y for ultra-compact delta integers
  for (let i = 0; i < 6; i++) {
    const n = s.corpse.nodes[i] || { x: s.corpse.x, y: s.corpse.y };
    nums.push(Math.round(n.x - s.corpse.x), Math.round(n.y - s.corpse.y));
  }

  const sc = s.soundCue ? `${s.soundCue.id}:${s.soundCue.kind}` : '';
  const co = s.callout ? `${s.callout.id}:${TONE_TO_NUM[s.callout.tone]}:${s.callout.text.replace(/\|/g, '')}` : '';
  const dr = s.dropReason ? s.dropReason.replace(/\|/g, '') : '';

  return `S:${nums.join(',')}|${sc}|${co}|${dr}`;
}

export function unpackSnapshot(raw: string): GameSnapshot | null {
  if (!raw.startsWith('S:')) return null;
  const parts = raw.slice(2).split('|');
  if (parts.length < 4) return null;
  const n = parts[0].split(',').map(Number);
  if (n.length < 51) return null;

  const flags = n[13];
  const corpseX = n[36];
  const corpseY = n[37];
  const nodes: RagdollNodeSnapshot[] = [];
  for (let i = 0; i < 6; i++) {
    nodes.push({
      x: corpseX + n[39 + i * 2],
      y: corpseY + n[40 + i * 2]
    });
  }

  let soundCue: GameSnapshot['soundCue'];
  if (parts[1]) {
    const sep = parts[1].indexOf(':');
    if (sep > 0) {
      soundCue = { id: Number(parts[1].slice(0, sep)), kind: parts[1].slice(sep + 1) };
    }
  }

  let callout: GameSnapshot['callout'];
  if (parts[2]) {
    const first = parts[2].indexOf(':');
    const second = parts[2].indexOf(':', first + 1);
    if (first > 0 && second > first) {
      callout = {
        id: Number(parts[2].slice(0, first)),
        tone: NUM_TO_TONE[Number(parts[2].slice(first + 1, second))] || 'mist',
        text: parts[2].slice(second + 1)
      };
    }
  }

  return {
    t: n[0],
    stageIndex: n[1],
    status: NUM_TO_STATUS[n[2]] || 'playing',
    dropReason: parts[3] || '',
    dropTimer: n[3],
    elapsed: n[4],
    drops: n[5],
    catches: n[6],
    checkpointIndex: n[7],
    cameraX: n[8],
    cameraY: n[9],
    boatX: n[10],
    boatY: n[11],
    boatAngle: n[12],
    p1: {
      x: n[14],
      y: n[15],
      vx: n[16],
      vy: n[17],
      crouch: n[18],
      grounded: (flags & 1) !== 0,
      stride: n[19],
      facing: (flags & 32) !== 0 ? -1 : 1,
      hatBounce: n[20],
      panic: n[21],
      inWater: (flags & 2) !== 0
    },
    p2: {
      x: n[22],
      y: n[23],
      vx: n[24],
      vy: n[25],
      crouch: n[26],
      grounded: (flags & 4) !== 0,
      stride: n[27],
      facing: (flags & 64) !== 0 ? -1 : 1,
      hatBounce: n[28],
      panic: n[29],
      inWater: (flags & 8) !== 0
    },
    coffin: {
      x: n[30],
      y: n[31],
      angle: n[32],
      angularVel: 0,
      lidOpen: n[33],
      stress: n[34]
    },
    corpse: {
      inCoffin: (flags & 16) !== 0,
      slidePos: n[35],
      slideVel: 0,
      x: corpseX,
      y: corpseY,
      vx: 0,
      vy: 0,
      angle: n[38],
      angVel: 0,
      nodes
    },
    soundCue,
    callout
  };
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
