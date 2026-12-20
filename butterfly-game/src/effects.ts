import * as THREE from 'three';

interface Burst { points: THREE.Points; vel: Float32Array; age: number; life: number; }
interface Popup { sprite: THREE.Sprite; age: number; life: number; }

// Particle bursts and floating "+5" texts
export class Effects {
  private scene: THREE.Scene;
  private bursts: Burst[] = [];
  private popups: Popup[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  burst(pos: THREE.Vector3, color: number, count = 28) {
    const positions = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions.set([pos.x, pos.y, pos.z], i * 3);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5)
        .normalize().multiplyScalar(1 + Math.random() * 1.6);
      vel.set([dir.x, dir.y, dir.z], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color, size: 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.scene.add(points);
    this.bursts.push({ points, vel, age: 0, life: 0.8 });
  }

  popup(pos: THREE.Vector3, text: string, color: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.font = 'bold 72px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(text, 128, 64);
      ctx.fillStyle = color;
      ctx.fillText(text, 128, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(0.5, 0.25, 1);
    sprite.position.copy(pos).y += 0.15;
    sprite.renderOrder = 998;
    this.scene.add(sprite);
    this.popups.push({ sprite, age: 0, life: 1.1 });
  }

  update(dt: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const attr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let p = 0; p < attr.count; p++) {
        b.vel[p * 3 + 1] -= 1.5 * dt; // gravity
        attr.setXYZ(p, attr.getX(p) + b.vel[p * 3] * dt, attr.getY(p) + b.vel[p * 3 + 1] * dt, attr.getZ(p) + b.vel[p * 3 + 2] * dt);
      }
      attr.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - b.age / b.life);
      if (b.age >= b.life) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
      }
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.age += dt;
      p.sprite.position.y += 0.5 * dt;
      p.sprite.material.opacity = Math.min(1, (p.life - p.age) * 2);
      if (p.age >= p.life) {
        this.scene.remove(p.sprite);
        p.sprite.material.map?.dispose();
        p.sprite.material.dispose();
        this.popups.splice(i, 1);
      }
    }
  }
}
