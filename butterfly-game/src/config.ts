import * as THREE from 'three';

export type InsectType = 'gold' | 'silver' | 'bronze' | 'dragonfly' | 'elf' | 'wasp' | 'fly' | 'redwasp' | 'brownfly' | 'firefly';

export interface InsectDef {
  color: number;
  points: number;      // score added (negative = you lose points)
  timeDelta: number;   // seconds added (+) or removed (-)
  speed: number;       // metres / second
  size: number;        // body scale in metres (also used for catch tolerance)
  wingSpan: number;    // placeholder wing length
  flapSpeed: number;
  weight: number;      // how often it spawns, compared to the others (higher = more often)
}

// Values taken from the game concept PDF
export const INSECTS: Record<InsectType, InsectDef> = {
  gold:      { color: 0xffb81c, points: 5, timeDelta: 0,  speed: 2.2, size: 0.18, wingSpan: 0.16, flapSpeed: 14, weight: 1.45 }, // rare: 1 in 10 butterflies
  silver:    { color: 0xc0c0c8, points: 3, timeDelta: 0,  speed: 1.8, size: 0.18, wingSpan: 0.16, flapSpeed: 12, weight: 5.5 },  // more silver butterflies (was 4.3)
  bronze:    { color: 0xe0561b, points: 1, timeDelta: 0,  speed: 1.4, size: 0.18, wingSpan: 0.16, flapSpeed: 10, weight: 6.4 },  // the most common insect
  dragonfly: { color: 0x7fd6a8, points: 0, timeDelta: 3,  speed: 3.0, size: 0.25, wingSpan: 0.22, flapSpeed: 30, weight: 2.15 }, // +3 seconds
  firefly:   { color: 0xffe066, points: 0, timeDelta: 1,  speed: 1.6, size: 0.15, wingSpan: 0.06, flapSpeed: 35, weight: 2.15 }, // +1 second
  wasp:      { color: 0xf2c200, points: -3, timeDelta: 0, speed: 2.6, size: 0.12, wingSpan: 0.07, flapSpeed: 40, weight: 2.3 }, // normal wasp: -3 points
  fly:       { color: 0x555555, points: 0, timeDelta: -3, speed: 3.0, size: 0.12, wingSpan: 0.05, flapSpeed: 45, weight: 2.0 }, // normal fly: -3 seconds
  redwasp:   { color: 0xd81e1e, points: -5, timeDelta: 0, speed: 2.6, size: 0.12, wingSpan: 0.07, flapSpeed: 40, weight: 1.2 }, // red angry wasp: -5 points, a bit rarer (was 1.6)
  brownfly:  { color: 0x6b3a1e, points: 0, timeDelta: -5, speed: 3.0, size: 0.12, wingSpan: 0.05, flapSpeed: 45, weight: 1.15 }, // brown fly: -5 seconds
  elf:       { color: 0xfff27a, points: 0, timeDelta: 0,  speed: 2.4, size: 0.3,  wingSpan: 0.14, flapSpeed: 18, weight: 0 }, // the fairy: appears once per game, catch her = level won
};

// All insects fly at this fraction of their speed above (lower = slower, easier to follow).
// 0.7 = 30% slower than before. The levels still get faster with speedMul below.
export const INSECT_SPEED = 0.7;

// Good insects (butterflies, dragonfly, firefly) are about 73% of all spawns, bad ones about 27%.

export interface LevelDef { target: number; time: number; speedMul: number; maxInsects: number; }

export const LEVELS: LevelDef[] = [
  { target: 15, time: 90, speedMul: 1.0, maxInsects: 9 },
  { target: 30, time: 90, speedMul: 1.25, maxInsects: 11 },
  { target: 50, time: 90, speedMul: 1.5, maxInsects: 14 },
];

// Website to open when the player presses Exit on the title screen.
// Leave empty ('') to just close VR and stay on (or go back to) the current web page.
export const EXIT_URL = '';

// Seconds between two new insects (higher = fewer insects appear)
export const SPAWN_INTERVAL = 1.0;
// Length of the "3, 2, 1" countdown before each level, in seconds
export const COUNTDOWN_SECONDS = 3;

// ---- Tweak these to fit YOUR forest model ----
export const ENVIRONMENT_URL = '/models/forest.glb';
// Only for OLD forests without a "PlayerStart" marker: they are auto-scaled so their longest side becomes this many metres.
// (Your new forest.glb is already in real metres and has a PlayerStart, so it is used as-is.)
export const ENVIRONMENT_TARGET_SIZE = 70; // bigger forest = you feel smaller (trees ~18 m tall)
// Where the player stands, relative to the (centred) forest, in metres (x, z). The height is found automatically.
export const PLAYER_START_XZ = { x: 0, z: 0 };

// Insects fly in a box: centre = player position + FLY_OFFSET, half-size = FLY_HALF_SIZE.
export const FLY_OFFSET = new THREE.Vector3(0, 1.3, -0.8);
export const FLY_HALF_SIZE = new THREE.Vector3(3.2, 1.2, 3.2); // insects stay within a few metres of you
export const flyCenter = new THREE.Vector3(); // filled in by main.ts once the ground height is known

export interface ModelDef {
  url: string;
  length: number;   // the model's longest dimension is scaled to this many metres
  yaw: number;      // radians; set to Math.PI if the insect flies backwards
  tint?: number;    // multiply colour onto textured materials
  clip?: string;    // animation clip to loop (falls back to the first clip)
}

const GOLD = '/models/insects/butterflygold.glb';
const SILVER = '/models/insects/butterflysilver.glb';
const BRONZE = '/models/insects/butterflybronze.glb';
// "length" = how big each insect is in metres. Lower these to make insects smaller.
export const INSECT_MODELS: Partial<Record<InsectType, ModelDef>> = {
  gold:      { url: GOLD, length: 0.18, yaw: 0, clip: 'Fly' },
  silver:    { url: SILVER, length: 0.18, yaw: 0, clip: 'Fly' },
  bronze:    { url: BRONZE, length: 0.18, yaw: 0, clip: 'Fly' },
  dragonfly: { url: '/models/insects/dragonfly.glb', length: 0.2, yaw: 0, clip: 'Fly' },
  wasp:      { url: '/models/insects/wasp.glb', length: 0.13, yaw: 0, clip: 'Fly' },
  fly:       { url: '/models/insects/fly.glb', length: 0.17, yaw: 0, clip: 'Fly' },      // body ~11 cm, like the wasps (was 6 cm: too small to see)
  redwasp:   { url: '/models/insects/redwasp.glb', length: 0.13, yaw: 0, clip: 'Fly' },
  brownfly:  { url: '/models/insects/brownfly.glb', length: 0.17, yaw: 0, clip: 'Fly' }, // body ~11 cm, like the wasps (was 6 cm: too small to see)
  firefly:   { url: '/models/insects/firefly.glb', length: 0.11, yaw: 0, clip: 'Fly' },
  elf:       { url: '/models/insects/fairy.glb', length: 0.3, yaw: 0, clip: 'Fly' },
};

export const NET_RADIUS = 0.3;

// Scoreboard position relative to your head (x right, y up, z forward is negative): top-right of your view
export const HUD_POSITION = new THREE.Vector3(0.3, 0.185, -0.9); // top right; the countdown banner sits below it, so they never overlap
