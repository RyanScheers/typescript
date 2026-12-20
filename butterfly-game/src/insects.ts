import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { INSECTS, INSECT_MODELS, FLY_HALF_SIZE, flyCenter, INSECT_SPEED } from './config';
import type { InsectDef, InsectType } from './config';
import { glowTexture } from './visuals';

// Loaded Blender models by url, filled in by main.ts
export const modelCache = new Map<string, GLTF>();
const tintCache = new Map<string, THREE.Material>();
const haloMaterials = new Map<InsectType, THREE.SpriteMaterial>();
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const yAngle = (q: THREE.Quaternion) => 2 * Math.atan2(q.y, q.w);

const wingGeo = new THREE.PlaneGeometry(1, 1);
wingGeo.translate(0.5, 0, 0); // pivot on the inner edge
const bodyGeo = new THREE.CapsuleGeometry(0.02, 0.12, 4, 8);
bodyGeo.rotateX(Math.PI / 2);
const materials = new Map<InsectType, THREE.MeshStandardMaterial>();

function material(type: InsectType): THREE.MeshStandardMaterial {
  let m = materials.get(type);
  if (!m) {
    const color = INSECTS[type].color;
    m = new THREE.MeshStandardMaterial({
      color, side: THREE.DoubleSide, emissive: type === 'elf' ? color : 0x000000,
      emissiveIntensity: 0.6, roughness: 0.8,
    });
    materials.set(type, m);
  }
  return m;
}

