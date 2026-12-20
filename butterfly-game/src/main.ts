import './style.css';
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  ENVIRONMENT_URL, ENVIRONMENT_TARGET_SIZE, PLAYER_START_XZ, FLY_OFFSET, flyCenter,
  INSECT_MODELS, INSECTS, LEVELS, NET_RADIUS, HUD_POSITION, SPAWN_INTERVAL, COUNTDOWN_SECONDS, EXIT_URL,
} from './config';
import { Banner, Button3D, TitleMenu, IconButton, PauseMenu, InstructionsScreen } from './ui';
import type { InsectType } from './config';
import { Insect, modelCache, pickType, player } from './insects';
import { createNet } from './net';
import { Hud } from './hud';
import { GameAudio } from './audio';
import { Effects } from './effects';
import { createSky, Motes } from './visuals';

// ---------- Renderer / scene / rig ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe4f1fa);
scene.fog = new THREE.Fog(0xe4f1fa, 40, 220);
const sky = createSky();
scene.add(sky);
const motes = new Motes();
scene.add(motes.points);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 600);
camera.position.set(0, 1.6, 0); // standing height (overridden by headset in VR)

// The "rig" lets you move the player around the world later
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true; // must be BEFORE the VR button / animation loop
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x6b8f4e, 1.2));
const sun = new THREE.DirectionalLight(0xffe0b0, 2.6); // warm sunlight
sun.position.set(30, 40, -45);
scene.add(sun);
const rim = new THREE.DirectionalLight(0xb8c8ff, 0.7); // cool fill from the other side
rim.position.set(-30, 20, 40);
scene.add(rim);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Load environment + insect models ----------
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function placePlayer(pos: THREE.Vector3) {
  rig.position.copy(pos);
  flyCenter.copy(rig.position).add(FLY_OFFSET);
  sky.position.copy(rig.position);
  motes.points.position.copy(rig.position);
}

// Find a flat, dry, open patch of ground near the middle of the forest, away from tree trunks
function findSpawnSpot(env: THREE.Object3D, size: THREE.Vector3): THREE.Vector3 {
  const ground: THREE.Object3D[] = [];
  const trunks: number[] = []; // x,z pairs
  let waterY = -Infinity;
  const v = new THREE.Vector3();
  env.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.name.startsWith('grnd')) ground.push(mesh);
    if (mesh.name.startsWith('water')) waterY = new THREE.Box3().setFromObject(mesh).max.y;
    if (mesh.name.startsWith('all_bark')) {
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 4) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        trunks.push(v.x, v.z);
      }
    }
  });
  if (ground.length === 0) ground.push(env);

  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const heightAt = (x: number, z: number): number | null => {
    ray.set(new THREE.Vector3(x, 500, z), down);
    const hit = ray.intersectObjects(ground, true)[0];
    return hit ? hit.point.y : null;
  };
  const trunkDistance = (x: number, z: number) => {
    let best = Infinity;
    for (let i = 0; i < trunks.length; i += 2) {
      const d = Math.hypot(trunks[i] - x, trunks[i + 1] - z);
      if (d < best) best = d;
    }
    return best;
  };

  const range = Math.min(size.x, size.z) * 0.3;
  let best: THREE.Vector3 | null = null;
  let bestScore = Infinity;
  for (let x = PLAYER_START_XZ.x - range; x <= PLAYER_START_XZ.x + range; x += 3) {
    for (let z = PLAYER_START_XZ.z - range; z <= PLAYER_START_XZ.z + range; z += 3) {
      const y = heightAt(x, z);
      if (y === null || y < waterY + 0.2) continue; // skip water and its shore
      const clear = trunkDistance(x, z);
      if (clear < 2.5) continue; // not inside a tree
      const around = [heightAt(x + 1.5, z), heightAt(x - 1.5, z), heightAt(x, z + 1.5), heightAt(x, z - 1.5)];
      let flat = 0;
      for (const h of around) flat = Math.max(flat, h === null ? 5 : Math.abs(h - y));
      const score = Math.hypot(x - PLAYER_START_XZ.x, z - PLAYER_START_XZ.z) * 0.6 + flat * 8 - Math.min(clear, 8);
      if (score < bestScore) {
        bestScore = score;
        best = new THREE.Vector3(x, y, z);
      }
    }
  }
  return best ?? new THREE.Vector3(PLAYER_START_XZ.x, heightAt(PLAYER_START_XZ.x, PLAYER_START_XZ.z) ?? 0, PLAYER_START_XZ.z);
}

