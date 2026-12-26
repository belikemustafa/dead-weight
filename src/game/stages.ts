export type BiomeId = 'village' | 'snow' | 'sea' | 'crypt';

export interface TerrainSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind?: 'solid' | 'ice' | 'ramp' | 'water_floor';
}

export interface Hazard {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'pit' | 'manhole' | 'spikes' | 'tombstone' | 'stalactite' | 'buoy' | 'low_arch';
}

export interface PropItem {
  x: number;
  y: number;
  kind:
    | 'tower'
    | 'house'
    | 'tree'
    | 'dead_tree'
    | 'lamp'
    | 'villager_m'
    | 'villager_f'
    | 'villager_elder'
    | 'sign_walk'
    | 'sign_jump'
    | 'sign_crouch'
    | 'fence'
    | 'gravestone'
    | 'statue'
    | 'crypt_pillar'
    | 'mausoleum';
  scale?: number;
}

export interface CheckpointDef {
  x: number;
  y: number;
}

export interface StageDef {
  id: string;
  index: number;
  name: string;
  subtitle: string;
  biome: BiomeId;
  description: string;
  tip: string;
  length: number;
  startX: number;
  finishX: number;
  waterLevel?: number;
  usesSkis?: boolean;
  isBoat?: boolean;
  gravity: number;
  baseSpeed: number;
  autoGlideSpeed?: number;
  segments: TerrainSegment[];
  hazards: Hazard[];
  props: PropItem[];
  checkpoints: CheckpointDef[];
}

