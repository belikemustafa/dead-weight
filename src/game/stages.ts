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
  kind: 'pit' | 'manhole' | 'spikes' | 'tombstone' | 'stalactite' | 'buoy' | 'low_arch' | 'rock' | 'branch';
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
  // STAGE 1: GLOOMSHIRE LANE (Long 7,400px Victorian Village Obstacle Course!)
  // =========================================================================
  {
    id: 'gloomshire-lane',
    index: 0,
    name: 'Gloomshire Lane',
    subtitle: 'Act I · Cobblestone Procession',
    biome: 'village',
    description:
      'A long twilight procession through Gloomshire! Leap over fallen boulders and open graves, duck beneath low crooked branches and stone arches, and keep Lord Pendelton balanced.',
    tip: 'Jump TOGETHER over boulders & pits (▲), and hold DUCK (▼) together to slide beneath low arches and branches!',
    length: 7500,
    startX: 160,
    finishX: 7220,
    gravity: 1030,
    baseSpeed: 210,
    segments: [
      // Section 1: Opening lane with first boulder + gentle hill
      { x1: -200, y1: 420, x2: 960, y2: 420, kind: 'solid' },
      // Pit 1 (960..1055)
      { x1: 1055, y1: 420, x2: 1620, y2: 420, kind: 'solid' },
      // Cobblestone rise & plateau with low arch
      { x1: 1620, y1: 420, x2: 1840, y2: 375, kind: 'solid' },
      { x1: 1840, y1: 375, x2: 2420, y2: 375, kind: 'solid' },
      // Pit 2 (2420..2520)
      { x1: 2520, y1: 375, x2: 2940, y2: 375, kind: 'solid' },
      // Downhill cobblestone steps into sunken alley
      { x1: 2940, y1: 375, x2: 3120, y2: 430, kind: 'solid' },
      { x1: 3120, y1: 430, x2: 3760, y2: 430, kind: 'solid' },
      // Pit 3 (3760..3860)
      { x1: 3860, y1: 430, x2: 4300, y2: 430, kind: 'solid' },
      // Arched bridge over fog canal
      { x1: 4300, y1: 430, x2: 4540, y2: 360, kind: 'solid' },
      { x1: 4540, y1: 360, x2: 4820, y2: 360, kind: 'solid' },
      { x1: 4820, y1: 360, x2: 5060, y2: 420, kind: 'solid' },
      { x1: 5060, y1: 420, x2: 5420, y2: 420, kind: 'solid' },
      // Pit 4 — spiked iron sewer (5420..5525)
      { x1: 5525, y1: 410, x2: 6120, y2: 410, kind: 'solid' },
      // Pit 5 — open cemetery trench (6120..6220)
      { x1: 6220, y1: 410, x2: 6560, y2: 410, kind: 'solid' },
      // Final climb to Cemetery Gate & Family Mausoleum
      { x1: 6560, y1: 410, x2: 6780, y2: 370, kind: 'solid' },
      { x1: 6780, y1: 370, x2: 7550, y2: 370, kind: 'solid' }
    ],
    hazards: [
      // Section 1: First boulder (jump!) + open manhole pit
      { id: 'v-rock1', x: 540, y: 420, w: 50, h: 36, kind: 'rock' },
      { id: 'v-pit1', x: 960, y: 420, w: 95, h: 120, kind: 'manhole' },
      // Section 2: Low gnarled branch (duck!) + boulder
      { id: 'v-branch1', x: 1320, y: 316, w: 125, h: 34, kind: 'branch' },
      // Section 3: Plateau low stone archway (duck!) + boulder + open grave pit
      { id: 'v-arch1', x: 1990, y: 271, w: 120, h: 34, kind: 'low_arch' },
      { id: 'v-rock2', x: 2255, y: 375, w: 52, h: 38, kind: 'rock' },
      { id: 'v-pit2', x: 2420, y: 375, w: 100, h: 120, kind: 'pit' },
      // Section 4: Rock pair + low branch in sunken alley + pit 3
      { id: 'v-rock3', x: 2740, y: 375, w: 48, h: 36, kind: 'rock' },
      { id: 'v-rock4', x: 3320, y: 430, w: 56, h: 42, kind: 'rock' },
      { id: 'v-branch2', x: 3530, y: 326, w: 125, h: 34, kind: 'branch' },
      { id: 'v-pit3', x: 3760, y: 430, w: 100, h: 120, kind: 'manhole' },
      // Section 5: Rock after pit + low arch on top of bridge!
      { id: 'v-rock5', x: 4070, y: 430, w: 52, h: 38, kind: 'rock' },
      { id: 'v-arch2', x: 4620, y: 256, w: 125, h: 34, kind: 'low_arch' },
      // Section 6: Rock + spiked trench + double-obstacle gauntlet
      { id: 'v-rock6', x: 5220, y: 420, w: 54, h: 40, kind: 'rock' },
      { id: 'v-pit4', x: 5420, y: 422, w: 105, h: 80, kind: 'spikes' },
      { id: 'v-branch3', x: 5720, y: 306, w: 135, h: 34, kind: 'branch' },
      { id: 'v-rock7', x: 5975, y: 410, w: 54, h: 40, kind: 'rock' },
      { id: 'v-pit5', x: 6120, y: 410, w: 100, h: 120, kind: 'pit' },
      // Final stretch: low cemetery arch + last boulder
      { id: 'v-arch3', x: 6365, y: 306, w: 120, h: 34, kind: 'low_arch' },
      { id: 'v-rock8', x: 6940, y: 370, w: 50, h: 38, kind: 'rock' }
    ],
    props: [
      { x: 90, y: 420, kind: 'tower', scale: 1.0 },
      { x: 245, y: 420, kind: 'villager_f' },
      { x: 325, y: 420, kind: 'villager_m' },
      { x: 445, y: 420, kind: 'sign_jump' },
      { x: 750, y: 420, kind: 'house', scale: 0.95 },
      { x: 890, y: 420, kind: 'sign_jump' },
      { x: 1180, y: 420, kind: 'tree' },
      { x: 1250, y: 420, kind: 'sign_crouch' },
      { x: 1520, y: 420, kind: 'villager_elder' },
      { x: 1915, y: 375, kind: 'sign_crouch' },
      { x: 2145, y: 375, kind: 'lamp' },
      { x: 2630, y: 375, kind: 'house', scale: 1.0 },
      { x: 2850, y: 375, kind: 'villager_f' },
      { x: 3190, y: 430, kind: 'tower', scale: 1.05 },
      { x: 3465, y: 430, kind: 'sign_crouch' },
      { x: 3960, y: 430, kind: 'villager_m' },
      { x: 4210, y: 430, kind: 'lamp' },
      { x: 4480, y: 375, kind: 'fence' },
      { x: 4565, y: 360, kind: 'sign_crouch' },
      { x: 4950, y: 392, kind: 'dead_tree' },
      { x: 5140, y: 420, kind: 'villager_elder' },
      { x: 5355, y: 420, kind: 'sign_jump' },
      { x: 5645, y: 410, kind: 'sign_crouch' },
      { x: 5890, y: 410, kind: 'tower', scale: 1.0 },
      { x: 6295, y: 410, kind: 'sign_crouch' },
      { x: 6680, y: 388, kind: 'dead_tree' },
      { x: 6840, y: 370, kind: 'lamp' },
      { x: 7060, y: 370, kind: 'villager_f' },
      { x: 7115, y: 370, kind: 'villager_m' },
      { x: 7250, y: 370, kind: 'mausoleum', scale: 1.05 }
    ],
    checkpoints: [
      { x: 160, y: 420 },
      { x: 1150, y: 420 },
      { x: 2620, y: 375 },
      { x: 3960, y: 430 },
      { x: 5120, y: 420 },
      { x: 6280, y: 410 }
    ]
  },

  // =========================================================================
  // STAGE 2: FROSTPEAK PASS (Long 7,800px Alpine Ski Slope — boulders, jumps, low pine branches!)
  // =========================================================================
  {
    id: 'frostpeak-pass',
    index: 1,
    name: 'Frostpeak Pass',
    subtitle: 'Act II · Alpine Ski Descent',
    biome: 'snow',
    description:
      'Glide down the haunted mountain on wooden skis! Launch off ski ramps over frozen pits & angel statues, hop snow boulders, and tuck under low snow-laden pine boughs.',
    tip: 'Jump TOGETHER off ramps & over rocks (▲), hold DUCK (▼) to tuck beneath low frozen branches, and hold ◀ to brake gently!',
    length: 7900,
    startX: 160,
    finishX: 7600,
    usesSkis: true,
    gravity: 940,
    baseSpeed: 235,
    autoGlideSpeed: 92,
    segments: [
      { x1: -200, y1: 300, x2: 860, y2: 365, kind: 'ice' },
      // Ramp 1
      { x1: 860, y1: 365, x2: 1050, y2: 325, kind: 'ramp' },
      // Gap 1 (1050..1155)
      { x1: 1155, y1: 380, x2: 2040, y2: 445, kind: 'ice' },
      // Ramp 2
      { x1: 2040, y1: 445, x2: 2230, y2: 400, kind: 'ramp' },
      // Gap 2 (2230..2340)
      { x1: 2340, y1: 455, x2: 3260, y2: 520, kind: 'ice' },
      // Flat glacier shelf with crouch branch + boulders
      { x1: 3260, y1: 520, x2: 3920, y2: 520, kind: 'ice' },
      // Crevasse Gap 3 (3920..4025)
      { x1: 4025, y1: 520, x2: 4860, y2: 590, kind: 'ice' },
      // Ramp 3
      { x1: 4860, y1: 590, x2: 5050, y2: 540, kind: 'ramp' },
      // Gap 4 (5050..5165)
      { x1: 5165, y1: 595, x2: 6120, y2: 650, kind: 'ice' },
      // Final Ski Ramp 4
      { x1: 6120, y1: 650, x2: 6310, y2: 600, kind: 'ramp' },
      // Gap 5 (6310..6420)
      { x1: 6420, y1: 650, x2: 7950, y2: 650, kind: 'ice' }
    ],
    hazards: [
      { id: 's-rock1', x: 560, y: 344, w: 50, h: 36, kind: 'rock' },
      { id: 's-tomb1', x: 1072, y: 382, w: 58, h: 68, kind: 'tombstone' },
      { id: 's-branch1', x: 1520, y: 306, w: 130, h: 34, kind: 'branch' },
      { id: 's-rock2', x: 1810, y: 428, w: 52, h: 38, kind: 'rock' },
      { id: 's-tomb2', x: 2255, y: 455, w: 60, h: 70, kind: 'tombstone' },
      { id: 's-rock3', x: 2740, y: 484, w: 54, h: 40, kind: 'rock' },
      { id: 's-branch2', x: 3460, y: 416, w: 140, h: 34, kind: 'branch' },
      { id: 's-rock4', x: 3740, y: 520, w: 52, h: 38, kind: 'rock' },
      { id: 's-pit3', x: 3920, y: 520, w: 105, h: 120, kind: 'pit' },
      { id: 's-branch3', x: 4380, y: 446, w: 135, h: 34, kind: 'branch' },
      { id: 's-tomb3', x: 5075, y: 598, w: 62, h: 72, kind: 'tombstone' },
      { id: 's-rock5', x: 5560, y: 618, w: 54, h: 40, kind: 'rock' },
      { id: 's-branch4', x: 5840, y: 530, w: 130, h: 34, kind: 'branch' },
      { id: 's-tomb4', x: 6335, y: 652, w: 62, h: 72, kind: 'tombstone' },
      { id: 's-rock6', x: 6780, y: 650, w: 54, h: 40, kind: 'rock' },
      { id: 's-branch5', x: 7060, y: 546, w: 140, h: 34, kind: 'branch' }
    ],
    props: [
      { x: 260, y: 325, kind: 'dead_tree' },
      { x: 800, y: 360, kind: 'sign_jump' },
      { x: 1100, y: 392, kind: 'statue' },
      { x: 1445, y: 402, kind: 'sign_crouch' },
      { x: 1970, y: 440, kind: 'sign_jump' },
      { x: 2285, y: 465, kind: 'statue' },
      { x: 2960, y: 498, kind: 'dead_tree' },
      { x: 3390, y: 520, kind: 'sign_crouch' },
      { x: 3860, y: 520, kind: 'sign_jump' },
      { x: 4310, y: 544, kind: 'sign_crouch' },
      { x: 4800, y: 586, kind: 'sign_jump' },
      { x: 5105, y: 608, kind: 'statue' },
      { x: 5770, y: 630, kind: 'sign_crouch' },
      { x: 6060, y: 646, kind: 'sign_jump' },
      { x: 6990, y: 650, kind: 'sign_crouch' },
      { x: 7380, y: 650, kind: 'lamp' },
      { x: 7630, y: 650, kind: 'mausoleum', scale: 1.05 }
    ],
    checkpoints: [
      { x: 160, y: 315 },
      { x: 1320, y: 392 },
      { x: 2540, y: 468 },
      { x: 3320, y: 520 },
      { x: 4160, y: 530 },
      { x: 5340, y: 605 },
      { x: 6560, y: 650 }
    ]
  },

  // =========================================================================
  // STAGE 3: BLACKWATER CROSSING (Long 6,600px Stormy Steamboat Voyage!)
  // =========================================================================
  {
    id: 'blackwater-crossing',
    index: 2,
    name: 'Blackwater Crossing',
    subtitle: 'Act III · Stormy Steamboat',
    biome: 'sea',
    description:
      'Sail a pitching Victorian steamboat across a long stormy crossing! Duck under low swinging sea-lanterns & ship booms, ride giant swells, and catch Lord Pendelton mid-air.',
    tip: 'When a wave tilts the boat, the higher pallbearer should DUCK (▼). Duck TOGETHER under low hanging sea lanterns!',
    length: 6700,
    startX: 180,
    finishX: 6420,
    isBoat: true,
    waterLevel: 440,
    gravity: 980,
    baseSpeed: 195,
    segments: [{ x1: 6260, y1: 390, x2: 6850, y2: 390, kind: 'solid' }],
    hazards: [
      { id: 'b-buoy1', x: 960, y: 300, w: 68, h: 36, kind: 'buoy' },
      { id: 'b-buoy2', x: 1760, y: 296, w: 72, h: 36, kind: 'buoy' },
      { id: 'b-buoy3', x: 2620, y: 300, w: 72, h: 36, kind: 'buoy' },
      { id: 'b-buoy4', x: 3500, y: 294, w: 76, h: 36, kind: 'buoy' },
      { id: 'b-buoy5', x: 4380, y: 298, w: 76, h: 36, kind: 'buoy' },
      { id: 'b-buoy6', x: 5280, y: 295, w: 76, h: 36, kind: 'buoy' },
      { id: 'b-buoy7', x: 5920, y: 300, w: 72, h: 36, kind: 'buoy' }
    ],
    props: [
      { x: 6340, y: 390, kind: 'lamp' },
      { x: 6470, y: 390, kind: 'mausoleum', scale: 1.05 }
    ],
    checkpoints: [
      { x: 180, y: 390 },
      { x: 1360, y: 390 },
      { x: 2220, y: 390 },
      { x: 3120, y: 390 },
      { x: 4020, y: 390 },
      { x: 4920, y: 390 },
      { x: 5640, y: 390 }
    ]
  },

  // =========================================================================
  // STAGE 4: THE FLOODED CRYPT (Long 7,600px Subterranean Obstacle Course!)
  // =========================================================================
  {
    id: 'flooded-crypt',
    index: 3,
    name: 'The Flooded Crypt',
    subtitle: 'Act IV · Subterranean Vault',
    biome: 'crypt',
    description:
      'A sprawling subterranean catacomb! Wade through flooded channels, crouch together beneath jagged stalactite ceilings, hop cavern boulders, and leap spiked wrought-iron pits.',
    tip: 'Crouch TOGETHER (▼) under jagged stalactites and leap TOGETHER (▲) over boulders & iron fence pits!',
    length: 7700,
    startX: 160,
    finishX: 7400,
    waterLevel: 438,
    gravity: 1030,
    baseSpeed: 205,
    segments: [
      // Flooded entry channel
      { x1: -200, y1: 458, x2: 1120, y2: 458, kind: 'water_floor' },
      // Climb onto brick terrace 1
      { x1: 1120, y1: 458, x2: 1280, y2: 400, kind: 'solid' },
      { x1: 1280, y1: 400, x2: 1920, y2: 400, kind: 'solid' },
      // Spiked iron pit 1 (1920..2020)
      { x1: 2020, y1: 400, x2: 2640, y2: 400, kind: 'solid' },
      // Drop into flooded tunnel 2
      { x1: 2640, y1: 400, x2: 2800, y2: 462, kind: 'water_floor' },
      { x1: 2800, y1: 462, x2: 3760, y2: 462, kind: 'water_floor' },
      // Rise onto high mossy catwalk
      { x1: 3760, y1: 462, x2: 3940, y2: 390, kind: 'solid' },
      { x1: 3940, y1: 390, x2: 4560, y2: 390, kind: 'solid' },
      // Spiked iron pit 2 (4560..4665)
      { x1: 4665, y1: 390, x2: 5260, y2: 390, kind: 'solid' },
      // Flooded basin 3
      { x1: 5260, y1: 390, x2: 5420, y2: 458, kind: 'water_floor' },
      { x1: 5420, y1: 458, x2: 6160, y2: 458, kind: 'water_floor' },
      // Climb to final sanctuary
      { x1: 6160, y1: 458, x2: 6320, y2: 400, kind: 'solid' },
      { x1: 6320, y1: 400, x2: 6680, y2: 400, kind: 'solid' },
      // Spiked pit 3 (6680..6780)
      { x1: 6780, y1: 400, x2: 7750, y2: 400, kind: 'solid' }
    ],
    hazards: [
      // Section 1: Stalactite + mossy rock in water
      { id: 'c-stal1', x: 520, y: 354, w: 130, h: 34, kind: 'stalactite' },
      { id: 'c-rock1', x: 860, y: 458, w: 50, h: 36, kind: 'rock' },
      // Section 2: Brick terrace boulders + stalactite + spiked pit
      { id: 'c-rock2', x: 1480, y: 400, w: 52, h: 38, kind: 'rock' },
      { id: 'c-stal2', x: 1690, y: 296, w: 120, h: 34, kind: 'stalactite' },
      { id: 'c-spikes1', x: 1920, y: 414, w: 100, h: 70, kind: 'spikes' },
      // Section 3: Post-pit boulder + flooded low ceiling gauntlet
      { id: 'c-rock3', x: 2320, y: 400, w: 54, h: 40, kind: 'rock' },
      { id: 'c-stal3', x: 3040, y: 358, w: 145, h: 34, kind: 'stalactite' },
      { id: 'c-rock4', x: 3360, y: 462, w: 50, h: 36, kind: 'rock' },
      { id: 'c-stal4', x: 3540, y: 358, w: 125, h: 34, kind: 'stalactite' },
      // Section 4: Catwalk boulder + stalactite + spiked pit 2
      { id: 'c-rock5', x: 4140, y: 390, w: 54, h: 40, kind: 'rock' },
      { id: 'c-stal5', x: 4330, y: 286, w: 125, h: 34, kind: 'stalactite' },
      { id: 'c-spikes2', x: 4560, y: 404, w: 105, h: 70, kind: 'spikes' },
      // Section 5: Boulder + basin stalactites + final spiked pit
      { id: 'c-rock6', x: 4940, y: 390, w: 54, h: 40, kind: 'rock' },
      { id: 'c-stal6', x: 5620, y: 354, w: 140, h: 34, kind: 'stalactite' },
      { id: 'c-rock7', x: 5940, y: 458, w: 52, h: 38, kind: 'rock' },
      { id: 'c-stal7', x: 6430, y: 296, w: 125, h: 34, kind: 'stalactite' },
      { id: 'c-spikes3', x: 6680, y: 414, w: 100, h: 70, kind: 'spikes' },
      { id: 'c-rock8', x: 7060, y: 400, w: 52, h: 38, kind: 'rock' }
    ],
    props: [
      { x: 140, y: 458, kind: 'crypt_pillar' },
      { x: 450, y: 458, kind: 'sign_crouch' },
      { x: 1040, y: 458, kind: 'lamp' },
      { x: 1380, y: 400, kind: 'crypt_pillar' },
      { x: 1625, y: 400, kind: 'sign_crouch' },
      { x: 1860, y: 400, kind: 'sign_jump' },
      { x: 2180, y: 400, kind: 'lamp' },
      { x: 2965, y: 462, kind: 'sign_crouch' },
      { x: 3260, y: 462, kind: 'crypt_pillar' },
      { x: 3990, y: 390, kind: 'lamp' },
      { x: 4265, y: 390, kind: 'sign_crouch' },
      { x: 4500, y: 390, kind: 'sign_jump' },
      { x: 4820, y: 390, kind: 'crypt_pillar' },
      { x: 5545, y: 458, kind: 'sign_crouch' },
      { x: 6080, y: 458, kind: 'lamp' },
      { x: 6365, y: 400, kind: 'sign_crouch' },
      { x: 6620, y: 400, kind: 'sign_jump' },
      { x: 6930, y: 400, kind: 'lamp' },
      { x: 7430, y: 400, kind: 'mausoleum', scale: 1.15 }
    ],
    checkpoints: [
      { x: 160, y: 458 },
      { x: 1340, y: 400 },
      { x: 2140, y: 400 },
      { x: 3240, y: 462 },
      { x: 4020, y: 390 },
      { x: 4820, y: 390 },
      { x: 6260, y: 412 }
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
  const k1 = 0.0085;
  const w1 = 1.75;
  const a1 = 36;

  const k2 = 0.019;
  const w2 = -1.15;
  const a2 = 14;

  const k3 = 0.0042;
  const w3 = 0.75;
  const a3 = 18;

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