// Height of the ground (only meshes named "Ground…") straight below x, z
function groundHeightAt(env: THREE.Object3D, x: number, z: number): number | null {
  const ground: THREE.Object3D[] = [];
  env.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name.toLowerCase().startsWith('ground')) ground.push(o);
  });
  if (ground.length === 0) return null;
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObjects(ground, false)[0];
  return hit ? hit.point.y : null;
}

// The forest brings its own sky dome and distant backdrop (~470 m away):
// see far enough to show them, keep the fog off them, and hide our own simple sky.
// In this forest.glb the ground, tree trunks and props are saved "inside out" (their faces point down/inwards).
// Three.js only draws front faces by default, so you looked straight through the ground (the white floor).
// Drawing both sides fixes that. The sky dome is fine as it is.
function fixInsideOutMeshes(env: THREE.Object3D) {
  env.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.name.startsWith('SkyDome')) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) m.side = THREE.DoubleSide;
  });
}

function useForestSky(env: THREE.Object3D) {
  camera.far = 1000;
  camera.updateProjectionMatrix();
  scene.fog = new THREE.Fog(0xe4f1fa, 80, 500);
  sky.visible = false;
  env.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !/^(SkyDome|Backdrop)/.test(mesh.name)) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) (m as THREE.MeshBasicMaterial).fog = false;
  });
}

async function loadEnvironment() {
  placePlayer(new THREE.Vector3());
  try {
    const env = (await gltfLoader.loadAsync(ENVIRONMENT_URL)).scene;

    // New-style forest: already in real metres, with its own sky and a "PlayerStart" marker.
    // Use it as-is and stand the player on the ground at that marker.
    const start = env.getObjectByName('PlayerStart');
    if (start) {
      scene.add(env);
      env.updateMatrixWorld(true);
      fixInsideOutMeshes(env); // before measuring the ground: raycasts skip back faces
      useForestSky(env);
      const spot = start.getWorldPosition(new THREE.Vector3());
      spot.y = groundHeightAt(env, spot.x, spot.z) ?? spot.y;
      console.log('Player start (PlayerStart marker):', spot);
      placePlayer(spot);
      return;
    }

    // Old-style forest: a small diorama. Scale it up (so you feel small) and centre it on the origin
    const box0 = new THREE.Box3().setFromObject(env);
    const size0 = box0.getSize(new THREE.Vector3());
    const scale = ENVIRONMENT_TARGET_SIZE / Math.max(size0.x, size0.z);
    env.scale.setScalar(scale);
    env.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(env);
    const c = box.getCenter(new THREE.Vector3());
    env.position.set(-c.x, -box.min.y, -c.z);
    env.updateMatrixWorld(true);
    scene.add(env);
    const size = box.getSize(new THREE.Vector3());
    console.log('Environment scale:', scale, 'size (m):', size);

    const spot = findSpawnSpot(env, size);
    console.log('Player start:', spot);
    placePlayer(spot);
  } catch (e) {
    console.warn('Could not load environment, using a flat ground instead', e);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0x4f7a3a }),
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
  }
}

async function loadInsectModels() {
  const urls = new Set(Object.values(INSECT_MODELS).map((d) => d.url));
  for (const url of urls) {
    try {
      modelCache.set(url, await gltfLoader.loadAsync(url));
    } catch (e) {
      console.warn('Insect model failed, using placeholder:', url, e);
    }
  }
}

// ---------- Net + controllers ----------
const net = createNet();
const controllers = [renderer.xr.getController(0), renderer.xr.getController(1)];
controllers.forEach((c) => rig.add(c));

function attachNetToCamera() {
  camera.add(net.group);
  net.group.scale.setScalar(2.5); // bigger reach for desktop testing
  net.group.position.set(0.2, -0.25, -0.2);
}
attachNetToCamera();