export const STAGES: StageDef[] = [
  // =========================================================================
  // STAGE 1: GLOOMSHIRE LANE (Victorian Village — cobblestone steps, manholes, onlookers)
  // =========================================================================
  {
    id: 'gloomshire-lane',
    index: 0,
    name: 'Gloomshire Lane',
    subtitle: 'Act I · Cobblestone Procession',
    biome: 'village',
    description: 'Carry Lord Pendelton through the foggy Victorian streets past gasping townsfolk, open grates, and steep stone steps.',
    tip: 'Walk in sync! When climbing or descending steps, the higher pallbearer should CROUCH (▼) to keep the coffin level.',
    length: 3400,
    startX: 160,
    finishX: 3180,
    gravity: 1180,
    baseSpeed: 195,
    segments: [
      // Flat opening street
      { x1: -200, y1: 420, x2: 520, y2: 420, kind: 'solid' },
      // Gentle rise
      { x1: 520, y1: 420, x2: 740, y2: 375, kind: 'solid' },
      { x1: 740, y1: 375, x2: 960, y2: 375, kind: 'solid' },
      // Open sewer ditch gap (960..1045)
      { x1: 1045, y1: 375, x2: 1290, y2: 375, kind: 'solid' },
      // Stepping down cobblestone terrace
      { x1: 1290, y1: 375, x2: 1380, y2: 420, kind: 'solid' },
      { x1: 1380, y1: 420, x2: 1640, y2: 420, kind: 'solid' },
      // Hump bridge over alley
      { x1: 1640, y1: 420, x2: 1840, y2: 350, kind: 'solid' },
      { x1: 1840, y1: 350, x2: 2040, y2: 420, kind: 'solid' },
      { x1: 2040, y1: 420, x2: 2220, y2: 420, kind: 'solid' },
      // Second pit gap (2220..2315)
      { x1: 2315, y1: 405, x2: 2560, y2: 405, kind: 'solid' },
      // Final uphill steps to cemetery gate
      { x1: 2560, y1: 405, x2: 2740, y2: 355, kind: 'solid' },
      { x1: 2740, y1: 355, x2: 2900, y2: 390, kind: 'solid' },
      { x1: 2900, y1: 390, x2: 3450, y2: 390, kind: 'solid' }
    ],
    hazards: [
      { id: 'v-pit1', x: 960, y: 420, w: 85, h: 120, kind: 'manhole' },
      { id: 'v-pit2', x: 2220, y: 435, w: 95, h: 120, kind: 'pit' },
      { id: 'v-arch', x: 1475, y: 270, w: 72, h: 32, kind: 'low_arch' }
    ],
    props: [
      { x: 90, y: 420, kind: 'tower', scale: 1.0 },
      { x: 240, y: 420, kind: 'villager_f' },
      { x: 315, y: 420, kind: 'villager_m' },
      { x: 430, y: 420, kind: 'sign_walk' },
      { x: 510, y: 420, kind: 'lamp' },
      { x: 660, y: 390, kind: 'house', scale: 0.95 },
      { x: 830, y: 375, kind: 'villager_elder' },
      { x: 910, y: 375, kind: 'sign_jump' },
      { x: 1120, y: 375, kind: 'tree' },
      { x: 1220, y: 375, kind: 'villager_f' },
      { x: 1390, y: 420, kind: 'sign_crouch' },
      { x: 1510, y: 420, kind: 'tower', scale: 1.1 },
      { x: 1750, y: 378, kind: 'fence' },
      { x: 1840, y: 350, kind: 'lamp' },
      { x: 1990, y: 405, kind: 'villager_m' },
      { x: 2150, y: 420, kind: 'sign_jump' },
      { x: 2440, y: 405, kind: 'house', scale: 1.0 },
      { x: 2510, y: 405, kind: 'villager_elder' },
      { x: 2660, y: 375, kind: 'dead_tree' },
      { x: 2820, y: 372, kind: 'lamp' },
      { x: 2990, y: 390, kind: 'villager_f' },
      { x: 3045, y: 390, kind: 'villager_m' },
      { x: 3200, y: 390, kind: 'mausoleum', scale: 1.0 }
    ],
    checkpoints: [
      { x: 160, y: 420 },
      { x: 1170, y: 375 },
      { x: 2090, y: 420 },
      { x: 2780, y: 365 }
    ]
  },

  // =========================================================================
  // STAGE 2: FROSTPEAK PASS (Snowy Alpine Ski Slope — on skis, jumps over tombstones!)
  // =========================================================================
  {
    id: 'frostpeak-pass',
    index: 1,
    name: 'Frostpeak Pass',
    subtitle: 'Act II · Alpine Ski Descent',
    biome: 'snow',
    description: 'Strap on wooden skis and glide down the haunted mountain! Launch off snow ramps together and land level to keep Lord Pendelton inside.',
    tip: 'Jump TOGETHER at the crest of each ramp! Hold Left (◀) to brake gently or Right (▶) to tuck faster.',
    length: 4100,
    startX: 160,
    finishX: 3860,
    usesSkis: true,
    gravity: 1020,
    baseSpeed: 235,
    autoGlideSpeed: 108,
    segments: [
      { x1: -200, y1: 300, x2: 460, y2: 330, kind: 'ice' },
      { x1: 460, y1: 330, x2: 820, y2: 420, kind: 'ice' },
      // First ski ramp up!
      { x1: 820, y1: 420, x2: 1020, y2: 365, kind: 'ramp' },
      // Landing slope after first jump
      { x1: 1130, y1: 425, x2: 1650, y2: 495, kind: 'ice' },
      // Rolling mogul
      { x1: 1650, y1: 495, x2: 1860, y2: 455, kind: 'ice' },
      { x1: 1860, y1: 455, x2: 2140, y2: 530, kind: 'ice' },
      // Second big jump ramp
      { x1: 2140, y1: 530, x2: 2340, y2: 465, kind: 'ramp' },
      // Landing slope 2
      { x1: 2470, y1: 525, x2: 2920, y2: 590, kind: 'ice' },
      // Steep drop & third ramp
      { x1: 2920, y1: 590, x2: 3180, y2: 650, kind: 'ice' },
      { x1: 3180, y1: 650, x2: 3360, y2: 595, kind: 'ramp' },
      // Final snowy flat into Frozen Chapel
      { x1: 3475, y1: 645, x2: 4200, y2: 645, kind: 'ice' }
    ],
    hazards: [
      { id: 's-tomb1', x: 1045, y: 425, w: 60, h: 75, kind: 'tombstone' },
      { id: 's-tomb2', x: 2375, y: 525, w: 68, h: 80, kind: 'tombstone' },
      { id: 's-tomb3', x: 3390, y: 645, w: 65, h: 78, kind: 'tombstone' }
    ],
    props: [
      { x: 260, y: 315, kind: 'dead_tree' },
      { x: 560, y: 355, kind: 'gravestone' },
      { x: 780, y: 410, kind: 'sign_jump' },
      { x: 1075, y: 435, kind: 'statue' },
      { x: 1320, y: 450, kind: 'dead_tree' },
      { x: 1520, y: 478, kind: 'fence' },
      { x: 1790, y: 468, kind: 'gravestone' },
      { x: 2110, y: 522, kind: 'sign_jump' },
      { x: 2405, y: 535, kind: 'statue' },
      { x: 2690, y: 556, kind: 'dead_tree' },
      { x: 2960, y: 598, kind: 'lamp' },
      { x: 3160, y: 645, kind: 'sign_jump' },
      { x: 3420, y: 655, kind: 'dead_tree' },
      { x: 3680, y: 645, kind: 'lamp' },
      { x: 3885, y: 645, kind: 'mausoleum', scale: 1.05 }
    ],
    checkpoints: [
      { x: 160, y: 310 },
      { x: 1360, y: 456 },
      { x: 2640, y: 550 }
    ]
  },

  // =========================================================================
  // STAGE 3: BLACKWATER CROSSING (Stormy Sea Steamboat — pitching waves & mid-air catches!)
  // =========================================================================
  {
    id: 'blackwater-crossing',
    index: 2,
    name: 'Blackwater Crossing',
    subtitle: 'Act III · Stormy Steamboat',
    biome: 'sea',
    description: 'Balance the casket aboard a pitching steamboat riding colossal twilight swells! Counter-tilt the waves and catch Lord Pendelton when swells toss him skyward.',
    tip: 'When the bow pitches UP, the front carrier should CROUCH (▼). If the corpse pops into the air, position the coffin underneath to CATCH him!',
    length: 3500,
    startX: 180,
    finishX: 3280,
    isBoat: true,
    waterLevel: 440,
    gravity: 1080,
    baseSpeed: 185,
    segments: [
      // Virtual harbor dock at the end
      { x1: 3150, y1: 390, x2: 3650, y2: 390, kind: 'solid' }
    ],
    hazards: [
      { id: 'b-buoy1', x: 960, y: 315, w: 54, h: 36, kind: 'buoy' },
      { id: 'b-buoy2', x: 1680, y: 305, w: 58, h: 36, kind: 'buoy' },
      { id: 'b-buoy3', x: 2440, y: 310, w: 56, h: 36, kind: 'buoy' }
    ],
    props: [
      { x: 3250, y: 390, kind: 'lamp' },
      { x: 3320, y: 390, kind: 'mausoleum', scale: 1.0 }
    ],
    checkpoints: [
      { x: 180, y: 390 },
      { x: 1220, y: 390 },
      { x: 2220, y: 390 }
    ]
  },

  // =========================================================================
  // STAGE 4: THE FLOODED CRYPT (Underground Cavern — wading water, mossy brick steps, low rocks!)
  // =========================================================================
  {
    id: 'flooded-crypt',
    index: 3,
    name: 'The Flooded Crypt',
    subtitle: 'Act IV · Subterranean Vault',
    biome: 'crypt',
    description: 'Wade through waist-deep cavern waters, duck beneath hanging stalactites, and vault over spiked iron gates to reach the Final Mausoleum.',
    tip: 'Water slows your footsteps! Crouch TOGETHER under low stone arches and leap in unison over iron fence traps.',
    length: 3600,
    startX: 160,
    finishX: 3360,
    waterLevel: 438,
    gravity: 1180,
    baseSpeed: 192,
    segments: [
      // Shallow flooded entrance
      { x1: -200, y1: 458, x2: 640, y2: 458, kind: 'water_floor' },
      // Climb onto brick walkway
      { x1: 640, y1: 458, x2: 760, y2: 400, kind: 'solid' },
      { x1: 760, y1: 400, x2: 1140, y2: 400, kind: 'solid' },
      // Spiked wrought-iron gap (1140..1235)
      { x1: 1235, y1: 400, x2: 1520, y2: 400, kind: 'solid' },
      // Drop back into flooded tunnel
      { x1: 1520, y1: 400, x2: 1640, y2: 462, kind: 'water_floor' },
      { x1: 1640, y1: 462, x2: 2140, y2: 462, kind: 'water_floor' },
      // High mossy stone terrace
      { x1: 2140, y1: 462, x2: 2280, y2: 390, kind: 'solid' },
      { x1: 2280, y1: 390, x2: 2540, y2: 390, kind: 'solid' },
      // Second iron spikes gap (2540..2640)
      { x1: 2640, y1: 390, x2: 2880, y2: 390, kind: 'solid' },
      // Final descent & rise into the Mausoleum
      { x1: 2880, y1: 390, x2: 3020, y2: 430, kind: 'solid' },
      { x1: 3020, y1: 430, x2: 3680, y2: 405, kind: 'solid' }
    ],
    hazards: [
      { id: 'c-stal1', x: 430, y: 312, w: 96, h: 36, kind: 'stalactite' },
      { id: 'c-spikes1', x: 1140, y: 416, w: 95, h: 70, kind: 'spikes' },
      { id: 'c-stal2', x: 1840, y: 318, w: 120, h: 36, kind: 'stalactite' },
      { id: 'c-spikes2', x: 2540, y: 408, w: 100, h: 70, kind: 'spikes' }
    ],
    props: [
      { x: 140, y: 458, kind: 'crypt_pillar' },
      { x: 350, y: 458, kind: 'sign_crouch' },
      { x: 600, y: 458, kind: 'lamp' },
      { x: 860, y: 400, kind: 'crypt_pillar' },
      { x: 1080, y: 400, kind: 'sign_jump' },
      { x: 1380, y: 400, kind: 'lamp' },
      { x: 1740, y: 462, kind: 'sign_crouch' },
      { x: 2050, y: 462, kind: 'crypt_pillar' },
      { x: 2340, y: 390, kind: 'lamp' },
      { x: 2480, y: 390, kind: 'sign_jump' },
      { x: 2770, y: 390, kind: 'crypt_pillar' },
      { x: 3140, y: 422, kind: 'lamp' },
      { x: 3380, y: 410, kind: 'mausoleum', scale: 1.15 }
    ],
    checkpoints: [
      { x: 160, y: 458 },
      { x: 960, y: 400 },
      { x: 1700, y: 462 },
      { x: 2720, y: 390 }
    ]
  }
];

