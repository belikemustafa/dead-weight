import { describe, expect, it } from 'vitest';
import { decodeInput, encodeInput, generateRoomCode, parseValidRoomCode } from '../../shared/protocol';
import { COFFIN_LENGTH, DeadWeightEngine } from './engine';
import { STAGES, sampleTerrainY, sampleWave } from './stages';

describe('protocol utilities', () => {
  it('encodes and decodes player input bitmasks losslessly', () => {
    const sample = { left: true, right: false, jump: true, crouch: true };
    const mask = encodeInput(sample);
    expect(decodeInput(mask)).toEqual(sample);
    expect(decodeInput(0)).toEqual({ left: false, right: false, jump: false, crouch: false });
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

    for (let i = 0; i < 45; i++) {
      engine.step(1 / 60, idle, duck);
    }

    expect(engine.coffin.angle).toBeGreaterThan(0.15);
    expect(engine.corpse.slidePos).toBeGreaterThan(0.05);
  });

  it('runs all 4 stages cleanly without NaN values', () => {
    const walk = { left: false, right: true, jump: false, crouch: false };
    for (let idx = 0; idx < STAGES.length; idx++) {
      const engine = new DeadWeightEngine(idx);
      for (let i = 0; i < 60; i++) {
        engine.step(1 / 60, walk, walk);
      }
      const snap = engine.toSnapshot();
      expect(Number.isFinite(snap.coffin.x)).toBe(true);
      expect(Number.isFinite(snap.coffin.y)).toBe(true);
      expect(snap.corpse.nodes).toHaveLength(6);
    }
  });

  it('samples terrain and ocean waves reliably', () => {
    expect(sampleTerrainY(STAGES[0], 160)?.y).toBe(420);
    expect(sampleTerrainY(STAGES[0], 1000)).toBeNull(); // Open manhole pit
    const wave = sampleWave(400, 1.5);
    expect(Number.isFinite(wave.y)).toBe(true);
    expect(Number.isFinite(wave.slope)).toBe(true);
  });
});