renderer.xr.addEventListener('sessionstart', () => {
  net.group.scale.setScalar(1);
  net.group.position.set(0, 0, 0);
  controllers[1].add(net.group); // right controller holds the net
});
renderer.xr.addEventListener('sessionend', () => {
  attachNetToCamera();
});

window.addEventListener('pointermove', (e) => {
  if (renderer.xr.isPresenting) return;
  const x = (e.clientX / window.innerWidth) * 2 - 1;
  const y = -((e.clientY / window.innerHeight) * 2 - 1);
  net.group.position.set(x * 0.6, y * 0.4 - 0.1, -0.2);
});

// ---------- HUD ----------
const hud = new Hud();
camera.add(hud.mesh); // glued to the top-right of your view, in VR too
hud.mesh.position.copy(HUD_POSITION);

// Big countdown / level text and the "next level" button, centred in your view
const banner = new Banner();
camera.add(banner.mesh);
banner.mesh.position.set(0, -0.07, -1.1); // below the scoreboard (top right), never overlapping it
const button = new Button3D();
camera.add(button.mesh);
button.mesh.position.set(0, -0.33, -1.1); // under the banner, with a small gap

// Title screen (Start Game -> level choice, Exit), shown before the game starts
const menu = new TitleMenu(LEVELS.map((l) => l.target));
camera.add(menu.mesh);
menu.mesh.position.set(0, 0, -1.25);
menu.show();

// Instructions screen: shown after choosing a level, before the countdown (Continue starts the game)
const instructions = new InstructionsScreen();
camera.add(instructions.group);
instructions.group.position.set(0, 0, -1.25);

// During the game there is one corner button: Pause (top left).
// Pausing opens the pause menu with Resume and Exit (Exit is only visible there).
const pauseBtn = new IconButton('pause');
camera.add(pauseBtn.mesh);
const pauseMenu = new PauseMenu();
camera.add(pauseMenu.mesh);
pauseMenu.mesh.position.set(0, -0.12, -1.0); // below the scoreboard, so score and time stay readable
const cornerButtons = [pauseBtn];

// Put the Pause button in the top-left corner of the view.
// VR: far into the corner while staying fully visible in a headset, tilted towards your eyes.
// Computer: in the real corners of the window (follows the window size).
const BUTTON_DEPTH = 0.9;               // metres in front of your eyes
const VR_CORNER = { x: 0.42, y: 0.27 };  // ~25 deg left, ~17 deg up: still fully inside a headset's view
const forward = new THREE.Vector3(0, 0, 1);
const toEye = new THREE.Vector3();
let lastLayout = '';
function layoutCornerButtons() {
  const xr = renderer.xr.isPresenting;
  const key = xr ? 'vr' : camera.fov + ':' + camera.aspect;
  if (key === lastLayout) return;
  lastLayout = key;
  let cx = VR_CORNER.x, cy = VR_CORNER.y;
  if (!xr) {
    const halfH = BUTTON_DEPTH * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfW = halfH * camera.aspect;
    cx = halfW - 0.085 - 0.025; // half button width + margin
    cy = halfH - 0.035 - 0.025; // half button height + margin
  }
  const place = (b: IconButton, x: number, y: number) => {
    b.mesh.position.set(x, y, -BUTTON_DEPTH);
    toEye.copy(b.mesh.position).negate().normalize();
    b.mesh.quaternion.setFromUnitVectors(forward, toEye); // face the player
  };
  place(pauseBtn, -cx, cy);     // top left
}
layoutCornerButtons();

// Pointer rays from the VR controllers, only shown while the button is on screen
const rayLines = controllers.map((c) => {
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -3)]),
    new THREE.LineBasicMaterial({ color: 0xffe066 }),
  );
  line.visible = false;
  c.add(line);
  return line;
});
const raycaster = new THREE.Raycaster();
const rotTmp = new THREE.Matrix4();
function controllerRay(c: THREE.Object3D): THREE.Raycaster {
  rotTmp.identity().extractRotation(c.matrixWorld);
  raycaster.ray.origin.setFromMatrixPosition(c.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).applyMatrix4(rotTmp);
  return raycaster;
}
const mouse = new THREE.Vector2(10, 10); // off-screen until the mouse moves
function mouseRay(): THREE.Raycaster {
  raycaster.setFromCamera(mouse, camera);
  return raycaster;
}
window.addEventListener('pointermove', (e) => {
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
});