function haloMaterial(type: InsectType): THREE.SpriteMaterial {
  let m = haloMaterials.get(type);
  if (!m) {
    const bad = INSECTS[type].points < 0 || INSECTS[type].timeDelta < 0;
    m = new THREE.SpriteMaterial({
      map: glowTexture(), color: bad ? 0xff3a3a : INSECTS[type].color, transparent: true,
      opacity: bad ? 0.35 : 0.75, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    haloMaterials.set(type, m);
  }
  return m;
}

export function pickType(allowed: InsectType[]): InsectType {
  const total = allowed.reduce((s, t) => s + INSECTS[t].weight, 0);
  let r = Math.random() * total;
  for (const t of allowed) {
    r -= INSECTS[t].weight;
    if (r <= 0) return t;
  }
  return allowed[0];
}

const tmp = new THREE.Vector3();
const look = new THREE.Vector3();
const near = new THREE.Vector3();
const away = new THREE.Vector3();

// ---------- Keep insects out of the player ----------
// The player is treated as an upright capsule: from just above the head down to the knees.
// main.ts copies the camera (= head) position into player.head every frame.
export const player = { head: new THREE.Vector3(0, 1.6, 0) };
const BODY_UP = 0.25;    // capsule top, metres above the eyes
const BODY_DOWN = 1.3;   // capsule bottom, metres below the eyes
const AVOID_START = 0.7; // closer than this: insects start to curve away
const AVOID_SOFT = 0.4;  // closer than this: gently pushed back out (when the player leans or steps into an insect)
const AVOID_MIN = 0.25;  // hard limit: never closer than this to the head / body

/** distance from p to the player's capsule; also leaves the closest capsule point in `near` */
function playerDistance(p: THREE.Vector3): number {
  const h = player.head;
  near.set(h.x, THREE.MathUtils.clamp(p.y, h.y - BODY_DOWN, h.y + BODY_UP), h.z);
  return p.distanceTo(near);
}

export class Insect {
  readonly type: InsectType;
  readonly def: InsectDef;
  readonly object = new THREE.Group();
  private speedMul: number;
  private velocity = new THREE.Vector3();
  private waypoint = new THREE.Vector3();
  private wings: THREE.Object3D[] = [];
  private mixer: THREE.AnimationMixer | null = null;
  private wingR: THREE.Object3D | null = null;
  private wingL: THREE.Object3D | null = null;
  private baseR = 0;
  private baseL = 0;
  private phase = Math.random() * Math.PI * 2;

  constructor(type: InsectType, speedMul: number) {
    this.type = type;
    this.def = INSECTS[type];
    this.speedMul = speedMul;

    if (!this.buildModel()) this.buildPlaceholder();

    // soft glowing halo: golden for good insects, red for the ones that cost you time
    const halo = new THREE.Sprite(haloMaterial(type));
    halo.scale.setScalar(this.def.points < 0 || this.def.timeDelta < 0 ? 0.22 : type === 'elf' ? 0.5 : 0.32);
    this.object.add(halo);

    // random start position inside the flying area (never inside the player)
    this.randomSpot(this.object.position);
    this.pickWaypoint();
  }

  private tinted(mat: THREE.Material, tint: number): THREE.Material {
    const m = mat as THREE.MeshStandardMaterial;
    if (!m.map) return mat; // only tint textured parts (wings), leave the body alone
    const key = tint + ':' + mat.uuid;
    let t = tintCache.get(key);
    if (!t) {
      const c = m.clone();
      c.color.setHex(tint);
      tintCache.set(key, c);
      t = c;
    }
    return t;
  }

  // Uses your Blender model: auto-scaled, centred, animated.
  private buildModel(): boolean {
    const def = INSECT_MODELS[this.type];
    const gltf = def ? modelCache.get(def.url) : undefined;
    if (!def || !gltf) return false;

    const model = cloneSkinned(gltf.scene);
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.frustumCulled = false; // skinned meshes often have wrong bounds
        if (def.tint !== undefined && !Array.isArray(mesh.material)) {
          mesh.material = this.tinted(mesh.material, def.tint);
        }
      }
      if (o.name === 'Wing_R') this.wingR = o;
      if (o.name === 'Wing_L') this.wingL = o;
    });
    if (this.wingR && this.wingL) {
      this.baseR = yAngle(this.wingR.quaternion);
      this.baseL = yAngle(this.wingL.quaternion);
    }

    // normalise size and centre the pivot
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const s = def.length / Math.max(size.x, size.y, size.z, 1e-6);
    model.scale.setScalar(s);
    model.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-s);

    const holder = new THREE.Group();
    holder.rotation.y = def.yaw;
    holder.add(model);
    this.object.add(holder);

    if (gltf.animations.length > 0) {
      const clip = (def.clip ? THREE.AnimationClip.findByName(gltf.animations, def.clip) : null) ?? gltf.animations[0];
      this.mixer = new THREE.AnimationMixer(model);
      this.mixer.clipAction(clip).play().time = Math.random() * clip.duration;
    }
    return true;
  }

  private buildPlaceholder() {
    const mat = material(this.type);
    const body = new THREE.Mesh(bodyGeo, mat);
    this.object.add(body);
    const span = this.def.wingSpan;
    for (const side of [1, -1]) {
      const pivot = new THREE.Group();
      const wing = new THREE.Mesh(wingGeo, mat);
      wing.rotation.x = -Math.PI / 2; // lie flat
      wing.scale.set(span * side, span * 1.2, 1);
      pivot.add(wing);
      pivot.userData.side = side;
      this.object.add(pivot);
      this.wings.push(pivot);
    }
  }

  /** a random point in the flying area that is well away from the player */
  private randomSpot(out: THREE.Vector3) {
    for (let tries = 0; tries < 12; tries++) {
      out.set(
        flyCenter.x + (Math.random() * 2 - 1) * FLY_HALF_SIZE.x,
        flyCenter.y + (Math.random() * 2 - 1) * FLY_HALF_SIZE.y,
        flyCenter.z + (Math.random() * 2 - 1) * FLY_HALF_SIZE.z,
      );
      if (playerDistance(out) > AVOID_START * 1.5) return;
    }
  }

  private pickWaypoint() {
    this.randomSpot(this.waypoint);
  }

  update(dt: number, time: number) {
    const pos = this.object.position;
    // new target when we arrive, or when the player has moved onto our target
    if (pos.distanceTo(this.waypoint) < 0.6 || playerDistance(this.waypoint) < AVOID_START * 1.2) this.pickWaypoint();
    tmp.subVectors(this.waypoint, pos);

    const speed = this.def.speed * this.speedMul * INSECT_SPEED;
    tmp.normalize().multiplyScalar(speed);

    // Steer around the player: the closer we get, the more we curve away (smooth, no sudden jumps)
    let turnRate = 2;
    const d = playerDistance(pos);
    if (d < AVOID_START) {
      const k = 1 - d / AVOID_START;                       // 0 at the edge .. 1 right at the player
      if (d > 1e-4) away.subVectors(pos, near).divideScalar(d);
      else away.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      const toward = tmp.dot(away);
      if (toward < 0) tmp.addScaledVector(away, -toward * Math.min(1, k * 2)); // stop heading into the player
      tmp.addScaledVector(away, Math.max(speed, 0.8) * 2 * k); // and drift outwards (also for slow insects)
      turnRate = 2 + 10 * k;                               // turn quicker when close
    }
    this.velocity.lerp(tmp, 1 - Math.exp(-turnRate * dt)); // smooth turning
    pos.addScaledVector(this.velocity, dt);
    pos.y += Math.sin(time * 5 + this.phase) * 0.25 * dt; // flutter bob

    // Safety net for when the player leans or steps into an insect faster than it can fly away:
    // glide it back out over a few frames (smooth), and never let it get inside the head or body.
    const d2 = playerDistance(pos);
    if (d2 < AVOID_SOFT) {
      if (d2 > 1e-4) away.subVectors(pos, near).divideScalar(d2);
      else away.set(1, 0, 0);
      const target = Math.max(AVOID_MIN, d2 + (AVOID_SOFT - d2) * (1 - Math.exp(-6 * dt)));
      pos.copy(near).addScaledVector(away, target);
      const inward = this.velocity.dot(away);
      if (inward < 0) this.velocity.addScaledVector(away, -inward * (1 - Math.exp(-8 * dt))); // stop flying inwards, smoothly
    }

    if (this.velocity.lengthSq() > 0.01) {
      look.copy(pos).add(this.velocity);
      this.object.lookAt(look);
    }

    this.animateWings(dt, time);
  }

  /** Only flap the wings / play the model's animation, without flying around (used on the instructions screen) */
  pose(dt: number, time: number) {
    this.animateWings(dt, time);
  }

  private animateWings(dt: number, time: number) {
    for (const w of this.wings) {
      w.rotation.z = Math.sin(time * this.def.flapSpeed + this.phase) * 0.9 * (w.userData.side as number);
    }
    if (this.wingR && this.wingL) {
      const a = Math.sin(time * this.def.flapSpeed + this.phase) * 0.6;
      this.wingR.quaternion.setFromAxisAngle(AXIS_Y, this.baseR + a);
      this.wingL.quaternion.setFromAxisAngle(AXIS_Y, this.baseL - a);
    }
    this.mixer?.update(dt);
  }
}
