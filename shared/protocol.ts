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

export const STAGE_COUNT = 4;
export const MAX_WS_MESSAGE_BYTES = 2048;
export const MAX_SNAPSHOT_WIRE_LEN = 600;
export const ALLOWED_SOUND_CUES = new Set([
  'jump',
  'step',
  'splash',
  'creak',
  'pop',
  'catch',
  'drop',
  'checkpoint',
  'victory',
  'emote'
]);

export function encodeInput(inp: PlayerInput): number {
  return (
    (inp.left ? INPUT_LEFT : 0) |
    (inp.right ? INPUT_RIGHT : 0) |
    (inp.jump ? INPUT_JUMP : 0) |
    (inp.crouch ? INPUT_CROUCH : 0)
  );
}

export function decodeInput(mask: number): PlayerInput {
  const safe = Number.isInteger(mask) ? mask & 15 : 0;
  return {
    left: (safe & INPUT_LEFT) !== 0,
    right: (safe & INPUT_RIGHT) !== 0,
    jump: (safe & INPUT_JUMP) !== 0,
    crouch: (safe & INPUT_CROUCH) !== 0
  };
}

export function parseStageIndex(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return null;
  if (raw < 0 || raw >= STAGE_COUNT) return null;
  return raw;
}

export function parseInputMaskString(raw: string): number | null {
  if (!/^(1[0-5]|[0-9])$/.test(raw)) return null;
  return Number(raw);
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

/** Public participant metadata (never contains authentication secrets). */
export interface RoomParticipant {
  playerId: string;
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
const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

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

  const sc = s.soundCue && ALLOWED_SOUND_CUES.has(s.soundCue.kind) ? `${s.soundCue.id}:${s.soundCue.kind}` : '';
  const co = s.callout
    ? `${s.callout.id}:${TONE_TO_NUM[s.callout.tone]}:${s.callout.text.replace(/\|/g, '').slice(0, 48)}`
    : '';
  const dr = s.dropReason ? s.dropReason.replace(/\|/g, '').slice(0, 64) : '';

  return `S:${nums.join(',')}|${sc}|${co}|${dr}`;
}

export function unpackSnapshot(raw: string): GameSnapshot | null {
  if (!raw.startsWith('S:') || raw.length > MAX_SNAPSHOT_WIRE_LEN) return null;
  const parts = raw.slice(2).split('|');
  if (parts.length !== 4) return null;
  const rawNums = parts[0].split(',');
  if (rawNums.length !== 51) return null;

  const n = new Array<number>(51);
  for (let i = 0; i < 51; i++) {
    if (rawNums[i].length === 0) return null;
    const val = Number(rawNums[i]);
    if (!Number.isFinite(val)) return null;
    n[i] = val;
  }

  const stageIndex = parseStageIndex(n[1]);
  if (stageIndex === null) return null;
  if (!Number.isInteger(n[2]) || n[2] < 0 || n[2] > 2) return null;

  const flags = n[13] | 0;
  const corpseX = clampNum(n[36], -500, 12000);
  const corpseY = clampNum(n[37], -1000, 2000);
  const nodes: RagdollNodeSnapshot[] = [];
  for (let i = 0; i < 6; i++) {
    nodes.push({
      x: corpseX + clampNum(n[39 + i * 2], -250, 250),
      y: corpseY + clampNum(n[40 + i * 2], -250, 250)
    });
  }

  let soundCue: GameSnapshot['soundCue'];
  if (parts[1]) {
    const sep = parts[1].indexOf(':');
    if (sep > 0) {
      const id = Number(parts[1].slice(0, sep));
      const kind = parts[1].slice(sep + 1);
      if (Number.isInteger(id) && id >= 0 && ALLOWED_SOUND_CUES.has(kind)) {
        soundCue = { id, kind };
      }
    }
  }

  let callout: GameSnapshot['callout'];
  if (parts[2]) {
    const first = parts[2].indexOf(':');
    const second = parts[2].indexOf(':', first + 1);
    if (first > 0 && second > first) {
      const id = Number(parts[2].slice(0, first));
      const toneIdx = Number(parts[2].slice(first + 1, second));
      const text = parts[2].slice(second + 1).slice(0, 48);
      if (Number.isInteger(id) && id >= 0 && Number.isInteger(toneIdx) && toneIdx >= 0 && toneIdx <= 2) {
        callout = {
          id,
          tone: NUM_TO_TONE[toneIdx],
          text
        };
      }
    }
  }

  return {
    t: Math.max(0, n[0]),
    stageIndex,
    status: NUM_TO_STATUS[n[2]],
    dropReason: parts[3].slice(0, 64),
    dropTimer: clampNum(n[3], 0, 10),
    elapsed: clampNum(n[4], 0, 36000),
    drops: clampNum(Math.trunc(n[5]), 0, 9999),
    catches: clampNum(Math.trunc(n[6]), 0, 9999),
    checkpointIndex: clampNum(Math.trunc(n[7]), 0, 32),
    cameraX: clampNum(n[8], -1000, 12000),
    cameraY: clampNum(n[9], -1000, 2000),
    boatX: clampNum(n[10], -500, 12000),
    boatY: clampNum(n[11], -1000, 2000),
    boatAngle: clampNum(n[12], -Math.PI, Math.PI),
    p1: {
      x: clampNum(n[14], -500, 12000),
      y: clampNum(n[15], -1000, 2000),
      vx: clampNum(n[16], -2000, 2000),
      vy: clampNum(n[17], -2000, 2000),
      crouch: clampNum(n[18], 0, 1),
      grounded: (flags & 1) !== 0,
      stride: n[19],
      facing: (flags & 32) !== 0 ? -1 : 1,
      hatBounce: clampNum(n[20], -30, 30),
      panic: clampNum(n[21], 0, 1),
      inWater: (flags & 2) !== 0
    },
    p2: {
      x: clampNum(n[22], -500, 12000),
      y: clampNum(n[23], -1000, 2000),
      vx: clampNum(n[24], -2000, 2000),
      vy: clampNum(n[25], -2000, 2000),
      crouch: clampNum(n[26], 0, 1),
      grounded: (flags & 4) !== 0,
      stride: n[27],
      facing: (flags & 64) !== 0 ? -1 : 1,
      hatBounce: clampNum(n[28], -30, 30),
      panic: clampNum(n[29], 0, 1),
      inWater: (flags & 8) !== 0
    },
    coffin: {
      x: clampNum(n[30], -500, 12000),
      y: clampNum(n[31], -1000, 2000),
      angle: clampNum(n[32], -Math.PI, Math.PI),
      angularVel: 0,
      lidOpen: clampNum(n[33], 0, 1.5),
      stress: clampNum(n[34], 0, 1.5)
    },
    corpse: {
      inCoffin: (flags & 16) !== 0,
      slidePos: clampNum(n[35], -2, 2),
      slideVel: 0,
      x: corpseX,
      y: corpseY,
      vx: 0,
      vy: 0,
      angle: clampNum(n[38], -1000, 1000),
      angVel: 0,
      nodes
    },
    soundCue,
    callout
  };
}

export type ClientMessage =
  | { type: 'join'; clientToken: string; name: string }
  | { type: 'select_stage'; stageIndex: number }
  | { type: 'swap_roles' }
  | { type: 'start_game'; stageIndex: number }
  | { type: 'return_lobby' }
  | { type: 'restart_stage' }
  | { type: 'emote'; text: string };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; slot: PlayerSlot; isHost: boolean; lobby: RoomLobbyState }
  | { type: 'lobby'; lobby: RoomLobbyState }
  | { type: 'game_started'; stageIndex: number }
  | { type: 'returned_lobby' }
  | { type: 'restarted_stage' }
  | { type: 'peer_input'; slot: PlayerSlot; mask: number }
  | { type: 'emote'; slot: PlayerSlot; text: string; id: number }
  | { type: 'error'; message: string };
