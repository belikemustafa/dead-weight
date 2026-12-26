import type { GameSnapshot, PlayerSlot } from '../../shared/protocol';
import { COFFIN_LENGTH, SHOULDER_CROUCH, SHOULDER_STAND } from './engine';
import { STAGES, sampleWave, type PropItem, type StageDef } from './stages';

export interface ActiveEmote {
  slot: PlayerSlot;
  text: string;
  expiresAt: number;
}

export interface RenderOptions {
  highlightSlot?: PlayerSlot | null;
  emotes?: ActiveEmote[];
  nowMs?: number;
}

const BIOME_PALETTES = {
  village: {
    skyTop: '#242d2f',
    skyMid: '#3d4a49',
    skyBot: '#56625d',
    moon: '#e8dfc4',
    hillFar: '#273131',
    hillNear: '#1e2626',
    groundFill: '#3b3732',
    groundTop: '#5e584e',
    ink: '#121110'
  },
  snow: {
    skyTop: '#2a363c',
    skyMid: '#4c5b61',
    skyBot: '#738184',
    moon: '#f1ecd9',
    hillFar: '#39464b',
    hillNear: '#2d393d',
    groundFill: '#cfd7d4',
    groundTop: '#edf2ef',
    ink: '#15191b'
  },
  sea: {
    skyTop: '#182128',
    skyMid: '#2d3d46',
    skyBot: '#46585e',
    moon: '#eee4c8',
    hillFar: '#1b2830',
    hillNear: '#132028',
    groundFill: '#2c2925',
    groundTop: '#4c463e',
    ink: '#0d1114'
  },
  crypt: {
    skyTop: '#12181c',
    skyMid: '#1d272c',
    skyBot: '#27343a',
    moon: '#b7c7c9',
    hillFar: '#161f24',
    hillNear: '#10181c',
    groundFill: '#33312d',
    groundTop: '#524e45',
    ink: '#0c0e10'
  }
} as const;

export function renderGame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snap: GameSnapshot,
  opts: RenderOptions = {}
): void {
  const stage = STAGES[snap.stageIndex] || STAGES[0];
  const pal = BIOME_PALETTES[stage.biome];

  // Virtual camera framing scaled to fit any aspect ratio cleanly (landscape phone or desktop!)
  const viewW = 920;
  const viewH = 520;
  const scale = Math.max(width / viewW, height / viewH);
  const drawW = width / scale;
  const drawH = height / scale;

  ctx.save();
  ctx.scale(scale, scale);

  // 1. Sky backdrop
  const skyGrad = ctx.createLinearGradient(0, 0, 0, drawH);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(0.55, pal.skyMid);
  skyGrad.addColorStop(1, pal.skyBot);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, drawW, drawH);

  // 2. Moon / cavern ceiling texture
  if (stage.biome === 'crypt') {
    drawCryptBackdrop(ctx, drawW, drawH, snap.cameraX);
  } else {
    drawMoonAndParallax(ctx, drawW, drawH, snap.cameraX, snap.t, stage, pal);
  }

  // Camera world transform (centered nicely inside drawW x drawH)
  const camOffsetX = (drawW - viewW) * 0.5;
  const camOffsetY = (drawH - viewH) * 0.5;
  ctx.save();
  ctx.translate(camOffsetX - snap.cameraX, camOffsetY - snap.cameraY);

  // 3. Background props (towers, houses, trees, villagers, signs, mausoleum)
  const drama = Math.max(snap.p1.panic, snap.p2.panic, snap.corpse.inCoffin ? 0 : 1);
  for (const prop of stage.props) {
    if (prop.x < snap.cameraX - 350 || prop.x > snap.cameraX + viewW + 400) continue;
    drawProp(ctx, prop, snap.t, drama, stage, pal.ink);
  }

  // 4. Lantern Checkpoints
  stage.checkpoints.forEach((cp, idx) => {
    if (idx === 0) return;
    if (cp.x < snap.cameraX - 150 || cp.x > snap.cameraX + viewW + 150) return;
    drawLanternCheckpoint(ctx, cp.x, cp.y, idx <= snap.checkpointIndex, snap.t);
  });

  // 5. Terrain or Stormy Sea + Steamboat
  if (stage.isBoat) {
    drawTerrain(ctx, stage, pal);
    drawSeaBackWave(ctx, snap.cameraX - 200, snap.cameraX + viewW + 300, snap.t);
    drawSteamboat(ctx, snap.boatX, snap.boatY, snap.boatAngle, snap.t);
  } else {
    drawTerrain(ctx, stage, pal);
  }

  // 6. Hazards (manholes, spikes, tombstones, stalactites, low arches, buoys)
  drawHazards(ctx, stage, snap.cameraX, viewW, snap.t);

  // 7. Pallbearers (drawn behind/around coffin)
  const g1 = {
    x: snap.p1.x,
    y: snap.p1.y - (SHOULDER_STAND - snap.p1.crouch * (SHOULDER_STAND - SHOULDER_CROUCH))
  };
  const g2 = {
    x: snap.p2.x,
    y: snap.p2.y - (SHOULDER_STAND - snap.p2.crouch * (SHOULDER_STAND - SHOULDER_CROUCH))
  };

  drawPallbearer(ctx, snap.p1, g1, 'p1', stage, opts.highlightSlot === 'p1', snap.t);
  drawPallbearer(ctx, snap.p2, g2, 'p2', stage, opts.highlightSlot === 'p2', snap.t);

  // 8. Corpse + Ornate Coffin (layering so corpse peeks out naturally)
  drawCoffinBack(ctx, snap.coffin, pal.ink);
  drawCorpse(ctx, snap.corpse, snap.coffin, snap.t, pal.ink);
  drawCoffinFront(ctx, snap.coffin, pal.ink);

  // 9. Mid-air catch guide when corpse is airborne!
  if (!snap.corpse.inCoffin && snap.status === 'playing') {
    drawCatchGuide(ctx, snap.corpse, snap.coffin, snap.t);
  }

  // 10. Foreground water (Crypt or Sea front wave!)
  if (stage.isBoat) {
    drawSeaFrontWave(ctx, snap.cameraX - 200, snap.cameraX + viewW + 300, snap.t);
  } else if (stage.waterLevel) {
    drawCryptWater(ctx, snap.cameraX - 200, snap.cameraX + viewW + 300, stage.waterLevel, snap.t);
  }

  // 11. Emote speech bubbles above pallbearers
  const nowMs = opts.nowMs ?? Date.now();
  if (opts.emotes) {
    for (const em of opts.emotes) {
      if (em.expiresAt <= nowMs) continue;
      const p = em.slot === 'p1' ? snap.p1 : snap.p2;
      drawEmoteBubble(ctx, p.x, p.y - 122, em.text, em.slot === 'p1' ? '#c84b4b' : '#d7a84f');
    }
  }

  ctx.restore();

  // 12. Weather particles (snowflakes, rain/spray, drifting mist)
  drawWeather(ctx, drawW, drawH, snap.cameraX, snap.t, stage);

  // 13. Storybook gothic vignette
  const vig = ctx.createRadialGradient(
    drawW * 0.5,
    drawH * 0.48,
    drawH * 0.35,
    drawW * 0.5,
    drawH * 0.5,
    drawW * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(8,10,12,0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, drawW, drawH);

  ctx.restore();
}

