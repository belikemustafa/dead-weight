import type { GameSnapshot, PlayerInput, RagdollNodeSnapshot } from '../../shared/protocol';
import { STAGES, sampleTerrainY, sampleWave, type StageDef } from './stages';

export const COFFIN_LENGTH = 148;
export const SHOULDER_STAND = 74;
export const SHOULDER_CROUCH = 42;
export const MAX_SAFE_ANGLE = 0.66; // ~38 deg (forgiving, fun, readable)

const DROP_EPITAPHS = [
  'A Grave Mistake!',
  'Rest in Pieces!',
  'Unscheduled Burial!',
  'Lord Pendelton Has Left the Casket!',
  'Dead on Arrival... Again!',
  'Dropped the Dead!'
];

export interface PallbearerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  crouch: number; // 0 = standing, 1 = full crouch
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  jumpHeldPrev: boolean;
  stride: number;
  facing: number;
  hatBounce: number;
  panic: number;
  inWater: boolean;
}

export interface VerletNode {
  x: number;
  y: number;
  ox: number;
  oy: number;
}

export class DeadWeightEngine {
  stage: StageDef;
  t = 0;
  status: 'playing' | 'dropped' | 'finished' = 'playing';
  dropReason = '';
  dropTimer = 0;
  elapsed = 0;
  drops = 0;
  catches = 0;
  checkpointIndex = 0;
  cameraX = 0;
  cameraY = 0;

  // Boat state (Stage 3)
  boatX = 180;
  boatY = 420;
  boatAngle = 0;
  boatVelX = 0;

  p1: PallbearerState;
  p2: PallbearerState;

  coffin = {
    x: 0,
    y: 0,
    angle: 0,
    prevAngle: 0,
    angularVel: 0,
    prevY: 0,
    vy: 0,
    prevVy: 0,
    lidOpen: 0,
    stress: 0
  };

  corpse = {
    inCoffin: true,
    slidePos: 0, // -1 (rear) to +1 (front)
    slideVel: 0,
    airGrace: 0,
    popCooldown: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    angVel: 0,
    nodes: [] as VerletNode[]
  };

  private cueId = 0;
  private calloutId = 0;
  lastSoundCue?: { id: number; kind: string };
  lastCallout?: { id: number; text: string; tone: 'gold' | 'red' | 'mist' };

  constructor(stageIndex = 0) {
    this.stage = STAGES[Math.max(0, Math.min(STAGES.length - 1, stageIndex))];
    this.p1 = this.createBlankPlayer();
    this.p2 = this.createBlankPlayer();
    this.resetStage(stageIndex);
  }

  private createBlankPlayer(): PallbearerState {
    return {
      x: 100,
      y: 420,
      vx: 0,
      vy: 0,
      crouch: 0,
      grounded: true,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      jumpHeldPrev: false,
      stride: 0,
      facing: 1,
      hatBounce: 0,
      panic: 0,
      inWater: false
    };
  }

  resetStage(stageIndex: number): void {
    this.stage = STAGES[Math.max(0, Math.min(STAGES.length - 1, stageIndex))];
    this.t = 0;
    this.elapsed = 0;
    this.drops = 0;
    this.catches = 0;
    this.checkpointIndex = 0;
    this.status = 'playing';
    this.dropReason = '';
    this.dropTimer = 0;
    this.respawnAtCheckpoint(false);
    this.emitCallout(this.stage.name.toUpperCase(), 'mist');
  }

  respawnAtCheckpoint(countAsDrop = false): void {
    if (countAsDrop) {
      this.drops += 1;
    }
    const cp = this.stage.checkpoints[this.checkpointIndex] || {
      x: this.stage.startX,
      y: 400
    };
    this.status = 'playing';
    this.dropReason = '';
    this.dropTimer = 0;

    if (this.stage.isBoat) {
      this.boatX = cp.x;
      const w = sampleWave(this.boatX, this.t);
      this.boatY = w.y - 12;
      this.boatAngle = Math.atan(w.slope) * 0.48;
      this.boatVelX = 0;
      const deckY = this.boatY - 22;
      this.p1 = { ...this.createBlankPlayer(), x: this.boatX - COFFIN_LENGTH * 0.5, y: deckY };
      this.p2 = { ...this.createBlankPlayer(), x: this.boatX + COFFIN_LENGTH * 0.5, y: deckY };
    } else {
      const x1 = cp.x - COFFIN_LENGTH * 0.5;
      const x2 = cp.x + COFFIN_LENGTH * 0.5;
      const g1 = sampleTerrainY(this.stage, x1)?.y ?? cp.y;
      const g2 = sampleTerrainY(this.stage, x2)?.y ?? cp.y;
      this.p1 = { ...this.createBlankPlayer(), x: x1, y: g1 };
      this.p2 = { ...this.createBlankPlayer(), x: x2, y: g2 };
    }

    this.updateCoffinTransform(1 / 60, true);
    this.resetCorpseInsideCoffin();
    this.cameraX = this.coffin.x - 350;
    this.cameraY = this.coffin.y - 245;
  }

