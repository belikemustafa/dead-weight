import { describe, expect, it } from 'vitest';
import {
  decodeInput,
  encodeInput,
  generateRoomCode,
  packSnapshot,
  parseInputMaskString,
  parseStageIndex,
  parseValidRoomCode,
  unpackSnapshot
} from '../../shared/protocol';
import { COFFIN_LENGTH, DeadWeightEngine } from './engine';
import { STAGES, sampleTerrainY, sampleWave } from './stages';

describe('protocol utilities', () => {
  it('encodes and decodes player input bitmasks losslessly', () => {
    const sample = { left: true, right: false, jump: true, crouch: true };
    const mask = encodeInput(sample);
    expect(decodeInput(mask)).toEqual(sample);
    expect(decodeInput(0)).toEqual({ left: false, right: false, jump: false, crouch: false });
    expect(decodeInput(Number.NaN)).toEqual({ left: false, right: false, jump: false, crouch: false });
  });

  it('validates stage indices and input masks strictly without NaN coercion', () => {
    expect(parseStageIndex(0)).toBe(0);
    expect(parseStageIndex(3)).toBe(3);
    expect(parseStageIndex(-1)).toBeNull();
    expect(parseStageIndex(4)).toBeNull();
    expect(parseStageIndex(Number.NaN)).toBeNull();
    expect(parseStageIndex(1.5)).toBeNull();
    expect(parseStageIndex('0')).toBeNull();

    expect(parseInputMaskString('0')).toBe(0);
    expect(parseInputMaskString('15')).toBe(15);
    expect(parseInputMaskString('16')).toBeNull();
    expect(parseInputMaskString('-1')).toBeNull();
    expect(parseInputMaskString('NaN')).toBeNull();
    expect(parseInputMaskString('01')).toBeNull();
  });

  it('generates and validates 4-character room codes', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(4);
      expect(parseValidRoomCode(code)).toBe(code);
      expect(parseValidRoomCode(code.toLowerCase())).toBe(code);
    }
    expect(parseValidRoomCode('1O0I')).toBeNull();
    expect(parseValidRoomCode('AB')).toBeNull();
  });

  it('packs and unpacks compact snapshots under 320 bytes and rejects poisoned frames', () => {
    const engine = new DeadWeightEngine(0);
    engine.step(1 / 60, { left: false, right: true, jump: false, crouch: false }, { left: false, right: true, jump: false, crouch: false });
    const snap = engine.toSnapshot();
    const wire = packSnapshot(snap);
    expect(wire.startsWith('S:')).toBe(true);
    expect(wire.length).toBeLessThan(320);

    const decoded = unpackSnapshot(wire);
    expect(decoded).not.toBeNull();
    expect(decoded?.stageIndex).toBe(0);
    expect(decoded?.corpse.nodes).toHaveLength(6);
    expect(Math.abs((decoded?.coffin.x ?? 0) - snap.coffin.x)).toBeLessThan(0.2);

    // Reject NaN / Infinity / oversized / invalid stageIndex / unknown sound cue
    expect(unpackSnapshot(wire.replace(',', ',NaN,'))).toBeNull();
    expect(unpackSnapshot('S:' + '0,'.repeat(50) + 'Infinity|||')).toBeNull();
    expect(unpackSnapshot('S:' + '0,'.repeat(1) + '99,' + '0,'.repeat(48) + '0|||')).toBeNull();
    expect(unpackSnapshot('S:' + 'x'.repeat(700))).toBeNull();
  });
});

describe('DeadWeightEngine physics', () => {
  it('keeps both pallbearers linked by the coffin span when walking in sync', () => {
    const engine = new DeadWeightEngine(0);
    const walk = { left: false, right: true, jump: false, crouch: false };
    const startX = engine.coffin.x;

    for (let i = 0; i < 90; i++) {
      engine.step(1 / 60, walk, walk);
    }

    expect(engine.coffin.x).toBeGreaterThan(startX + 120);
    const span = engine.p2.x - engine.p1.x;
    expect(span).toBeGreaterThanOrEqual(COFFIN_LENGTH * 0.75);
    expect(span).toBeLessThanOrEqual(COFFIN_LENGTH * 1.1);
    expect(engine.corpse.inCoffin).toBe(true);
  });

  it('tilts the coffin and slides the corpse when only one pallbearer crouches', () => {
    const engine = new DeadWeightEngine(0);
    const idle = { left: false, right: false, jump: false, crouch: false };
    const duck = { left: false, right: false, jump: false, crouch: true };

    for (let i = 0; i < 65; i++) {
      engine.step(1 / 60, idle, duck);
    }

    expect(engine.coffin.angle).toBeGreaterThan(0.18);
    expect(engine.corpse.slidePos).toBeGreaterThan(0.02);
  });

  it('has long multi-obstacle courses across all 4 stages with rocks, pits, and crouch overhangs', () => {
    const walk = { left: false, right: true, jump: false, crouch: false };
    for (let idx = 0; idx < STAGES.length; idx++) {
      const stage = STAGES[idx];
      expect(stage.length).toBeGreaterThanOrEqual(6500);
      expect(stage.checkpoints.length).toBeGreaterThanOrEqual(6);
      const engine = new DeadWeightEngine(idx);
      for (let i = 0; i < 60; i++) {
        engine.step(1 / 60, walk, walk);
      }
      const snap = engine.toSnapshot();
      expect(Number.isFinite(snap.coffin.x)).toBe(true);
      expect(Number.isFinite(snap.coffin.y)).toBe(true);
      expect(snap.corpse.nodes).toHaveLength(6);
    }
    expect(STAGES[0].hazards.some((h) => h.kind === 'rock')).toBe(true);
    expect(STAGES[0].hazards.some((h) => h.kind === 'branch' || h.kind === 'low_arch')).toBe(true);
    expect(STAGES[0].hazards.some((h) => h.kind === 'pit' || h.kind === 'manhole')).toBe(true);
  });

  it('samples terrain and ocean waves reliably', () => {
    expect(sampleTerrainY(STAGES[0], 160)?.y).toBe(420);
    expect(sampleTerrainY(STAGES[0], 1000)).toBeNull(); // Open manhole pit
    const wave = sampleWave(400, 1.5);
    expect(Number.isFinite(wave.y)).toBe(true);
    expect(Number.isFinite(wave.slope)).toBe(true);
  });
});