function drawMoonAndParallax(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camX: number,
  t: number,
  stage: StageDef,
  pal: (typeof BIOME_PALETTES)[keyof typeof BIOME_PALETTES]
): void {
  // Big harvest moon
  const mx = w * 0.16 - ((camX * 0.015) % 60);
  const my = h * 0.2;
  const glow = ctx.createRadialGradient(mx, my, 18, mx, my, 120);
  glow.addColorStop(0, 'rgba(236, 226, 195, 0.35)');
  glow.addColorStop(1, 'rgba(236, 226, 195, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(mx, my, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.moon;
  ctx.beginPath();
  ctx.arc(mx, my, 46, 0, Math.PI * 2);
  ctx.fill();

  // Subtle moon craters
  ctx.fillStyle = 'rgba(130, 120, 96, 0.18)';
  ctx.beginPath();
  ctx.arc(mx - 12, my - 8, 10, 0, Math.PI * 2);
  ctx.arc(mx + 14, my + 12, 7, 0, Math.PI * 2);
  ctx.arc(mx + 6, my - 18, 5, 0, Math.PI * 2);
  ctx.fill();

  // Far clouds/fog bands
  ctx.fillStyle = 'rgba(220, 228, 224, 0.06)';
  for (let i = 0; i < 5; i++) {
    const cx = ((i * 290 - camX * 0.06 - t * 6) % (w + 300) + (w + 300)) % (w + 300) - 150;
    const cy = 75 + (i % 3) * 42;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 120 + (i % 2) * 40, 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Far parallax hills / spires / peaks
  ctx.fillStyle = pal.hillFar;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w + 60; x += 60) {
    const wx = x + camX * 0.14;
    const peak =
      stage.biome === 'snow'
        ? Math.abs(Math.sin(wx * 0.0042)) * 125 + Math.sin(wx * 0.011) * 28
        : stage.biome === 'sea'
        ? Math.sin(wx * 0.006) * 22
        : Math.sin(wx * 0.005) * 42 + Math.cos(wx * 0.014) * 18;
    ctx.lineTo(x, h * 0.72 - peak);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Distant silhouettes (spires in village, pines in snow)
  if (stage.biome === 'village' || stage.biome === 'snow') {
    ctx.fillStyle = pal.hillNear;
    const step = 140;
    const offset = -((camX * 0.28) % step);
    for (let x = offset - step; x < w + step; x += step) {
      const hash = Math.abs(Math.sin(Math.floor((x + camX * 0.28) / step) * 12.9898)) * 100;
      const baseY = h * 0.84;
      if (stage.biome === 'village') {
        const bw = 42 + (hash % 24);
        const bh = 70 + (hash % 85);
        ctx.fillRect(x, baseY - bh, bw, bh + 120);
        // Pointed gothic roof
        ctx.beginPath();
        ctx.moveTo(x - 6, baseY - bh);
        ctx.lineTo(x + bw * 0.5, baseY - bh - 34);
        ctx.lineTo(x + bw + 6, baseY - bh);
        ctx.closePath();
        ctx.fill();
      } else {
        // Snowy pine trees
        const th = 55 + (hash % 45);
        ctx.beginPath();
        ctx.moveTo(x, baseY - th);
        ctx.lineTo(x - 22, baseY + 10);
        ctx.lineTo(x + 22, baseY + 10);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

function drawCryptBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, camX: number): void {
  // Craggy subterranean rock blocks (inspired by 00:07-00:09 in the video!)
  ctx.fillStyle = '#1b262c';
  const tile = 92;
  const off = -((camX * 0.35) % tile);
  for (let row = 0; row < Math.ceil(h / tile) + 1; row++) {
    for (let col = -1; col < Math.ceil(w / tile) + 2; col++) {
      const rx = col * tile + off + (row % 2) * 32;
      const ry = row * tile;
      const shade = 24 + ((col * 7 + row * 13) & 15);
      ctx.fillStyle = `rgb(${shade}, ${shade + 11}, ${shade + 16})`;
      ctx.beginPath();
      ctx.moveTo(rx + 6, ry + 4);
      ctx.lineTo(rx + tile - 8, ry + 10);
      ctx.lineTo(rx + tile - 2, ry + tile - 6);
      ctx.lineTo(rx + 12, ry + tile - 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(7, 11, 14, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawTerrain(
  ctx: CanvasRenderingContext2D,
  stage: StageDef,
  pal: (typeof BIOME_PALETTES)[keyof typeof BIOME_PALETTES]
): void {
  for (const seg of stage.segments) {
    // Deep earth / stone / snow mass
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.lineTo(seg.x2, seg.y2 + 480);
    ctx.lineTo(seg.x1, seg.y1 + 480);
    ctx.closePath();
    ctx.fillStyle = pal.groundFill;
    ctx.fill();

    // Brick / cobblestone lines in village & crypt
    if (stage.biome === 'village' || stage.biome === 'crypt') {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(18, 16, 14, 0.35)';
      ctx.lineWidth = 1.6;
      const minY = Math.min(seg.y1, seg.y2);
      for (let by = minY + 18; by < minY + 180; by += 22) {
        ctx.beginPath();
        ctx.moveTo(seg.x1, by);
        ctx.lineTo(seg.x2, by);
        ctx.stroke();
        const stagger = (Math.floor(by / 22) % 2) * 24;
        for (let bx = seg.x1 + stagger; bx < seg.x2; bx += 48) {
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx, by + 22);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Top crust / snow lip / wooden ramp highlight
    ctx.strokeStyle = seg.kind === 'ramp' ? '#8c6443' : pal.groundTop;
    ctx.lineWidth = seg.kind === 'ramp' ? 10 : 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1 + 3);
    ctx.lineTo(seg.x2, seg.y2 + 3);
    ctx.stroke();

    // Hand-inked top outline
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();
  }
}

function drawSeaBackWave(ctx: CanvasRenderingContext2D, xStart: number, xEnd: number, t: number): void {
  ctx.fillStyle = '#182b34';
  ctx.beginPath();
  ctx.moveTo(xStart, 850);
  for (let x = xStart; x <= xEnd; x += 26) {
    const w = sampleWave(x + 90, t * 0.85);
    ctx.lineTo(x, w.y - 16);
  }
  ctx.lineTo(xEnd, 850);
  ctx.closePath();
  ctx.fill();
}

function drawSeaFrontWave(ctx: CanvasRenderingContext2D, xStart: number, xEnd: number, t: number): void {
  ctx.fillStyle = 'rgba(13, 25, 32, 0.92)';
  ctx.beginPath();
  ctx.moveTo(xStart, 850);
  for (let x = xStart; x <= xEnd; x += 18) {
    const w = sampleWave(x, t);
    ctx.lineTo(x, w.y + 4);
  }
  ctx.lineTo(xEnd, 850);
  ctx.closePath();
  ctx.fill();

  // Foaming moonlight wave crest
  ctx.strokeStyle = 'rgba(190, 212, 216, 0.48)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = xStart; x <= xEnd; x += 18) {
    const w = sampleWave(x, t);
    if (x === xStart) ctx.moveTo(x, w.y + 4);
    else ctx.lineTo(x, w.y + 4);
  }
  ctx.stroke();
}

function drawSteamboat(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  angle: number,
  t: number
): void {
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(angle);

  // Rear smokestack & steam puffs
  ctx.fillStyle = '#2b2421';
  ctx.strokeStyle = '#110e0d';
  ctx.lineWidth = 2.4;
  ctx.fillRect(-114, -64, 18, 44);
  ctx.strokeRect(-114, -64, 18, 44);
  ctx.fillStyle = '#8b3e31';
  ctx.fillRect(-116, -54, 22, 8);

  // Drifting steam puffs
  for (let i = 0; i < 4; i++) {
    const phase = (t * 1.4 + i * 0.25) % 1;
    ctx.fillStyle = `rgba(218, 222, 216, ${(1 - phase) * 0.32})`;
    ctx.beginPath();
    ctx.arc(-108 - phase * 55, -72 - phase * 42, 7 + phase * 14, 0, Math.PI * 2);
    ctx.fill();
  }

  // Boat hull (Victorian wooden river/sea steamboat)
  ctx.fillStyle = '#5c3928';
  ctx.beginPath();
  ctx.moveTo(-125, -24);
  ctx.lineTo(132, -26);
  ctx.lineTo(116, 18);
  ctx.lineTo(-104, 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Plank detail & brass rivets
  ctx.strokeStyle = '#331e14';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-116, -6);
  ctx.lineTo(124, -7);
  ctx.stroke();

  // Deck lip
  ctx.fillStyle = '#7c533c';
  ctx.fillRect(-128, -28, 264, 8);
  ctx.strokeStyle = '#110e0d';
  ctx.strokeRect(-128, -28, 264, 8);

  // Stern paddlewheel
  ctx.save();
  ctx.translate(-112, 2);
  ctx.rotate(t * 6.5);
  ctx.strokeStyle = '#382217';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.stroke();
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(-Math.cos(a) * 18, -Math.sin(a) * 18);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.stroke();
  }
  ctx.restore();

  ctx.restore();
}

function drawCryptWater(
  ctx: CanvasRenderingContext2D,
  xStart: number,
  xEnd: number,
  waterY: number,
  t: number
): void {
  ctx.fillStyle = 'rgba(26, 46, 54, 0.56)';
  ctx.beginPath();
  ctx.moveTo(xStart, waterY + 260);
  for (let x = xStart; x <= xEnd; x += 22) {
    ctx.lineTo(x, waterY + Math.sin(x * 0.045 + t * 3.2) * 3.5);
  }
  ctx.lineTo(xEnd, waterY + 260);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(165, 200, 205, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = xStart; x <= xEnd; x += 22) {
    const wy = waterY + Math.sin(x * 0.045 + t * 3.2) * 3.5;
    if (x === xStart) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.stroke();
}

function drawHazards(
  ctx: CanvasRenderingContext2D,
  stage: StageDef,
  camX: number,
  viewW: number,
  t: number
): void {
  for (const h of stage.hazards) {
    if (h.x + h.w < camX - 150 || h.x > camX + viewW + 150) continue;

    if (h.kind === 'manhole' || h.kind === 'pit') {
      // Dark chasm flush with the ground edge + weathered brick lips
      ctx.fillStyle = '#0d1012';
      ctx.fillRect(h.x, h.y, h.w, h.h + 180);
      ctx.strokeStyle = '#756f64';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(h.x, h.y);
      ctx.lineTo(h.x, h.y + 95);
      ctx.moveTo(h.x + h.w, h.y);
      ctx.lineTo(h.x + h.w, h.y + 95);
      ctx.stroke();
      // Subtle warning chevron posts on pit lip
      ctx.fillStyle = '#8b4132';
      ctx.fillRect(h.x - 6, h.y - 14, 6, 14);
      ctx.fillRect(h.x + h.w, h.y - 14, 6, 14);
    } else if (h.kind === 'rock') {
      // Chunky hand-inked boulder to jump over!
      const isSnow = stage.biome === 'snow';
      const isCrypt = stage.biome === 'crypt';
      const baseFill = isSnow ? '#6e7c82' : isCrypt ? '#485258' : '#5e5b53';
      const hiFill = isSnow ? '#e4ece9' : isCrypt ? '#647278' : '#7a756b';

      ctx.fillStyle = baseFill;
      ctx.strokeStyle = '#11100f';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(h.x + 2, h.y + 2);
      ctx.lineTo(h.x + 7, h.y - h.h * 0.72);
      ctx.lineTo(h.x + h.w * 0.34, h.y - h.h);
      ctx.lineTo(h.x + h.w * 0.72, h.y - h.h * 0.92);
      ctx.lineTo(h.x + h.w - 4, h.y - h.h * 0.45);
      ctx.lineTo(h.x + h.w - 1, h.y + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Top facet / snow cap / moss highlight
      ctx.fillStyle = hiFill;
      ctx.beginPath();
      ctx.moveTo(h.x + 9, h.y - h.h * 0.68);
      ctx.lineTo(h.x + h.w * 0.34, h.y - h.h + 2);
      ctx.lineTo(h.x + h.w * 0.7, h.y - h.h * 0.9 + 2);
      ctx.lineTo(h.x + h.w * 0.56, h.y - h.h * 0.55);
      ctx.closePath();
      ctx.fill();

      // Crack detail
      ctx.strokeStyle = 'rgba(15, 14, 12, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(h.x + h.w * 0.45, h.y - h.h * 0.75);
      ctx.lineTo(h.x + h.w * 0.55, h.y - h.h * 0.35);
      ctx.stroke();
    } else if (h.kind === 'spikes') {
      // Ornate gothic wrought-iron fence spikes in pit
      ctx.fillStyle = '#0d1012';
      ctx.fillRect(h.x, h.y - 12, h.w, 160);
      ctx.strokeStyle = '#181a1c';
      ctx.fillStyle = '#474e52';
      ctx.lineWidth = 2;
      const count = Math.max(4, Math.floor(h.w / 16));
      const step = h.w / count;
      for (let i = 0; i < count; i++) {
        const sx = h.x + i * step + step * 0.5;
        ctx.beginPath();
        ctx.moveTo(sx - 5, h.y + 38);
        ctx.lineTo(sx, h.y - 16);
        ctx.lineTo(sx + 5, h.y + 38);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (h.kind === 'tombstone') {
      // Mossy Victorian gravestone obstacle in ski gaps
      ctx.fillStyle = '#6d7068';
      ctx.strokeStyle = '#171918';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(h.x, h.y - h.h, h.w, h.h + 18, [26, 26, 2, 2]);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#383b36';
      ctx.lineWidth = 3;
      const cx = h.x + h.w * 0.5;
      const cy = h.y - h.h * 0.58;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx, cy + 16);
      ctx.moveTo(cx - 10, cy - 4);
      ctx.lineTo(cx + 10, cy - 4);
      ctx.stroke();
    } else if (h.kind === 'branch') {
      // Low gnarled overhanging gothic tree limb (crouch together underneath!)
      const isSnow = stage.biome === 'snow';
      // Support trunk on the back/left edge
      ctx.fillStyle = '#2d231d';
      ctx.strokeStyle = '#0f0d0c';
      ctx.lineWidth = 2.4;
      ctx.fillRect(h.x - 10, h.y - 180, 18, 220);
      ctx.strokeRect(h.x - 10, h.y - 180, 18, 220);

      // Thick crooked horizontal limb
      ctx.fillStyle = '#3a2b22';
      ctx.beginPath();
      ctx.moveTo(h.x - 6, h.y - 6);
      ctx.lineTo(h.x + h.w + 8, h.y + 4);
      ctx.lineTo(h.x + h.w + 2, h.y + h.h);
      ctx.lineTo(h.x - 6, h.y + h.h - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (isSnow) {
        ctx.fillStyle = '#e7efec';
        ctx.beginPath();
        ctx.roundRect(h.x, h.y - 6, h.w + 4, 10, 5);
        ctx.fill();
      }

      // Clear gold DUCK ▼ badge
      ctx.fillStyle = '#f2cb74';
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('DUCK ▼', h.x + h.w * 0.5, h.y + h.h - 10);
    } else if (h.kind === 'stalactite' || h.kind === 'low_arch') {
      // Hanging cavern rocks / gothic stone arch -> duck!
      ctx.fillStyle = h.kind === 'stalactite' ? '#2c373d' : '#4a3425';
      ctx.strokeStyle = '#0f1214';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(h.x, h.y - 260);
      ctx.lineTo(h.x + h.w, h.y - 260);
      ctx.lineTo(h.x + h.w, h.y + h.h - 8);
      const spikes = 4;
      for (let i = spikes; i >= 0; i--) {
        const px = h.x + (h.w * i) / spikes;
        const py = i % 2 === 0 ? h.y + h.h - 8 : h.y + h.h + 4;
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f2cb74';
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('DUCK ▼', h.x + h.w * 0.5, h.y + h.h - 12);
    } else if (h.kind === 'buoy') {
      // Swinging sea lantern / ship boom -> duck!
      const sway = Math.sin(t * 2.2 + h.x * 0.01) * 9;
      ctx.strokeStyle = '#2c2520';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(h.x + h.w * 0.5, h.y - 190);
      ctx.lineTo(h.x + h.w * 0.5 + sway, h.y + 8);
      ctx.stroke();

      ctx.fillStyle = '#733b2d';
      ctx.strokeStyle = '#12100f';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(h.x + sway, h.y, h.w, h.h, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f2c15a';
      ctx.beginPath();
      ctx.arc(h.x + h.w * 0.5 + sway, h.y + h.h * 0.5, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f6df9d';
      ctx.font = 'bold 10px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('DUCK ▼', h.x + h.w * 0.5 + sway, h.y - 6);
    }
  }
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  prop: PropItem,
  t: number,
  drama: number,
  _stage: StageDef,
  ink: string
): void {
  const s = prop.scale ?? 1;
  ctx.save();
  ctx.translate(prop.x, prop.y);
  ctx.scale(s, s);

  switch (prop.kind) {
    case 'tower': {
      // Leaning crooked gothic clock/bell tower from the video!
      ctx.fillStyle = '#4e473f';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-48, 0);
      ctx.lineTo(-34, -210);
      ctx.lineTo(36, -210);
      ctx.lineTo(48, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Pointed spire
      ctx.fillStyle = '#2f2c29';
      ctx.beginPath();
      ctx.moveTo(-44, -206);
      ctx.lineTo(2, -295);
      ctx.lineTo(46, -206);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Arched doorway with crimson curtain
      ctx.fillStyle = '#221515';
      ctx.beginPath();
      ctx.roundRect(-22, -74, 44, 74, [24, 24, 0, 0]);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#732325';
      ctx.beginPath();
      ctx.moveTo(-18, -70);
      ctx.quadraticCurveTo(0, -45, -14, 0);
      ctx.lineTo(-18, 0);
      ctx.closePath();
      ctx.fill();
      // Arched upper window
      ctx.fillStyle = '#a88d55';
      ctx.beginPath();
      ctx.ellipse(0, -145, 11, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'house': {
      ctx.fillStyle = '#433d37';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.fillRect(-55, -145, 110, 145);
      ctx.strokeRect(-55, -145, 110, 145);
      ctx.fillStyle = '#292624';
      ctx.beginPath();
      ctx.moveTo(-66, -142);
      ctx.lineTo(0, -198);
      ctx.lineTo(66, -142);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Warm candlelit windows
      ctx.fillStyle = '#c4a15d';
      ctx.fillRect(-34, -110, 22, 32);
      ctx.fillRect(12, -110, 22, 32);
      ctx.strokeRect(-34, -110, 22, 32);
      ctx.strokeRect(12, -110, 22, 32);
      break;
    }
    case 'tree':
    case 'dead_tree': {
      // Gnarled gothic dead tree
      ctx.strokeStyle = '#28221e';
      ctx.lineCap = 'round';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-8, -60, 4, -115);
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-2, -68);
      ctx.quadraticCurveTo(-34, -95, -48, -128);
      ctx.moveTo(2, -88);
      ctx.quadraticCurveTo(32, -112, 46, -144);
      ctx.moveTo(4, -112);
      ctx.quadraticCurveTo(-14, -145, -10, -172);
      ctx.stroke();
      break;
    }
    case 'lamp': {
      // Victorian gas streetlamp with warm glowing halo
      ctx.strokeStyle = '#1b1d1e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -115);
      ctx.quadraticCurveTo(0, -132, 16, -132);
      ctx.stroke();
      const flicker = 0.88 + Math.sin(t * 7 + prop.x) * 0.12;
      const g = ctx.createRadialGradient(16, -124, 3, 16, -124, 48 * flicker);
      g.addColorStop(0, 'rgba(246, 206, 114, 0.55)');
      g.addColorStop(1, 'rgba(246, 206, 114, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(16, -124, 48 * flicker, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5d27a';
      ctx.fillRect(11, -130, 10, 13);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(11, -130, 10, 13);
      break;
    }
    case 'villager_f':
    case 'villager_m':
    case 'villager_elder': {
      // Shocked Victorian townsfolk watching from the sidewalk!
      const shocked = drama > 0.38;
      const coat =
        prop.kind === 'villager_f'
          ? '#7f2c2c'
          : prop.kind === 'villager_m'
          ? '#525f3b'
          : '#8a4630';
      const top =
        prop.kind === 'villager_f' ? '#3d4c5c' : prop.kind === 'villager_m' ? '#3a2c22' : '#46413b';

      // Body / skirt / coat
      ctx.fillStyle = coat;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(-10, -48);
      ctx.lineTo(10, -48);
      ctx.lineTo(14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = top;
      ctx.fillRect(-11, -64, 22, 22);
      ctx.strokeRect(-11, -64, 22, 22);

      // Pale Victorian head
      ctx.fillStyle = '#d4cbb8';
      ctx.beginPath();
      ctx.arc(0, -76, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Hair / bonnet
      ctx.fillStyle = prop.kind === 'villager_f' ? '#b8b7b0' : '#26211e';
      ctx.beginPath();
      ctx.arc(0, -80, 11, Math.PI, Math.PI * 2);
      ctx.fill();

      // Eyes & shocked O-mouth!
      ctx.fillStyle = ink;
      if (shocked) {
        ctx.fillStyle = '#f8f6f0';
        ctx.beginPath();
        ctx.arc(-4, -77, 3.2, 0, Math.PI * 2);
        ctx.arc(4, -77, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(-4, -77, 1.3, 0, Math.PI * 2);
        ctx.arc(4, -77, 1.3, 0, Math.PI * 2);
        ctx.fill();
        // Gasping mouth
        ctx.beginPath();
        ctx.ellipse(0, -69, 3, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // Exclamation bubble
        ctx.fillStyle = '#efe5c8';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(16, -98, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#992222';
        ctx.font = 'bold 13px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('!', 16, -93);
      } else {
        ctx.beginPath();
        ctx.arc(-4, -77, 1.6, 0, Math.PI * 2);
        ctx.arc(4, -77, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-3, -70);
        ctx.lineTo(3, -70);
        ctx.stroke();
      }
      break;
    }
    case 'sign_walk':
    case 'sign_jump':
    case 'sign_crouch': {
      // Ornate gothic hanging street sign (from frame 00:10 of the video!)
      ctx.strokeStyle = '#25211e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -108);
      ctx.lineTo(30, -108);
      ctx.stroke();

      const swing = Math.sin(t * 2.2 + prop.x * 0.02) * 0.07;
      ctx.save();
      ctx.translate(22, -108);
      ctx.rotate(swing);
      ctx.fillStyle = '#d5c7a7';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 22, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e1b18';
      ctx.font = 'bold 10px Georgia, serif';
      ctx.textAlign = 'center';
      const label = prop.kind === 'sign_walk' ? 'SYNC' : prop.kind === 'sign_jump' ? 'JUMP' : 'DUCK';
      ctx.fillText(label, 0, 25);
      ctx.restore();
      break;
    }
    case 'fence': {
      ctx.strokeStyle = '#1c1f21';
      ctx.lineWidth = 2.4;
      for (let fx = -36; fx <= 36; fx += 12) {
        ctx.beginPath();
        ctx.moveTo(fx, 0);
        ctx.lineTo(fx, -44);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-40, -34);
      ctx.lineTo(40, -34);
      ctx.moveTo(-40, -12);
      ctx.lineTo(40, -12);
      ctx.stroke();
      break;
    }
    case 'gravestone': {
      ctx.fillStyle = '#6c706b';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-18, -48, 36, 48, [16, 16, 0, 0]);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'statue': {
      // Gothic stone angel oval statue (like frame 00:03 of the snow ski video!)
      ctx.fillStyle = '#8b8a7e';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, -36, 26, 38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c5c2b2';
      ctx.beginPath();
      ctx.arc(0, -44, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'crypt_pillar': {
      ctx.fillStyle = '#333b40';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.5;
      ctx.fillRect(-16, -260, 32, 260);
      ctx.strokeRect(-16, -260, 32, 260);
      break;
    }
    case 'mausoleum': {
      // Grand Cemetery Mausoleum Finish Gate!
      ctx.fillStyle = '#3f3d39';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.fillRect(-64, -155, 128, 155);
      ctx.strokeRect(-64, -155, 128, 155);
      // Pediment roof
      ctx.fillStyle = '#2d2b28';
      ctx.beginPath();
      ctx.moveTo(-76, -152);
      ctx.lineTo(0, -214);
      ctx.lineTo(76, -152);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Stone cross on top
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#625e55';
      ctx.beginPath();
      ctx.moveTo(0, -214);
      ctx.lineTo(0, -248);
      ctx.moveTo(-12, -234);
      ctx.lineTo(12, -234);
      ctx.stroke();
      // Warm glowing arched crypt entrance
      const g = ctx.createRadialGradient(0, -56, 8, 0, -56, 68);
      g.addColorStop(0, 'rgba(247, 206, 114, 0.72)');
      g.addColorStop(1, 'rgba(247, 206, 114, 0.05)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(-34, -108, 68, 108, [34, 34, 0, 0]);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.fillStyle = '#efe0b2';
      ctx.font = 'bold 11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('REST HERE', 0, -124);
      break;
    }
  }

  ctx.restore();
}

function drawLanternCheckpoint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lit: boolean,
  t: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#1b1d1e';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -84);
  ctx.lineTo(14, -84);
  ctx.stroke();

  if (lit) {
    const pulse = 0.85 + Math.sin(t * 6) * 0.15;
    const g = ctx.createRadialGradient(14, -74, 2, 14, -74, 38 * pulse);
    g.addColorStop(0, 'rgba(247, 204, 98, 0.75)');
    g.addColorStop(1, 'rgba(247, 204, 98, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(14, -74, 38 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = lit ? '#ffda78' : '#3a4044';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1.8;
  ctx.fillRect(9, -81, 10, 14);
  ctx.strokeRect(9, -81, 10, 14);
  ctx.restore();
}

function drawPallbearer(
  ctx: CanvasRenderingContext2D,
  p: GameSnapshot['p1'],
  grip: { x: number; y: number },
  slot: PlayerSlot,
  stage: StageDef,
  highlighted: boolean,
  t: number
): void {
  const isP1 = slot === 'p1';
  const coatColor = isP1 ? '#8c2224' : '#7a1f2d';
  const accentColor = isP1 ? '#d9534f' : '#e0b354';
  const crouchPx = p.crouch * (SHOULDER_STAND - SHOULDER_CROUCH);

  const footY = p.y;
  const hipY = footY - 36 + crouchPx * 0.55;
  const shoulderY = grip.y + 8;
  const headY = shoulderY - 17;

  const swing = p.grounded ? Math.sin(p.stride) * 14 : 7;
  const ink = '#12100f';

  ctx.save();

  // Skis in snow biome!
  if (stage.usesSkis) {
    ctx.save();
    ctx.translate(p.x, footY);
    const skiTilt = p.grounded ? 0.08 : Math.max(-0.35, Math.min(0.35, p.vy * 0.0008));
    ctx.rotate(skiTilt);
    ctx.strokeStyle = '#332419';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-42, -1);
    ctx.lineTo(44, -1);
    ctx.quadraticCurveTo(54, -2, 58, -11);
    ctx.stroke();
    ctx.strokeStyle = '#73533a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-38, -2);
    ctx.lineTo(44, -2);
    ctx.stroke();
    ctx.restore();
  }

  // Legs (dark trousers + Victorian boots)
  ctx.strokeStyle = '#242322';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  // Back leg
  ctx.beginPath();
  ctx.moveTo(p.x - 2, hipY);
  ctx.lineTo(p.x - swing * 0.5 - crouchPx * 0.25, (hipY + footY) * 0.5);
  ctx.lineTo(p.x - swing, footY - 3);
  ctx.stroke();
  // Front leg
  ctx.beginPath();
  ctx.moveTo(p.x + 2, hipY);
  ctx.lineTo(p.x + swing * 0.5 + crouchPx * 0.25, (hipY + footY) * 0.5);
  ctx.lineTo(p.x + swing, footY - 3);
  ctx.stroke();

  // Victorian crimson tailcoat (longer fluttering coattails!)
  const flutter = Math.sin(t * 7 + (isP1 ? 0 : 2)) * 3;
  ctx.fillStyle = coatColor;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(p.x - 11, shoulderY - 2);
  ctx.lineTo(p.x + 11, shoulderY - 2);
  ctx.lineTo(p.x + 10, hipY + 4);
  ctx.lineTo(p.x - 16 - flutter, hipY + 26); // swallowtail flap!
  ctx.lineTo(p.x - 11, hipY + 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // White cravat & brass buttons
  ctx.fillStyle = '#e7e1d1';
  ctx.beginPath();
  ctx.moveTo(p.x + 1, shoulderY - 2);
  ctx.lineTo(p.x + 8, shoulderY + 12);
  ctx.lineTo(p.x + 1, shoulderY + 14);
  ctx.closePath();
  ctx.fill();

  // Head (pale Victorian complexion)
  ctx.fillStyle = '#dcd4c2';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(p.x + 1, headY, 10.5, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Expressive Eyes & Mouth
  const panicked = p.panic > 0.35;
  if (panicked) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(p.x + 5, headY - 2, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(p.x + 5.8, headY - 2, 1.4, 0, Math.PI * 2);
    ctx.fill();
    // Grimacing mouth
    ctx.fillStyle = '#f2ece0';
    ctx.fillRect(p.x + 1, headY + 4, 7, 3.5);
    ctx.strokeRect(p.x + 1, headY + 4, 7, 3.5);
    // Sweat drop
    ctx.fillStyle = '#9ecae1';
    ctx.beginPath();
    ctx.arc(p.x - 7, headY - 4 + ((t * 18) % 6), 2.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(p.x + 5, headY - 2, 2, 0, Math.PI * 2);
    ctx.fill();
    // Monocle on P2!
    if (!isP1) {
      ctx.strokeStyle = '#e0b354';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x + 5, headY - 2, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Mustache! (Handlebar for P1, refined thin for P2)
  ctx.strokeStyle = '#1b1715';
  ctx.lineWidth = isP1 ? 2.6 : 1.8;
  ctx.beginPath();
  ctx.moveTo(p.x + 1, headY + 3);
  ctx.quadraticCurveTo(p.x + 6, headY + 1, p.x + 11, headY + 4);
  ctx.stroke();

  // Tall Black Stovepipe Top Hat (wobbles with jump!)
  const hatY = headY - 10 + p.hatBounce;
  ctx.save();
  ctx.translate(p.x, hatY);
  ctx.rotate(p.hatBounce * 0.022);
  ctx.fillStyle = '#1a1919';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  // Brim
  ctx.beginPath();
  ctx.ellipse(0, 0, 16, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Crown
  ctx.beginPath();
  ctx.moveTo(-11, -1);
  ctx.lineTo(-13, -24);
  ctx.lineTo(13, -24);
  ctx.lineTo(11, -1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Colored ribbon band (Crimson for P1, Gold for P2!)
  ctx.fillStyle = accentColor;
  ctx.fillRect(-11, -7, 22, 4.5);
  ctx.restore();

  // Raised arm gripping coffin handle
  ctx.strokeStyle = coatColor;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p.x + 1, shoulderY + 3);
  ctx.lineTo(p.x + 7, shoulderY - 5);
  ctx.lineTo(grip.x, grip.y + 4);
  ctx.stroke();
  // Pale gloved hand
  ctx.fillStyle = '#e5ded0';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(grip.x, grip.y + 4, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crisp subtle player tag above top hat
  ctx.fillStyle = highlighted ? accentColor : 'rgba(235, 226, 204, 0.85)';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isP1 ? 'P1' : 'P2', p.x, hatY - 30);

  ctx.restore();
}

function drawCoffinBack(
  ctx: CanvasRenderingContext2D,
  coffin: GameSnapshot['coffin'],
  ink: string
): void {
  ctx.save();
  ctx.translate(coffin.x, coffin.y);
  ctx.rotate(coffin.angle);

  // Open interior dark velvet lining
  const half = COFFIN_LENGTH * 0.56;
  ctx.fillStyle = '#2d181a';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-half, -12);
  ctx.lineTo(half, -10);
  ctx.lineTo(half - 6, 12);
  ctx.lineTo(-half + 6, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Hinged lid creaking slightly open in back
  if (coffin.lidOpen > 0.05) {
    ctx.save();
    ctx.translate(-half + 4, -12);
    ctx.rotate(-coffin.lidOpen * 0.42);
    ctx.fillStyle = '#4a3122';
    ctx.fillRect(0, -6, half * 1.9, 6);
    ctx.strokeRect(0, -6, half * 1.9, 6);
    ctx.restore();
  }

  ctx.restore();
}

function drawCorpse(
  ctx: CanvasRenderingContext2D,
  corpse: GameSnapshot['corpse'],
  _coffin: GameSnapshot['coffin'],
  _t: number,
  ink: string
): void {
  const nodes = corpse.nodes;
  if (!nodes || nodes.length < 6) return;
  const [head, chest, pelvis, feet, armA, armB] = nodes;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Floppy Legs in dark trousers
  ctx.strokeStyle = '#222120';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(pelvis.x, pelvis.y);
  ctx.lineTo(feet.x, feet.y);
  ctx.stroke();

  // Shoes
  ctx.fillStyle = '#151414';
  ctx.beginPath();
  ctx.ellipse(feet.x + 2, feet.y - 2, 6, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Black Victorian frock coat torso
  ctx.strokeStyle = '#1d1c1e';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(chest.x, chest.y);
  ctx.lineTo(pelvis.x, pelvis.y);
  ctx.stroke();

  // White cravat / shirt collar
  ctx.strokeStyle = '#e7e2d4';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(chest.x, chest.y);
  ctx.lineTo((chest.x + head.x) * 0.5, (chest.y + head.y) * 0.5);
  ctx.stroke();

  // Floppy Arms
  ctx.strokeStyle = '#262528';
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(chest.x, chest.y);
  ctx.lineTo(armA.x, armA.y);
  ctx.moveTo(chest.x, chest.y);
  ctx.lineTo(armB.x, armB.y);
  ctx.stroke();

  // Pale hands
  ctx.fillStyle = '#d9d3c3';
  ctx.beginPath();
  ctx.arc(armA.x, armA.y, 3.8, 0, Math.PI * 2);
  ctx.arc(armB.x, armB.y, 3.8, 0, Math.PI * 2);
  ctx.fill();

  // Lord Pendelton's pale Victorian Head!
  const headAngle = Math.atan2(chest.y - head.y, chest.x - head.x);
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(headAngle);
  ctx.fillStyle = '#d8d4c5';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 12.5, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Slicked dark Victorian hair
  ctx.fillStyle = '#211e1d';
  ctx.beginPath();
  ctx.ellipse(-5, -4, 9, 7, -0.3, Math.PI * 0.85, Math.PI * 2.1);
  ctx.fill();

  // Closed serene eyes (or comical X / O when airborne!)
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  if (corpse.inCoffin) {
    ctx.beginPath();
    ctx.moveTo(-1, -4);
    ctx.lineTo(4, -4);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(2, -4, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(2.5, -4, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.restore();
}

function drawCoffinFront(
  ctx: CanvasRenderingContext2D,
  coffin: GameSnapshot['coffin'],
  ink: string
): void {
  ctx.save();
  ctx.translate(coffin.x, coffin.y);
  ctx.rotate(coffin.angle);

  const half = COFFIN_LENGTH * 0.56;

  // Main ornate walnut/mahogany front panel
  const woodGrad = ctx.createLinearGradient(0, -10, 0, 18);
  woodGrad.addColorStop(0, '#6a4630');
  woodGrad.addColorStop(0.5, '#533523');
  woodGrad.addColorStop(1, '#3b2417');
  ctx.fillStyle = woodGrad;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;

  ctx.beginPath();
  ctx.moveTo(-half, -6);
  ctx.lineTo(half, -5);
  ctx.lineTo(half - 8, 16);
  ctx.lineTo(-half + 8, 17);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Carved brass filigree & gothic cross
  ctx.strokeStyle = '#c49d52';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-half + 14, -1, half * 2 - 28, 12);

  // Center brass cross emblem
  ctx.beginPath();
  ctx.moveTo(0, -2);
  ctx.lineTo(0, 12);
  ctx.moveTo(-8, 5);
  ctx.lineTo(8, 5);
  ctx.stroke();

  // Brass side handles (where pallbearers hold!)
  ctx.fillStyle = '#cfa759';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-half + 16, 4, 18, 6, 3);
  ctx.roundRect(half - 34, 4, 18, 6, 3);
  ctx.fill();
  ctx.stroke();

  // Danger tilt glow bar along rim when tilting sharply!
  if (coffin.stress > 0.45) {
    const alpha = Math.min(0.85, (coffin.stress - 0.45) * 1.6);
    ctx.strokeStyle = coffin.stress > 0.78 ? `rgba(235, 76, 66, ${alpha})` : `rgba(238, 183, 74, ${alpha})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-half, -8);
    ctx.lineTo(half, -7);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCatchGuide(
  ctx: CanvasRenderingContext2D,
  corpse: GameSnapshot['corpse'],
  coffin: GameSnapshot['coffin'],
  t: number
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(244, 206, 108, 0.6)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(corpse.x, corpse.y + 18);
  ctx.lineTo(corpse.x, coffin.y - 12);
  ctx.stroke();
  ctx.setLineDash([]);

  const pulse = 1 + Math.sin(t * 14) * 0.14;
  ctx.fillStyle = '#f7d574';
  ctx.font = 'bold 12px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(corpse.x, corpse.y - 28);
  ctx.scale(pulse, pulse);
  ctx.fillText('CATCH!', 0, 0);
  ctx.restore();
  ctx.restore();
}

function drawEmoteBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  accent: string
): void {
  ctx.save();
  ctx.font = 'bold 12px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const padX = 10;
  const bw = tw + padX * 2;
  const bh = 24;

  ctx.fillStyle = '#f3ebd8';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(x - bw * 0.5, y - bh, bw, bh, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1d1917';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y - 8);
  ctx.restore();
}

function drawWeather(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camX: number,
  t: number,
  stage: StageDef
): void {
  if (stage.biome === 'snow') {
    ctx.fillStyle = 'rgba(240, 246, 245, 0.72)';
    for (let i = 0; i < 42; i++) {
      const fx = ((i * 97 - camX * 0.45 - t * (38 + (i % 5) * 9)) % w + w) % w;
      const fy = ((i * 61 + t * (48 + (i % 4) * 14)) % h + h) % h;
      const r = 1.6 + (i % 3) * 0.9;
      ctx.beginPath();
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (stage.biome === 'sea') {
    ctx.strokeStyle = 'rgba(190, 212, 222, 0.28)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 36; i++) {
      const rx = ((i * 83 - t * 240) % w + w) % w;
      const ry = ((i * 59 + t * 380) % h + h) % h;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 8, ry + 16);
      ctx.stroke();
    }
  } else {
    // Subtle drifting fog dust motes
    ctx.fillStyle = stage.biome === 'crypt' ? 'rgba(225, 200, 130, 0.16)' : 'rgba(220, 228, 222, 0.14)';
    for (let i = 0; i < 18; i++) {
      const mx = ((i * 113 - camX * 0.25 + Math.sin(t + i) * 20) % w + w) % w;
      const my = ((i * 71 + Math.cos(t * 0.7 + i) * 15) % h + h) % h;
      ctx.beginPath();
      ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