// ---------- Audio, effects, haptics ----------
const audio = new GameAudio();
audio.setVolume(1); // full volume: players set the loudness with the volume buttons on their headset
const effects = new Effects(scene);
const gamepads: (Gamepad | null)[] = [null, null];
controllers.forEach((c, i) => {
  c.addEventListener('connected', (e) => {
    const data = (e as unknown as { data?: XRInputSource }).data;
    gamepads[i] = data?.gamepad ?? null;
  });
  c.addEventListener('disconnected', () => { gamepads[i] = null; });
});

function haptic(intensity: number, ms: number) {
  // the net is held in controller 1
  const gp = gamepads[1] as unknown as { hapticActuators?: { pulse?: (v: number, d: number) => unknown }[] } | null;
  gp?.hapticActuators?.[0]?.pulse?.(intensity, ms);
}

// Mute music/effects: press M, or squeeze the left grip in VR
window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') audio.toggleMute();
  // P or Escape pauses / resumes on the computer
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    if (state === 'paused') resumeGame();
    else pauseGame();
  }
});
controllers[0].addEventListener('squeezestart', () => { audio.toggleMute(); });

let lastSec = 0;
let hasPrevNet = false;
const prevNet = new THREE.Vector3();

// ---------- Game state ----------
type State = 'ready' | 'instructions' | 'countdown' | 'playing' | 'levelComplete' | 'lost' | 'victory' | 'paused';
let state: State = 'ready';
let levelIndex = 0;
let score = 0;
let timeLeft = LEVELS[0].time;
let spawnTimer = 0;
let countdownLeft = 0;   // seconds left in the "3, 2, 1" countdown
let lastCount = -1;
let startBannerTime = 0; // how long "Start!!" stays on screen
const insects: Insect[] = [];

// The fairy: appears ONE time per game, in ONE randomly chosen level. Catch her = level won.
let fairyLevel = Math.floor(Math.random() * LEVELS.length); // which level (0, 1 or 2) gets the fairy
let fairyAt = -1;        // seconds into the level when she appears (-1 = not in this level)
const FAIRY_MIN_TIME = 8;  // she appears between 8 and 35 seconds into her level
const FAIRY_MAX_TIME = 35;
let levelTime = 0;       // seconds played in the current level
let bannerHideAt = 0;    // hide a short message banner after this many seconds

function clearInsects() {
  for (const i of insects) scene.remove(i.object);
  insects.length = 0;
}

// Step 1: reset the level and show "Level N starts in 3... 2... 1..."
function startCountdown() {
  clearInsects();
  score = 0;
  timeLeft = LEVELS[levelIndex].time;
  state = 'countdown';
  countdownLeft = COUNTDOWN_SECONDS;
  lastCount = -1;
  spawnTimer = 0;
  levelTime = 0;
  button.hide();
  audio.stopMusic();
  // The fairy shows up 8-35 s into her level (early enough that she appears before the target is reached)
  fairyAt = levelIndex === fairyLevel ? FAIRY_MIN_TIME + Math.random() * (FAIRY_MAX_TIME - FAIRY_MIN_TIME) : -1;
}

// A new game, starting at the level chosen on the title screen.
// The fairy appears in one random level from there on (e.g. start at level 2 -> level 2 or 3).
// First the instructions screen; the countdown and timer only start after Continue.
function newGame() {
  levelIndex = menu.level;
  fairyLevel = levelIndex + Math.floor(Math.random() * (LEVELS.length - levelIndex));
  menu.hide();
  state = 'instructions';
  clearInsects(); // a calm, clear view while reading
  instructions.show();
}

// Back to the title screen
// ---------- Pause / Resume / Exit ----------
let pausedFrom: State = 'playing';     // what we were doing before the pause
let hiddenByPause: THREE.Object3D[] = []; // banner / big button hidden behind the pause menu