  private resetCorpseInsideCoffin(): void {
    this.corpse.inCoffin = true;
    this.corpse.slidePos = 0;
    this.corpse.slideVel = 0;
    this.corpse.airGrace = 0;
    this.corpse.popCooldown = 0.7;
    this.corpse.x = this.coffin.x;
    this.corpse.y = this.coffin.y - 14;
    this.corpse.vx = 0;
    this.corpse.vy = 0;
    this.corpse.angle = this.coffin.angle;
    this.corpse.angVel = 0;
    this.syncRagdollToCoffin(true);
  }

  private emitSound(kind: string): void {
    this.cueId += 1;
    this.lastSoundCue = { id: this.cueId, kind };
  }

  private emitCallout(text: string, tone: 'gold' | 'red' | 'mist'): void {
    this.calloutId += 1;
    this.lastCallout = { id: this.calloutId, text, tone };
  }

  private shoulderHeight(p: PallbearerState): number {
    return SHOULDER_STAND - p.crouch * (SHOULDER_STAND - SHOULDER_CROUCH);
  }

  step(dt: number, in1: PlayerInput, in2: PlayerInput): void {
    const clampedDt = Math.min(dt, 1 / 30);
    this.t += clampedDt;

    if (this.status === 'finished') {
      this.updateRagdollOnly(clampedDt);
      return;
    }

    if (this.status === 'dropped') {
      this.dropTimer -= clampedDt;
      this.updateFreeCorpse(clampedDt, true);
      if (this.dropTimer <= 0) {
        this.respawnAtCheckpoint(false);
      }
      return;
    }

    this.elapsed += clampedDt;

    // 1. Update players (boat vs ground/skis)
    if (this.stage.isBoat) {
      this.stepBoatStage(clampedDt, in1, in2);
    } else {
      this.stepGroundPlayer(this.p1, in1, clampedDt);
      this.stepGroundPlayer(this.p2, in2, clampedDt);
      this.enforceCoffinLink(clampedDt);
      this.resolveGroundContacts(this.p1, this.p2);
      this.resolveGroundContacts(this.p2, this.p1);
    }

    // 2. Update coffin geometry & angular / vertical accelerations
    this.updateCoffinTransform(clampedDt, false);

    // 3. Check overhead hazards (low arches, gnarled branches, & stalactites)
    this.checkOverheadHazards();

    // 4. Update corpse sliding / launch / mid-air catch / drop!
    this.updateCorpse(clampedDt);

    // 5. Update panic expressions & creak warning
    const tiltAbs = Math.abs(this.coffin.angle);
    const danger = Math.min(
      1,
      Math.max(
        (tiltAbs - 0.24) / 0.38,
        Math.max(0, Math.abs(this.corpse.slidePos) - 0.25) * 1.15,
        this.corpse.inCoffin ? 0 : 1
      )
    );
    this.p1.panic += (danger - this.p1.panic) * Math.min(1, clampedDt * 8);
    this.p2.panic += (danger - this.p2.panic) * Math.min(1, clampedDt * 8);

    if (tiltAbs > 0.34 && this.corpse.inCoffin) {
      this.emitSound('creak');
    }

    // 6. Checkpoints & Finish line
    const midX = (this.p1.x + this.p2.x) * 0.5;
    for (let i = this.checkpointIndex + 1; i < this.stage.checkpoints.length; i++) {
      if (midX >= this.stage.checkpoints[i].x) {
        this.checkpointIndex = i;
        this.emitSound('checkpoint');
        this.emitCallout('LANTERN CHECKPOINT', 'gold');
      }
    }

    if (midX >= this.stage.finishX && this.corpse.inCoffin) {
      this.status = 'finished';
      this.emitSound('victory');
      this.emitCallout('LAID TO REST!', 'gold');
    }

    // 7. Smooth camera tracking (lead forward slightly so obstacles ahead are super readable!)
    const targetCamX = this.coffin.x - 320 + (this.p1.vx + this.p2.vx) * 0.2;
    const targetCamY = this.coffin.y - 245;
    this.cameraX += (targetCamX - this.cameraX) * Math.min(1, clampedDt * 6.5);
    this.cameraY += (targetCamY - this.cameraY) * Math.min(1, clampedDt * 5.2);
  }