/**
 * Sample walkable ground height at a given world X.
 * Returns null if X falls inside a gap/pit.
 */
export function sampleTerrainY(stage: StageDef, x: number): { y: number; slope: number; kind: string } | null {
  for (const seg of stage.segments) {
    if (x >= seg.x1 && x <= seg.x2) {
      const span = Math.max(1, seg.x2 - seg.x1);
      const t = (x - seg.x1) / span;
      return {
        y: seg.y1 + (seg.y2 - seg.y1) * t,
        slope: (seg.y2 - seg.y1) / span,
        kind: seg.kind || 'solid'
      };
    }
  }
  return null;
}

/**
 * Compute wave height and wave slope for the stormy sea stage.
 */
export function sampleWave(x: number, time: number): { y: number; slope: number } {
  const base = 448;
  const k1 = 0.0095;
  const w1 = 2.05;
  const a1 = 44;

  const k2 = 0.021;
  const w2 = -1.35;
  const a2 = 18;

  const k3 = 0.0045;
  const w3 = 0.9;
  const a3 = 22;

  const y =
    base +
    Math.sin(x * k1 - time * w1) * a1 +
    Math.sin(x * k2 - time * w2) * a2 +
    Math.cos(x * k3 - time * w3) * a3;

  const dy =
    Math.cos(x * k1 - time * w1) * a1 * k1 +
    Math.cos(x * k2 - time * w2) * a2 * k2 -
    Math.sin(x * k3 - time * w3) * a3 * k3;

  return { y, slope: dy };
}
