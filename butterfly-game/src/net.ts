import * as THREE from 'three';
import { NET_RADIUS } from './config';

export interface Net {
  group: THREE.Group;
  catchPoint: THREE.Object3D;
}

// White mesh pattern with transparent holes, drawn on a canvas
function makeMeshTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(size, size);   // diamond weave
    ctx.moveTo(size, 0); ctx.lineTo(0, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// A butterfly net: wooden pole, metal ferrule, round hoop and a hanging mesh bag.
// The pole points along -Z (the direction a VR controller points); the hoop opening faces sideways
// and the bag droops from it like a real net. The catch point is the centre of the hoop.
export function createNet(): Net {
  const group = new THREE.Group();

  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.8 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x4a2f16, roughness: 0.9 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.9, roughness: 0.3 });

  // Pole (0 → -0.6 m), with a darker grip near the hand
  const poleLen = 0.6;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, poleLen, 12), wood);
  pole.rotation.x = Math.PI / 2;
  pole.position.z = -poleLen / 2;
  group.add(pole);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 12), darkWood);
  grip.rotation.x = Math.PI / 2;
  grip.position.z = -0.06;
  group.add(grip);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), darkWood);
  cap.position.z = 0.02;
  group.add(cap);

  // Metal ferrule where the hoop attaches
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.05, 12), metal);
  ferrule.rotation.x = Math.PI / 2;
  ferrule.position.z = -poleLen;
  group.add(ferrule);

  // Hoop + bag live in a pivot at the hoop centre, tilted so the opening faces sideways/up
  const R = NET_RADIUS;
  const tilt = THREE.MathUtils.degToRad(25);
  const up = new THREE.Vector3(-Math.sin(tilt), Math.cos(tilt), 0); // in-plane direction from pole end to hoop centre
  const pivot = new THREE.Group();
  pivot.position.set(0, 0, -poleLen).addScaledVector(up, R);
  pivot.rotation.z = -(Math.PI / 2 - tilt); // bag axis points sideways and a little down
  group.add(pivot);

  const hoop = new THREE.Mesh(new THREE.TorusGeometry(R, 0.009, 8, 40), metal);
  hoop.rotation.x = Math.PI / 2; // ring perpendicular to the bag axis
  pivot.add(hoop);

  // Mesh bag: tapered open tube hanging from the hoop
  const bagLen = 0.62;
  const bag = new THREE.Mesh(
    new THREE.CylinderGeometry(R, 0.02, bagLen, 28, 1, true),
    new THREE.MeshBasicMaterial({
      map: makeMeshTexture(), transparent: true, alphaTest: 0.15,
      side: THREE.DoubleSide, depthWrite: false,
    }),
  );
  bag.position.y = -bagLen / 2; // opening at the hoop
  pivot.add(bag);

  // Faint tinted fabric so the bag still reads as a bag from afar
  const tint = new THREE.Mesh(
    bag.geometry,
    new THREE.MeshBasicMaterial({ color: 0xdfe9ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
  );
  tint.position.copy(bag.position);
  pivot.add(tint);

  // Catch point = hoop centre (tracked in world space by main.ts)
  const catchPoint = new THREE.Object3D();
  pivot.add(catchPoint);

  return { group, catchPoint };
}