  private stepGroundPlayer(p: PallbearerState, inp: PlayerInput, dt: number): void {
    const crouchTarget = inp.crouch ? 1 : 0;
    p.crouch += (crouchTarget - p.crouch) * Math.min(1, dt * 16);

    const waterFactor = p.inWater ? 0.78 : 1.0;
    const crouchFactor = p.crouch > 0.35 ? 0.82 : 1.0;
    const maxSpeed = this.stage.baseSpeed * waterFactor * crouchFactor;

    let targetVx = this.stage.autoGlideSpeed ?? 0;
    if (inp.right) {
      targetVx = this.stage.usesSkis ? maxSpeed * 1.15 : maxSpeed;
      p.facing = 1;
    } else if (inp.left) {
      targetVx = this.stage.usesSkis ? Math.max(-60, (this.stage.autoGlideSpeed ?? 0) - 130) : -maxSpeed * 0.85;
      p.facing = -1;
    }

    const accel = this.stage.usesSkis ? (p.grounded ? 5.2 : 3.0) : p.grounded ? 13.0 : 5.5;
    p.vx += (targetVx - p.vx) * Math.min(1, dt * accel);

    // Generous coyote time & jump input buffering so mobile taps always feel crisp!
    if (p.grounded) {
      p.coyoteTimer = 0.18;
    } else {
      p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    }

    const jumpJustPressed = inp.jump && !p.jumpHeldPrev;
    p.jumpHeldPrev = inp.jump;
    if (jumpJustPressed) {
      p.jumpBufferTimer = 0.15;
    } else {
      p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
    }

    if (p.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
      const jumpPower = this.stage.usesSkis ? -515 : p.inWater ? -490 : -520;
      p.vy = jumpPower;
      p.grounded = false;
      p.coyoteTimer = 0;
      p.jumpBufferTimer = 0;
      p.hatBounce = -10;
      this.emitSound('jump');
    }

    // Gravity
    p.vy += this.stage.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    if (p.x < 30) {
      p.x = 30;
      p.vx = Math.max(0, p.vx);
    }

    if (p.grounded && Math.abs(p.vx) > 18) {
      p.stride += Math.abs(p.vx) * dt * 0.085;
      if (!this.stage.usesSkis) {
        this.emitSound(p.inWater ? 'splash' : 'step');
      }
    }
    p.hatBounce += (0 - p.hatBounce) * Math.min(1, dt * 10);
  }

  private resolveGroundContacts(p: PallbearerState, partner: PallbearerState): void {
    const sample = sampleTerrainY(this.stage, p.x);

    p.inWater = Boolean(this.stage.waterLevel && p.y > this.stage.waterLevel);

    if (sample) {
      // Forgiving ledge-step tolerance (especially if partner is already standing safely on top!)
      const snapTol = p.grounded ? 30 : partner.grounded ? 26 : 18;
      if (p.y >= sample.y - 4 && p.y <= sample.y + snapTol && p.vy >= -50) {
        if (!p.grounded && p.vy > 200) {
          p.hatBounce = Math.min(8, p.vy * 0.014);
        }
        p.y = sample.y;
        if (this.stage.usesSkis && sample.kind === 'ramp' && p.vx > 80) {
          p.vy = Math.min(p.vy, sample.slope * p.vx - 40);
        } else {
          p.vy = 0;
        }
        p.grounded = true;
      } else if (p.y < sample.y - 6) {
        p.grounded = false;
      } else if (p.y > sample.y + snapTol && p.y < sample.y + 52 && partner.grounded && partner.y <= sample.y + 10) {
        // Co-op partner pull-up assist! Helps hoist a slightly late partner up onto the pit lip!
        p.y += (sample.y - p.y) * 0.32;
        p.vy = Math.min(p.vy, -80);
      }
    } else {
      p.grounded = false;
    }

    // Check ground obstacles: rocks (boulders!), tombstones, and spikes
    for (const h of this.stage.hazards) {
      if (h.kind === 'rock') {
        const rockTop = h.y - h.h;
        const left = h.x + 4;
        const right = h.x + h.w - 4;
        if (p.x > left && p.x < right && p.y > rockTop) {
          // If landing on top of the boulder -> can stand/hop off it cleanly!
          if (p.y <= rockTop + 18 && p.vy >= -20) {
            p.y = rockTop;
            p.vy = 0;
            p.grounded = true;
          } else {
            // Walked straight into the boulder -> gentle bump back & tiny hop cue!
            const rockCenter = h.x + h.w * 0.5;
            if (p.x < rockCenter) {
              p.x = left;
              p.vx = Math.min(0, p.vx);
            } else {
              p.x = right;
              p.vx = Math.max(0, p.vx);
            }
            p.hatBounce = 5;
          }
        }
      } else if (h.kind === 'tombstone' || h.kind === 'spikes') {
        const hitX = p.x > h.x + 10 && p.x < h.x + h.w - 10;
        const hitY = p.y > h.y - h.h + 18 && p.y < h.y + 22;
        if (hitX && hitY) {
          // Bounce upward over the obstacle and wobble/pop the corpse gently (catchable!)
          p.vy = -340;
          p.vx *= 0.65;
          p.grounded = false;
          if (this.corpse.inCoffin && this.corpse.popCooldown <= 0) {
            this.popCorpseFromCoffin((this.p1.vx + this.p2.vx) * 0.5, -280);
            this.emitCallout('OOPS! CATCH HIM!', 'gold');
          }
        }
      }
    }

    // Fell deep into a pit or open grave
    if (p.y > 760) {
      this.triggerDrop('Pallbearer Fell Into a Grave!');
    }
  }