// Pause works during the whole game (countdown, playing, between levels, after winning or losing).
// Timer, countdown and insects freeze; the pause menu shows Resume and Exit.
function pauseGame() {
  if (state === 'ready' || state === 'instructions' || state === 'paused') return;
  pausedFrom = state;
  state = 'paused';
  if (pausedFrom === 'playing') audio.stopMusic(); // music and birds stop while paused
  pauseBtn.setKind('resume');
  // tidy view: hide the banner and big button behind the menu, show them again on Resume
  hiddenByPause = [banner.mesh, button.mesh].filter((m) => m.visible);
  for (const m of hiddenByPause) m.visible = false;
  pauseMenu.show();
}

function resumeGame() {
  if (state !== 'paused') return;
  state = pausedFrom;
  pauseMenu.hide();
  for (const m of hiddenByPause) m.visible = true;
  hiddenByPause = [];
  pauseBtn.setKind('pause');
  lastCount = -1; // the countdown banner (3, 2, 1) shows again if we paused during it
  hasPrevNet = false; // no 'swoosh' from moving the net while paused
  if (state === 'playing') audio.startMusic(levelIndex);
}

// Exit in the pause menu: stop the game, go back to the title screen and leave to the website
function exitFromPause() {
  pauseMenu.hide();
  hiddenByPause = [];
  pauseBtn.setKind('pause');
  showTitle();
  leaveGame();
}

// "Exit" on the title screen: leave the game and go back to the website.
// In VR this closes the VR view, so you are back on the web page in the headset's browser.
// If EXIT_URL is set in config.ts, the browser then goes to that website.
function leaveGame() {
  const session = renderer.xr.getSession();
  if (session) void session.end();
  if (EXIT_URL) { window.location.href = EXIT_URL; return; }
  if (!session && window.history.length > 1) window.history.back(); // on a computer: back to the previous page
}

function showTitle() {
  state = 'ready';
  clearInsects();
  banner.hide();
  button.hide();
  audio.stopMusic();
  menu.show();
}

// Step 2: countdown finished -> "Start!!" and the clock starts running
function startLevel() {
  state = 'playing';
  lastSec = 0;
  hasPrevNet = false;
  banner.show('Level ' + (levelIndex + 1), 'Start!!', '#7dffb0');
  startBannerTime = 1.2;
  audio.countdown(0);
  audio.startMusic(levelIndex);
}

function goToNextLevel() {
  // Her level ended before she appeared (target reached first)? Then she gets her one chance in the next level.
  if (fairyLevel === levelIndex) fairyLevel = levelIndex + 1;
  levelIndex++;
  startCountdown();
}

// Trigger / mouse click. Between levels only the button works.
function onPress(ray: THREE.Raycaster) {
  audio.init(); // browsers only allow audio after a button press

  // Pause menu open: only its buttons (and the Resume corner button) work
  if (pauseMenu.visible) {
    const r = pauseMenu.click(ray);
    if (r === 'resume' || pauseBtn.hit(ray)) resumeGame();
    if (r === 'exit') exitFromPause();
    return;
  }
  // Pause button (top left, during the game)
  if (pauseBtn.hit(ray)) { pauseGame(); return; }

  switch (state) {
    case 'ready': {
      const action = menu.click(ray);
      if (action === 'start') newGame();
      if (action === 'exit') leaveGame();
      break;
    }
    case 'instructions': {
      if (instructions.click(ray)) {
        instructions.hide();
        startCountdown(); // 3, 2, 1, Start!! -> then the timer runs
      }
      break;
    }
    case 'lost': startCountdown(); break; // retry the same level
    case 'levelComplete': if (button.hit(ray)) goToNextLevel(); break;
    case 'victory': showTitle(); break;
    default: break;
  }
}
controllers.forEach((c) => c.addEventListener('selectstart', () => onPress(controllerRay(c))));
window.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting) return;
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
  onPress(mouseRay());
});

function spawn(type: InsectType) {
  const level = LEVELS[levelIndex];
  const insect = new Insect(type, level.speedMul);
  insects.push(insect);
  scene.add(insect.object);
}

