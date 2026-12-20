import * as THREE from 'three';

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export class Hud {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private lastKey = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not available');
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.2),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, toneMapped: false }),
    );
    this.mesh.renderOrder = 999;
  }

  draw(level: number, score: number, target: number, time: number, maxTime: number, message: string) {
    const key = [level, score, target, Math.ceil(time), message].join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;

    const c = this.ctx;
    c.clearRect(0, 0, 512, 256);

    // panel
    const bg = c.createLinearGradient(0, 0, 512, 256);
    bg.addColorStop(0, 'rgba(60,30,100,0.85)');
    bg.addColorStop(1, 'rgba(20,50,90,0.85)');
    roundRect(c, 6, 6, 500, 244, 30);
    c.fillStyle = bg;
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = '#ffd77a';
    c.stroke();

    // level
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#ffd77a';
    c.font = 'bold 30px sans-serif';
    c.fillText('LEVEL ' + level, 30, 50);

    // score + bar
    c.fillStyle = '#ffffff';
    c.font = 'bold 44px sans-serif';
    c.fillText('Score  ' + score + ' / ' + target, 30, 102);
    this.bar(30, 114, 452, 16, Math.min(1, score / target), '#ffc83a', '#ffefb0');

    // time + bar
    const frac = Math.max(0, Math.min(1, time / maxTime));
    const timeColor = frac > 0.5 ? '#6ee79a' : frac > 0.2 ? '#ffb347' : '#ff5c5c';
    c.fillStyle = '#ffffff';
    c.fillText('Time  ' + Math.ceil(time) + ' s', 30, 180);
    this.bar(30, 192, 452, 16, frac, timeColor, timeColor);

    // message
    c.fillStyle = '#cfe8ff';
    c.font = '24px sans-serif';
    c.fillText(message, 30, 236);

    this.texture.needsUpdate = true;
  }

  private bar(x: number, y: number, w: number, h: number, frac: number, c1: string, c2: string) {
    const c = this.ctx;
    roundRect(c, x, y, w, h, h / 2);
    c.fillStyle = 'rgba(255,255,255,0.2)';
    c.fill();
    if (frac > 0.01) {
      const g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, c1);
      g.addColorStop(1, c2);
      roundRect(c, x, y, Math.max(h, w * frac), h, h / 2);
      c.fillStyle = g;
      c.fill();
    }
  }
}