  private enforceCoffinLink(dt: number): void {
    const dx = this.p2.x - this.p1.x;
    const minDist = COFFIN_LENGTH * 0.78;
    const maxDist = COFFIN_LENGTH * 1.06;

    if (dx < minDist) {
      const corr = (minDist - dx) * 0.5;
      this.p1.x -= corr;
      this.p2.x += corr;
      const avgVx = (this.p1.vx + this.p2.vx) * 0.5;
      this.p1.vx += (avgVx - this.p1.vx) * Math.min(1, dt * 12);
      this.p2.vx += (avgVx - this.p2.vx) * Math.min(1, dt * 12);
    } else if (dx > maxDist) {
      const corr = (dx - maxDist) * 0.5;
      this.p1.x += corr;
      this.p2.x -= corr;
      const avgVx = (this.p1.vx + this.p2.vx) * 0.5;
      this.p1.vx += (avgVx - this.p1.vx) * Math.min(1, dt * 14);
      this.p2.vx += (avgVx - this.p2.vx) * Math.min(1, dt * 14);
    }

    // Vertical tether (also acts as a gentle rescue rope if one player slips into a pit!)
    const s1 = this.p1.y - this.shoulderHeight(this.p1);
    const s2 = this.p2.y - this.shoulderHeight(this.p2);
    const dy = s2 - s1;
    const maxVert = COFFIN_LENGTH * 0.68;
    if (Math.abs(dy) > maxVert) {
      const excess = (Math.abs(dy) - maxVert) * Math.sign(dy) * 0.5;
      if (this.p1.grounded && !this.p2.grounded) {
        this.p2.y -= excess * 1.4;
        this.p2.vy = Math.min(this.p2.vy, 40);
      } else if (this.p2.grounded && !this.p1.grounded) {
        this.p1.y += excess * 1.4;
        this.p1.vy = Math.min(this.p1.vy, 40);
      } else {
        this.p1.y += excess;
        this.p2.y -= excess;
      }
    }
  }

  private stepBoatStage(dt: number, in1: PlayerInput, in2: PlayerInput): void {
    const bothRight = in1.right && in2.right;
    const bothLeft = in1.left && in2.left;
    const targetBoatSpeed = bothRight ? 175 : bothLeft ? 68 : 126;
    this.boatVelX += (targetBoatSpeed - this.boatVelX) * Math.min(1, dt * 3.5);
    this.boatX += this.boatVelX * dt;

    const sternW = sampleWave(this.boatX - 95, this.t);
    const bowW = sampleWave(this.boatX + 95, this.t);
    const waveCenterY = (sternW.y + bowW.y) * 0.5;
    const targetAngle = Math.atan2(bowW.y - sternW.y, 190) * 0.72;

    const dockBlend = Math.max(0, Math.min(1, (this.boatX - 6140) / 220));
    const finalY = waveCenterY * (1 - dockBlend) + 412 * dockBlend;
    const finalAngle = targetAngle * (1 - dockBlend);

    const prevBoatY = this.boatY;
    this.boatY += (finalY - this.boatY) * Math.min(1, dt * 8);
    this.boatAngle += (finalAngle - this.boatAngle) * Math.min(1, dt * 6.5);
    const boatVy = (this.boatY - prevBoatY) / Math.max(dt, 0.001);

    const deckOffsets = [-COFFIN_LENGTH * 0.48, COFFIN_LENGTH * 0.48];
    const players = [this.p1, this.p2];
    const inputs = [in1, in2];

    for (let i = 0; i < 2; i++) {
      const p = players[i];
      const inp = inputs[i];
      const crouchTarget = inp.crouch ? 1 : 0;
      p.crouch += (crouchTarget - p.crouch) * Math.min(1, dt * 15);

      const deckShift = (inp.right ? 16 : 0) - (inp.left ? 16 : 0);
      const localX = deckOffsets[i] + deckShift;
      const deckWorldX = this.boatX + Math.cos(this.boatAngle) * localX;
      const deckWorldY = this.boatY - 22 + Math.sin(this.boatAngle) * localX;

      p.x += (deckWorldX - p.x) * Math.min(1, dt * 12);
      p.vx = this.boatVelX;
      p.facing = 1;

      if (p.grounded) {
        p.coyoteTimer = 0.14;
      } else {
        p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
      }

      const jumpPressed = inp.jump && !p.jumpHeldPrev;
      p.jumpHeldPrev = inp.jump;
      if (jumpPressed) p.jumpBufferTimer = 0.14;
      else p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);

      if (p.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
        p.vy = -440 + Math.min(0, boatVy * 0.35);
        p.grounded = false;
        p.coyoteTimer = 0;
        p.jumpBufferTimer = 0;
        p.hatBounce = -9;
        this.emitSound('jump');
      }

      p.vy += this.stage.gravity * dt;
      p.y += p.vy * dt;

      if (p.y >= deckWorldY && p.vy >= boatVy - 40) {
        p.y = deckWorldY;
        p.vy = boatVy;
        p.grounded = true;
      } else if (p.y < deckWorldY - 4) {
        p.grounded = false;
      }

      p.hatBounce += (0 - p.hatBounce) * Math.min(1, dt * 10);
    }