function catchInsect(insect: Insect) {
  const level = LEVELS[levelIndex];
  const def = insect.def;
  const where = insect.object.getWorldPosition(new THREE.Vector3());
  score = Math.max(0, score + def.points); // bad insects take points away (never below 0)
  timeLeft = Math.min(timeLeft + def.timeDelta, level.time + 30);
  scene.remove(insect.object);
  insects.splice(insects.indexOf(insect), 1);

  // effects: particles, floating text, sound, controller rumble
  const bad = def.points < 0 || def.timeDelta < 0;
  effects.burst(where, bad ? 0xff4040 : def.color);
  if (def.points > 0) effects.popup(where, '+' + def.points, '#ffe066');
  else if (def.points < 0) effects.popup(where, String(def.points), '#ff6b6b');
  else if (def.timeDelta !== 0) {
    effects.popup(where, (def.timeDelta > 0 ? '+' : '') + def.timeDelta + ' s', bad ? '#ff6b6b' : '#7dffb0');
  }
  audio.playCatch(insect.type);
  haptic(bad ? 1 : 0.5, bad ? 250 : 80);

  const caughtFairy = insect.type === 'elf';
  if (caughtFairy) {
    effects.popup(where, 'Fairy!', '#fff27a');
    fairyLevel = -1; // she only appears once per game
  }

  // Target score reached, or the fairy caught -> the level ends immediately
  if (state === 'playing' && (caughtFairy || score >= level.target)) {
    const last = levelIndex === LEVELS.length - 1;
    state = last ? 'victory' : 'levelComplete';
    effects.popup(where, last ? 'You win!' : 'Next level!', '#fff27a');
    audio.stopMusic();
    audio.fanfare(last);
    // The game stops: all insects disappear until you press the button
    clearInsects();
    if (last) {
      banner.show(caughtFairy ? 'You caught the fairy!' : 'All levels done!', 'You win!');
    } else {
      banner.show(caughtFairy ? 'You caught the fairy!' : 'Level ' + (levelIndex + 1) + ' complete!', 'Well done!');
      button.show('Go to level ' + (levelIndex + 2) + '  ▶');
    }
  }
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
const netPos = new THREE.Vector3();
const insPos = new THREE.Vector3();
const scaleTmp = new THREE.Vector3();

function messageFor(): string {
  switch (state) {
    case 'ready': return 'Trigger to start';
    case 'countdown': return 'Get ready...';
    case 'instructions': return 'How to play';
    case 'levelComplete': return 'Press the button for level ' + (levelIndex + 2);
    case 'lost': return 'Time up! Trigger = retry';
    case 'victory': return 'You win! Trigger = menu';
    case 'paused': return 'Paused';
    default:
      return 'Catch butterflies!';
  }
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  // Insects fly on the title screen, during the countdown and while playing.
  // Between levels (levelComplete) nothing spawns: the game is paused.
  const level = LEVELS[levelIndex];
  const spawning = state === 'ready' || state === 'countdown' || state === 'playing';
  if (spawning) {
    spawnTimer -= dt;
    if (spawnTimer <= 0 && insects.length < level.maxInsects) {
      spawn(pickType(['gold', 'silver', 'bronze', 'dragonfly', 'wasp', 'fly', 'redwasp', 'brownfly', 'firefly']));
      spawnTimer = SPAWN_INTERVAL;
    }
  }
  camera.getWorldPosition(player.head); // insects steer around the player's head and body
  if (state !== 'paused') for (const i of insects) i.update(dt, t); // frozen while paused
  effects.update(dt);
  motes.update(t);
  banner.update(dt);
  button.update(t);

  // Button hover + VR pointer rays
  layoutCornerButtons(); // (only does work when VR starts/stops or the window size changes)
  hud.mesh.visible = state !== 'ready' && state !== 'instructions'; // no scoreboard on the title / instructions screen
  instructions.update(dt); // insect models on the instructions screen flap and turn
  // Pause button: during the whole game (not on the title screen)
  pauseBtn.visible = state !== 'ready' && state !== 'instructions';
  const xr = renderer.xr.isPresenting;
  const pointing = (test: (r: THREE.Raycaster) => boolean) =>
    xr ? controllers.some((c) => test(controllerRay(c))) : test(mouseRay());
  for (const b of cornerButtons) b.setHover(pointing((r) => b.hit(r)));
  if (instructions.visible) {
    let over: THREE.Raycaster | null = null;
    if (xr) { for (const c of controllers) { const r = controllerRay(c); if (instructions.hit(r)) { over = r; break; } } }
    else over = mouseRay();
    instructions.setHoverFrom(over);
  }
  if (pauseMenu.visible) {
    let over: THREE.Raycaster | null = null;
    if (xr) { for (const c of controllers) { const r = controllerRay(c); if (pauseMenu.hit(r)) { over = r; break; } } }
    else over = mouseRay();
    pauseMenu.setHoverFrom(over);
  }
  // VR pointer beams: always when a menu/panel/big button is open, otherwise only while pointing at a corner button
  const modalUi = button.visible || menu.visible || pauseMenu.visible || instructions.visible;
  if (menu.visible) {
    let pick: ReturnType<typeof menu.pick> = null;
    if (renderer.xr.isPresenting) {
      for (const c of controllers) { pick = menu.pick(controllerRay(c)); if (pick) break; }
    } else pick = menu.pick(mouseRay());
    menu.setHover(pick ? pick.id : null);
  }
  rayLines.forEach((l, i) => {
    l.visible = xr && (modalUi || cornerButtons.some((b) => b.hit(controllerRay(controllers[i]))));
  });
  if (button.visible) {
    button.setHover(renderer.xr.isPresenting
      ? controllers.some((c) => button.hit(controllerRay(c)))
      : button.hit(mouseRay()));
  }

  if (state === 'countdown') {
    countdownLeft -= dt;
    const n = Math.ceil(countdownLeft);
    if (n !== lastCount && n > 0) {
      lastCount = n;
      banner.show('Level ' + (levelIndex + 1) + ' starts in', String(n));
      audio.countdown(n);
    }
    if (countdownLeft <= 0) startLevel();
  }

  if (state === 'playing') {
    levelTime += dt;
    // Time for the fairy to appear?
    if (fairyAt >= 0 && levelTime >= fairyAt) {
      fairyAt = -1;
      fairyLevel = -1; // her one appearance in this game: she never spawns again (also not after a retry)
      spawn('elf');
      banner.show('A fairy appeared!', 'Catch her!', '#ffd6f5');
      bannerHideAt = levelTime + 2.5;
      audio.countdown(0);
    }
    if (bannerHideAt > 0 && levelTime >= bannerHideAt) {
      bannerHideAt = 0;
      banner.hide();
    }
    if (startBannerTime > 0) {
      startBannerTime -= dt;
      if (startBannerTime <= 0) banner.hide();
    }
    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      state = 'lost';
      banner.show('Time is up!', 'Try again', '#ff8a8a');
      audio.stopMusic();
      audio.lose();
      haptic(1, 400);
    }

    // Catch detection: distance from net opening to each insect
    net.catchPoint.getWorldPosition(netPos);
    if (hasPrevNet && dt > 0) audio.swoosh(prevNet.distanceTo(netPos) / dt);
    prevNet.copy(netPos);
    hasPrevNet = true;
    const sec = Math.ceil(timeLeft);
    if (sec !== lastSec && sec <= 10 && sec > 0) audio.tick(sec);
    lastSec = sec;
    const radius = NET_RADIUS * net.group.getWorldScale(scaleTmp).x;
    for (const insect of [...insects]) {
      insect.object.getWorldPosition(insPos);
      if (netPos.distanceTo(insPos) < radius + INSECTS[insect.type].size * 0.5) {
        catchInsect(insect);
        if (state !== 'playing') break;
      }
    }
  }

  hud.draw(levelIndex + 1, score, LEVELS[levelIndex].target, timeLeft, LEVELS[levelIndex].time, messageFor());
  renderer.render(scene, camera);
}

await Promise.all([loadEnvironment(), loadInsectModels()]);
renderer.setAnimationLoop(animate);