    // Swinging sea lanterns / booms (duck underneath!)
    for (const h of this.stage.hazards) {
      if (h.kind === 'buoy') {
        const hitX = Math.abs(this.coffin.x - (h.x + h.w * 0.5)) < 56;
        const coffinTop = this.coffin.y - 16;
        const hitY = coffinTop < h.y + h.h && this.coffin.y + 8 > h.y;
        if (hitX && hitY && this.corpse.inCoffin && this.corpse.popCooldown <= 0) {
          this.popCorpseFromCoffin(this.boatVelX * 0.95, -310);
          this.emitCallout('DUCK! CATCH HIM!', 'gold');
        }
      }
    }
  }

  private checkOverheadHazards(): void {
    for (const h of this.stage.hazards) {
      if (h.kind !== 'stalactite' && h.kind !== 'low_arch' && h.kind !== 'branch') continue;
      const coffinLeft = this.coffin.x - 52;
      const coffinRight = this.coffin.x + 52;
      // Coffin top rim: standing = groundY - 90, full crouch = groundY - 58
      const coffinTop = this.coffin.y - 16;
      const overlapsX = coffinRight > h.x + 6 && coffinLeft < h.x + h.w - 6;
      const overlapsY = coffinTop < h.y + h.h && this.coffin.y + 12 > h.y;
      if (overlapsX && overlapsY) {
        if (this.corpse.inCoffin && this.corpse.popCooldown <= 0) {
          // Gentle comedic bonk! Pops Lord Pendelton straight up so they can catch him or nudges back
          const avgVx = (this.p1.vx + this.p2.vx) * 0.5;
          this.popCorpseFromCoffin(avgVx * 0.55 - 35, -240);
          this.emitCallout('DUCK ▼ LOW OVERHANG!', 'red');
        }
      }
    }
  }

  private updateCoffinTransform(dt: number, snap: boolean): void {
    const g1x = this.p1.x;
    const g1y = this.p1.y - this.shoulderHeight(this.p1);
    const g2x = this.p2.x;
    const g2y = this.p2.y - this.shoulderHeight(this.p2);

    const cx = (g1x + g2x) * 0.5;
    const cy = (g1y + g2y) * 0.5;
    const angle = Math.atan2(g2y - g1y, Math.max(24, g2x - g1x));

    if (snap) {
      this.coffin.x = cx;
      this.coffin.y = cy;
      this.coffin.prevY = cy;
      this.coffin.vy = 0;
      this.coffin.prevVy = 0;
      this.coffin.angle = angle;
      this.coffin.prevAngle = angle;
      this.coffin.angularVel = 0;
      this.coffin.lidOpen = 0;
      this.coffin.stress = 0;
      return;
    }

    this.coffin.prevY = this.coffin.y;
    this.coffin.prevVy = this.coffin.vy;
    this.coffin.prevAngle = this.coffin.angle;

    this.coffin.x = cx;
    this.coffin.y = cy;
    this.coffin.vy = (cy - this.coffin.prevY) / Math.max(dt, 0.001);
    this.coffin.angle = angle;
    this.coffin.angularVel = (angle - this.coffin.prevAngle) / Math.max(dt, 0.001);

    const stressTarget = Math.min(1, Math.abs(angle) / MAX_SAFE_ANGLE);
    this.coffin.stress += (stressTarget - this.coffin.stress) * Math.min(1, dt * 10);

    const lidTarget = this.corpse.inCoffin
      ? Math.min(0.6, Math.abs(this.corpse.slidePos) * 0.55 + this.coffin.stress * 0.3)
      : 0.95;
    this.coffin.lidOpen += (lidTarget - this.coffin.lidOpen) * Math.min(1, dt * 8);
  }

  private popCorpseFromCoffin(vx: number, vy: number): void {
    this.corpse.inCoffin = false;
    this.corpse.airGrace = 0.24;
    this.corpse.popCooldown = 0.85;
    const cos = Math.cos(this.coffin.angle);
    const sin = Math.sin(this.coffin.angle);
    const offset = this.corpse.slidePos * (COFFIN_LENGTH * 0.34);
    this.corpse.x = this.coffin.x + cos * offset + sin * 20;
    this.corpse.y = this.coffin.y + sin * offset - cos * 20;
    this.corpse.vx = vx;
    this.corpse.vy = vy;
    this.corpse.angle = this.coffin.angle;
    this.corpse.angVel = (Math.random() - 0.5) * 4.5 + this.coffin.angularVel * 1.1;
    this.syncRagdollToFreeCorpse(true);
    this.emitSound('pop');
  }

  private updateCorpse(dt: number): void {
    this.corpse.popCooldown = Math.max(0, this.corpse.popCooldown - dt);

    if (this.corpse.inCoffin) {
      const sinA = Math.sin(this.coffin.angle);
      const absA = Math.abs(this.coffin.angle);

      // Generous deadzone (~9.5°) so normal hills & minor timing differences feel great,
      // while sustained tilts still slide Lord Pendelton visibly!
      const deadzone = 0.165;
      const effectiveSin =
        absA > deadzone ? Math.sign(sinA) * (Math.abs(sinA) - Math.sin(deadzone)) : 0;

      // Gentle self-centering cradle when nearly flat
      const cradleForce = absA < deadzone ? -this.corpse.slidePos * 2.2 : -this.corpse.slidePos * 0.45;
      const slideAccel = effectiveSin * 7.2 + cradleForce;
      this.corpse.slideVel += slideAccel * dt;

      const damping = absA < 0.25 ? 4.4 : 2.1;
      this.corpse.slideVel *= Math.max(0, 1 - damping * dt);
      this.corpse.slidePos += this.corpse.slideVel * dt;

      // Soft wooden rim resistance near ends (gives fair warning time before spilling out!)
      if (Math.abs(this.corpse.slidePos) > 0.88 && absA < 0.32) {
        this.corpse.slideVel *= 0.72;
      }

      // Only genuinely huge jolts pop him out (prevents accidental drops on normal landings)
      const vertAccel = (this.coffin.vy - this.coffin.prevVy) / Math.max(dt, 0.001);
      if (vertAccel > 9200 && this.corpse.popCooldown <= 0) {
        const avgVx = (this.p1.vx + this.p2.vx) * 0.5;
        this.popCorpseFromCoffin(avgVx * 0.96, -300);
        this.emitCallout('WHOA! CATCH HIM!', 'gold');
        return;
      }

      // Spilled all the way past the rim!
      if (Math.abs(this.corpse.slidePos) > 1.12) {
        const dir = Math.sign(this.corpse.slidePos);
        const avgVx = (this.p1.vx + this.p2.vx) * 0.5;
        this.popCorpseFromCoffin(
          avgVx * 0.72 + dir * Math.cos(this.coffin.angle) * 125,
          -170 + dir * Math.sin(this.coffin.angle) * 110
        );
        return;
      }

      const cos = Math.cos(this.coffin.angle);
      const sin = Math.sin(this.coffin.angle);
      const offset = this.corpse.slidePos * (COFFIN_LENGTH * 0.34);
      this.corpse.x = this.coffin.x + cos * offset + sin * 14;
      this.corpse.y = this.coffin.y + sin * offset - cos * 14;
      this.corpse.angle = this.coffin.angle;
      this.syncRagdollToCoffin(false);
    } else {
      this.updateFreeCorpse(dt, false);
    }
  }

  private updateFreeCorpse(dt: number, alreadyDropped: boolean): void {
    this.corpse.airGrace = Math.max(0, this.corpse.airGrace - dt);
    // Slightly floatier airborne corpse gravity makes mid-air catches super fun & pullable!
    this.corpse.vy += this.stage.gravity * 0.72 * dt;
    this.corpse.x += this.corpse.vx * dt;
    this.corpse.y += this.corpse.vy * dt;
    this.corpse.angle += this.corpse.angVel * dt;
    this.corpse.angVel *= Math.max(0, 1 - 1.2 * dt);

    let groundY: number | null = null;
    if (this.stage.isBoat) {
      groundY = sampleWave(this.corpse.x, this.t).y + 12;
    } else {
      groundY = sampleTerrainY(this.stage, this.corpse.x)?.y ?? 700;
    }

    if (groundY !== null && this.corpse.y > groundY - 8) {
      this.corpse.y = groundY - 8;
      this.corpse.vy = -Math.abs(this.corpse.vy) * 0.32;
      this.corpse.vx *= 0.65;
      this.corpse.angVel *= 0.5;
      if (!alreadyDropped) {
        this.triggerDrop();
      }
    }

    this.syncRagdollToFreeCorpse(false);

    if (alreadyDropped) return;

    // Generous mid-air catch window!
    if (this.corpse.airGrace <= 0 && this.corpse.vy > -60) {
      const dx = this.corpse.x - this.coffin.x;
      const dy = this.corpse.y - this.coffin.y;
      const cos = Math.cos(-this.coffin.angle);
      const sin = Math.sin(-this.coffin.angle);
      const localX = dx * cos - dy * sin;
      const localY = dx * sin + dy * cos;

      if (
        Math.abs(localX) < COFFIN_LENGTH * 0.62 &&
        localY > -52 &&
        localY < 34 &&
        Math.abs(this.coffin.angle) < 0.82
      ) {
        this.corpse.inCoffin = true;
        this.corpse.slidePos = Math.max(-0.5, Math.min(0.5, localX / (COFFIN_LENGTH * 0.36)));
        this.corpse.slideVel = 0;
        this.corpse.popCooldown = 0.65;
        this.catches += 1;
        this.emitSound('catch');
        this.emitCallout('MIRACULOUS CATCH!', 'gold');
      }
    }

    if (this.corpse.y > 720) {
      this.triggerDrop();
    }
  }

  private triggerDrop(customReason?: string): void {
    if (this.status !== 'playing') return;
    this.status = 'dropped';
    this.drops += 1;
    this.dropTimer = 1.2;
    this.dropReason = customReason || DROP_EPITAPHS[(this.drops - 1) % DROP_EPITAPHS.length];
    this.emitSound('drop');
    this.emitCallout(this.dropReason.toUpperCase(), 'red');
  }

  private syncRagdollToCoffin(snap: boolean): void {
    const cos = Math.cos(this.coffin.angle);
    const sin = Math.sin(this.coffin.angle);
    const nx = sin;
    const ny = -cos;
    const wobble = Math.sin(this.t * 5.2) * 2.5 + this.corpse.slideVel * 6;

    const targets: RagdollNodeSnapshot[] = [
      {
        x: this.corpse.x - cos * 34 + nx * (18 + Math.abs(this.corpse.slidePos) * 8),
        y: this.corpse.y - sin * 34 + ny * (18 + Math.abs(this.corpse.slidePos) * 8)
      },
      { x: this.corpse.x - cos * 12 + nx * 10, y: this.corpse.y - sin * 12 + ny * 10 },
      { x: this.corpse.x + cos * 12 + nx * 8, y: this.corpse.y + sin * 12 + ny * 8 },
      {
        x: this.corpse.x + cos * 38 + nx * (14 + wobble * 0.4),
        y: this.corpse.y + sin * 38 + ny * (14 + wobble * 0.4)
      },
      {
        x: this.corpse.x - cos * 4 + nx * (19 + wobble * 0.5),
        y: this.corpse.y - sin * 4 + ny * (19 + wobble * 0.5)
      },
      {
        x: this.corpse.x + cos * 22 + nx * (16 - wobble * 0.4),
        y: this.corpse.y + sin * 22 + ny * (16 - wobble * 0.4)
      }
    ];

    if (snap || this.corpse.nodes.length !== 6) {
      this.corpse.nodes = targets.map((pt) => ({ x: pt.x, y: pt.y, ox: pt.x, oy: pt.y }));
      return;
    }

    for (let i = 0; i < 6; i++) {
      const n = this.corpse.nodes[i];
      const follow = i === 0 || i === 3 ? 0.24 : 0.36;
      n.ox = n.x;
      n.oy = n.y;
      n.x += (targets[i].x - n.x) * follow;
      n.y += (targets[i].y - n.y) * follow;
    }
  }

  private syncRagdollToFreeCorpse(snap: boolean): void {
    const cos = Math.cos(this.corpse.angle);
    const sin = Math.sin(this.corpse.angle);
    const flail = Math.sin(this.t * 15) * 14;
    const targets: RagdollNodeSnapshot[] = [
      { x: this.corpse.x - cos * 34, y: this.corpse.y - sin * 34 },
      { x: this.corpse.x - cos * 10, y: this.corpse.y - sin * 10 },
      { x: this.corpse.x + cos * 12, y: this.corpse.y + sin * 12 },
      { x: this.corpse.x + cos * 38 + sin * flail, y: this.corpse.y + sin * 38 - cos * flail },
      {
        x: this.corpse.x - cos * 8 - sin * (18 + flail),
        y: this.corpse.y - sin * 8 + cos * (18 + flail)
      },
      {
        x: this.corpse.x + cos * 16 + sin * (18 - flail),
        y: this.corpse.y + sin * 16 - cos * (18 - flail)
      }
    ];

    if (snap || this.corpse.nodes.length !== 6) {
      this.corpse.nodes = targets.map((pt) => ({ x: pt.x, y: pt.y, ox: pt.x, oy: pt.y }));
      return;
    }
    for (let i = 0; i < 6; i++) {
      const n = this.corpse.nodes[i];
      n.ox = n.x;
      n.oy = n.y;
      n.x += (targets[i].x - n.x) * 0.45;
      n.y += (targets[i].y - n.y) * 0.45;
    }
  }

  private updateRagdollOnly(dt: number): void {
    this.t += dt * 0.25;
    this.syncRagdollToCoffin(false);
  }

  toSnapshot(): GameSnapshot {
    return {
      t: this.t,
      stageIndex: this.stage.index,
      status: this.status,
      dropReason: this.dropReason,
      dropTimer: this.dropTimer,
      elapsed: this.elapsed,
      drops: this.drops,
      catches: this.catches,
      checkpointIndex: this.checkpointIndex,
      cameraX: this.cameraX,
      cameraY: this.cameraY,
      boatX: this.boatX,
      boatY: this.boatY,
      boatAngle: this.boatAngle,
      p1: {
        x: this.p1.x,
        y: this.p1.y,
        vx: this.p1.vx,
        vy: this.p1.vy,
        crouch: this.p1.crouch,
        grounded: this.p1.grounded,
        stride: this.p1.stride,
        facing: this.p1.facing,
        hatBounce: this.p1.hatBounce,
        panic: this.p1.panic,
        inWater: this.p1.inWater
      },
      p2: {
        x: this.p2.x,
        y: this.p2.y,
        vx: this.p2.vx,
        vy: this.p2.vy,
        crouch: this.p2.crouch,
        grounded: this.p2.grounded,
        stride: this.p2.stride,
        facing: this.p2.facing,
        hatBounce: this.p2.hatBounce,
        panic: this.p2.panic,
        inWater: this.p2.inWater
      },
      coffin: {
        x: this.coffin.x,
        y: this.coffin.y,
        angle: this.coffin.angle,
        angularVel: this.coffin.angularVel,
        lidOpen: this.coffin.lidOpen,
        stress: this.coffin.stress
      },
      corpse: {
        inCoffin: this.corpse.inCoffin,
        slidePos: this.corpse.slidePos,
        slideVel: this.corpse.slideVel,
        x: this.corpse.x,
        y: this.corpse.y,
        vx: this.corpse.vx,
        vy: this.corpse.vy,
        angle: this.corpse.angle,
        angVel: this.corpse.angVel,
        nodes: this.corpse.nodes.map((n) => ({ x: n.x, y: n.y }))
      },
      soundCue: this.lastSoundCue,
      callout: this.lastCallout
    };
  }
}

export function lerpSnapshot(a: GameSnapshot, b: GameSnapshot, alpha: number): GameSnapshot {
  const k = Math.max(0, Math.min(1, alpha));
  const mix = (u: number, v: number) => u + (v - u) * k;
  return {
    ...b,
    cameraX: mix(a.cameraX, b.cameraX),
    cameraY: mix(a.cameraY, b.cameraY),
    boatX: mix(a.boatX, b.boatX),
    boatY: mix(a.boatY, b.boatY),
    boatAngle: mix(a.boatAngle, b.boatAngle),
    p1: {
      ...b.p1,
      x: mix(a.p1.x, b.p1.x),
      y: mix(a.p1.y, b.p1.y),
      crouch: mix(a.p1.crouch, b.p1.crouch),
      stride: mix(a.p1.stride, b.p1.stride),
      hatBounce: mix(a.p1.hatBounce, b.p1.hatBounce),
      panic: mix(a.p1.panic, b.p1.panic)
    },
    p2: {
      ...b.p2,
      x: mix(a.p2.x, b.p2.x),
      y: mix(a.p2.y, b.p2.y),
      crouch: mix(a.p2.crouch, b.p2.crouch),
      stride: mix(a.p2.stride, b.p2.stride),
      hatBounce: mix(a.p2.hatBounce, b.p2.hatBounce),
      panic: mix(a.p2.panic, b.p2.panic)
    },
    coffin: {
      ...b.coffin,
      x: mix(a.coffin.x, b.coffin.x),
      y: mix(a.coffin.y, b.coffin.y),
      angle: mix(a.coffin.angle, b.coffin.angle),
      lidOpen: mix(a.coffin.lidOpen, b.coffin.lidOpen),
      stress: mix(a.coffin.stress, b.coffin.stress)
    },
    corpse: {
      ...b.corpse,
      x: mix(a.corpse.x, b.corpse.x),
      y: mix(a.corpse.y, b.corpse.y),
      angle: mix(a.corpse.angle, b.corpse.angle),
      slidePos: mix(a.corpse.slidePos, b.corpse.slidePos),
      nodes:
        a.corpse.nodes.length === b.corpse.nodes.length
          ? b.corpse.nodes.map((n, i) => ({
              x: mix(a.corpse.nodes[i].x, n.x),
              y: mix(a.corpse.nodes[i].y, n.y)
            }))
          : b.corpse.nodes
    }
  };
}
