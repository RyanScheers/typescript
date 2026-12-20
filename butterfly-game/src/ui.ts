import * as THREE from 'three';
import { Insect } from './insects';
import { INSECTS, INSECT_MODELS } from './config';
import type { InsectType } from './config';

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function canvasPlane(cw: number, ch: number, w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas not available');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, toneMapped: false }),
  );
  mesh.renderOrder = 1000;
  mesh.visible = false;
  return { ctx, texture, mesh };
}

/** Big centred text in front of your eyes: "Level 1 starts in", "3", "2", "1", "Start!!" */
export class Banner {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private key = '';
  private pop = 0; // little "bounce" each time the big text changes

  constructor() {
    const p = canvasPlane(1024, 512, 0.6, 0.3); // smaller, so it stays clear of the scoreboard
    this.ctx = p.ctx;
    this.texture = p.texture;
    this.mesh = p.mesh;
  }

  show(title: string, big: string, color = '#fff27a') {
    this.mesh.visible = true;
    const key = title + '|' + big + '|' + color;
    if (key === this.key) return;
    this.key = key;
    this.pop = 1;

    const c = this.ctx;
    c.clearRect(0, 0, 1024, 512);
    const bg = c.createLinearGradient(0, 0, 1024, 512);
    bg.addColorStop(0, 'rgba(60,30,100,0.8)');
    bg.addColorStop(1, 'rgba(20,50,90,0.8)');
    roundRect(c, 8, 8, 1008, 496, 48);
    c.fillStyle = bg;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#ffd77a';
    c.stroke();

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#cfe8ff';
    c.font = 'bold 64px sans-serif';
    c.fillText(title, 512, 110);

    c.font = 'bold ' + (big.length > 3 ? 170 : 240) + 'px sans-serif';
    c.lineWidth = 14;
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.strokeText(big, 512, 320);
    c.fillStyle = color;
    c.fillText(big, 512, 320);
    this.texture.needsUpdate = true;
  }

  hide() {
    this.mesh.visible = false;
    this.key = '';
  }

  update(dt: number) {
    this.pop = Math.max(0, this.pop - dt * 4);
    this.mesh.scale.setScalar(1 + this.pop * 0.1);
  }
}

/** A clickable button floating in front of you (mouse click, or point + trigger in VR) */
export class Button3D {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private label = '';
  private hovered = false;

  constructor() {
    const p = canvasPlane(512, 160, 0.48, 0.15);
    this.ctx = p.ctx;
    this.texture = p.texture;
    this.mesh = p.mesh;
  }

  show(label: string) {
    this.mesh.visible = true;
    this.label = label;
    this.redraw();
  }

  hide() {
    this.mesh.visible = false;
    this.setHover(false);
  }

  get visible() { return this.mesh.visible; }

  setHover(h: boolean) {
    if (h === this.hovered) return;
    this.hovered = h;
    this.redraw();
    document.body.style.cursor = h ? 'pointer' : '';
  }

  /** true if the ray hits the button */
  hit(ray: THREE.Raycaster): boolean {
    return this.mesh.visible && ray.intersectObject(this.mesh, false).length > 0;
  }

  update(t: number) {
    // gentle pulse so it invites a click
    this.mesh.scale.setScalar(this.hovered ? 1.08 : 1 + Math.sin(t * 4) * 0.03);
  }

  private redraw() {
    const c = this.ctx;
    c.clearRect(0, 0, 512, 160);
    const g = c.createLinearGradient(0, 0, 0, 160);
    g.addColorStop(0, this.hovered ? '#ffe68a' : '#ffd23f');
    g.addColorStop(1, this.hovered ? '#ffb02e' : '#f29a1a');
    roundRect(c, 6, 6, 500, 148, 60);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.fillStyle = '#3a1f00';
    c.font = 'bold 58px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(this.label, 256, 84);
    this.texture.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Title screen, floating over the forest (no panel):
//   title panel, "Start Game" button, "Exit" button bottom left.
//   "Start Game" -> second page to choose level 1, 2 or 3.
//   (No volume control: players use the volume buttons on their headset.)
//   Clicks are found by where the mouse / controller ray hits the plane.
// ---------------------------------------------------------------------------
export type MenuAction = 'play' | 'exit' | 'level0' | 'level1' | 'level2' | 'back';
interface Region { id: MenuAction; x: number; y: number; w: number; h: number; }

const MW = 1600, MH = 1200;

export class TitleMenu {
  readonly mesh: THREE.Mesh;
  level = 0;         // chosen level index (0, 1 or 2)
  private page: 'main' | 'levels' = 'main';
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private hover: MenuAction | null = null;
  private targets: number[];

  constructor(targets: number[]) {
    this.targets = targets;
    const p = canvasPlane(MW, MH, 1.4, 1.05);
    this.ctx = p.ctx;
    this.texture = p.texture;
    this.mesh = p.mesh;
    this.redraw();
  }

  get visible() { return this.mesh.visible; }
  show() { this.page = 'main'; this.mesh.visible = true; this.redraw(); }
  hide() { this.mesh.visible = false; this.setHover(null); }

  private regions(): Region[] {
    if (this.page === 'levels') {
      return [
        { id: 'level0', x: 250, y: 620, w: 340, h: 170 },
        { id: 'level1', x: 630, y: 620, w: 340, h: 170 },
        { id: 'level2', x: 1010, y: 620, w: 340, h: 170 },
        { id: 'back', x: 650, y: 900, w: 300, h: 110 },
      ];
    }
    return [
      { id: 'play', x: 540, y: 880, w: 520, h: 140 },
      { id: 'exit', x: 100, y: 820, w: 230, h: 240 },
    ];
  }

  /** Which control does the ray point at? */
  pick(ray: THREE.Raycaster): { id: MenuAction } | null {
    if (!this.mesh.visible) return null;
    const hit = ray.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return null;
    const x = hit.uv.x * MW, y = (1 - hit.uv.y) * MH;
    for (const r of this.regions()) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y - 8 && y <= r.y + r.h + 8) {
        return { id: r.id };
      }
    }
    return null;
  }

  setHover(id: MenuAction | null) {
    if (id === this.hover) return;
    this.hover = id;
    document.body.style.cursor = id ? 'pointer' : '';
    this.redraw();
  }

  /** Handle a click. 'start' = a level was chosen, 'exit' = leave the game. */
  click(ray: THREE.Raycaster): 'start' | 'exit' | null {
    const p = this.pick(ray);
    if (!p) return null;
    switch (p.id) {
      case 'exit': return 'exit';
      case 'play': this.page = 'levels'; break;
      case 'back': this.page = 'main'; break;
      case 'level0': case 'level1': case 'level2':
        this.level = Number(p.id.slice(5));
        return 'start';
    }
    this.redraw();
    return null;
  }

  // ---- drawing helpers: same look as the scoreboard, banner and "Go to level" button ----

  // Purple-blue panel with a gold border (like the scoreboard and banners)
  private panel(x: number, y: number, w: number, h: number, r: number) {
    const c = this.ctx;
    const bg = c.createLinearGradient(x, y, x + w, y + h);
    bg.addColorStop(0, 'rgba(60,30,100,0.85)');
    bg.addColorStop(1, 'rgba(20,50,90,0.85)');
    roundRect(c, x, y, w, h, r);
    c.fillStyle = bg;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#ffd77a';
    c.stroke();
  }

  // Yellow-orange button with a white border (like "Go to level 2")
  private yellowButton(r: Region, radius: number) {
    const c = this.ctx;
    const hov = this.hover === r.id;
    const g = c.createLinearGradient(0, r.y, 0, r.y + r.h);
    g.addColorStop(0, hov ? '#ffe68a' : '#ffd23f');
    g.addColorStop(1, hov ? '#ffb02e' : '#f29a1a');
    const grow = hov ? 6 : 0;
    roundRect(c, r.x - grow, r.y - grow, r.w + grow * 2, r.h + grow * 2, radius);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#ffffff';
    c.stroke();
  }

  private text(t: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign = 'center', weight = 'bold', maxWidth = 0) {
    const c = this.ctx;
    c.font = `${weight} ${size}px sans-serif`;
    if (maxWidth && c.measureText(t).width > maxWidth) {
      size = Math.floor(size * maxWidth / c.measureText(t).width);
      c.font = `${weight} ${size}px sans-serif`;
    }
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = colour;
    c.fillText(t, x, y);
  }

  private redraw() {
    const c = this.ctx;
    c.clearRect(0, 0, MW, MH);

    // Title panel
    this.panel(250, 110, 1100, 250, 50);
    this.text('Butterfly Catcher', MW / 2, 205, 120, '#ffd77a', 'center', 'bold', 1000);
    this.text('Catch butterflies, avoid wasps and flies!', MW / 2, 300, 44, '#cfe8ff', 'center', 'normal');

    if (this.page === 'main') {
      const [play, exit] = this.regions();
      this.yellowButton(play, 70);
      this.text('Start Game  \u25B6', play.x + play.w / 2, play.y + play.h / 2 + 3, 72, '#3a1f00', 'center', 'bold', play.w - 70);

      // Exit button (bottom left): purple panel with a gold X
      const hx = this.hover === 'exit';
      const ge = hx ? 6 : 0;
      this.panel(exit.x - ge, exit.y - ge, exit.w + ge * 2, exit.h + ge * 2, 36);
      drawIcon(c, 'exit', exit.x + exit.w / 2, exit.y + 95, 96, hx ? '#ffe68a' : '#ffd77a');
      this.text('Exit', exit.x + exit.w / 2, exit.y + 200, 44, '#ffffff');

    } else {
      // Level choice
      this.panel(200, 450, 1200, 400, 50);
      this.text('Choose your level', MW / 2, 535, 64, '#ffffff');
      const regs = this.regions();
      for (let i = 0; i < 3; i++) {
        const r = regs[i];
        this.yellowButton(r, 36);
        this.text('Level ' + (i + 1), r.x + r.w / 2, r.y + 66, 60, '#3a1f00', 'center', 'bold', r.w - 40);
        this.text(this.targets[i] + ' points', r.x + r.w / 2, r.y + 128, 36, '#3a1f00', 'center', 'normal');
      }
      const back = regs[3];
      const hb = this.hover === 'back' ? 6 : 0;
      this.panel(back.x - hb, back.y - hb, back.w + hb * 2, back.h + hb * 2, 40);
      this.text('◀  Back', back.x + back.w / 2, back.y + back.h / 2 + 2, 48, hb ? '#ffe68a' : '#ffffff');
    }
    this.texture.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Small corner buttons during the game: Pause / Resume, Exit, Settings.
// Same look as the scoreboard: purple-blue panel, gold border, gold icon, white text.
// ---------------------------------------------------------------------------
export type IconKind = 'pause' | 'resume' | 'exit' | 'settings';
const IW = 480, IH = 200;

function drawPanel(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, hover = false) {
  const bg = c.createLinearGradient(x, y, x + w, y + h);
  bg.addColorStop(0, hover ? 'rgba(90,50,140,0.92)' : 'rgba(60,30,100,0.85)');
  bg.addColorStop(1, hover ? 'rgba(35,75,125,0.92)' : 'rgba(20,50,90,0.85)');
  roundRect(c, x, y, w, h, r);
  c.fillStyle = bg;
  c.fill();
  c.lineWidth = hover ? 10 : 6;
  c.strokeStyle = hover ? '#ffe68a' : '#ffd77a';
  c.stroke();
}

function drawIcon(c: CanvasRenderingContext2D, kind: IconKind, cx: number, cy: number, s: number, colour: string) {
  c.fillStyle = colour;
  c.strokeStyle = colour;
  if (kind === 'pause') {
    roundRect(c, cx - s * 0.42, cy - s * 0.5, s * 0.3, s, s * 0.08); c.fill();
    roundRect(c, cx + s * 0.12, cy - s * 0.5, s * 0.3, s, s * 0.08); c.fill();
  } else if (kind === 'resume') {
    c.beginPath(); c.moveTo(cx - s * 0.4, cy - s * 0.52); c.lineTo(cx + s * 0.5, cy); c.lineTo(cx - s * 0.4, cy + s * 0.52); c.closePath(); c.fill();
  } else if (kind === 'exit') {
    c.lineWidth = s * 0.2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx - s * 0.4, cy - s * 0.4); c.lineTo(cx + s * 0.4, cy + s * 0.4);
    c.moveTo(cx + s * 0.4, cy - s * 0.4); c.lineTo(cx - s * 0.4, cy + s * 0.4); c.stroke();
  } else { // settings: a gear
    for (let i = 0; i < 8; i++) {
      c.save(); c.translate(cx, cy); c.rotate((i * Math.PI) / 4);
      roundRect(c, -s * 0.12, -s * 0.56, s * 0.24, s * 0.3, s * 0.05); c.fill();
      c.restore();
    }
    c.beginPath(); c.arc(cx, cy, s * 0.36, 0, Math.PI * 2); c.fill();
    c.globalCompositeOperation = 'destination-out';
    c.beginPath(); c.arc(cx, cy, s * 0.15, 0, Math.PI * 2); c.fill();
    c.globalCompositeOperation = 'source-over';
  }
}

export class IconButton {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private kind: IconKind;
  private hovered = false;

  constructor(kind: IconKind) {
    this.kind = kind;
    const p = canvasPlane(IW, IH, 0.17, 0.0708);
    this.ctx = p.ctx;
    this.texture = p.texture;
    this.mesh = p.mesh;
    this.redraw();
  }

  get visible() { return this.mesh.visible; }
  set visible(v: boolean) { if (!v) this.setHover(false); this.mesh.visible = v; }

  setKind(kind: IconKind) { if (kind !== this.kind) { this.kind = kind; this.redraw(); } }

  hit(ray: THREE.Raycaster): boolean {
    return this.mesh.visible && ray.intersectObject(this.mesh, false).length > 0;
  }

  setHover(h: boolean) { if (h !== this.hovered) { this.hovered = h; this.redraw(); } }

  private redraw() {
    const c = this.ctx;
    c.clearRect(0, 0, IW, IH);
    drawPanel(c, 10, 10, IW - 20, IH - 20, 60, this.hovered);
    drawIcon(c, this.kind, 105, IH / 2, 84, this.hovered ? '#ffe68a' : '#ffd77a');
    const label = { pause: 'Pause', resume: 'Resume', exit: 'Exit', settings: 'Settings' }[this.kind];
    c.font = 'bold 66px sans-serif';
    const w = c.measureText(label).width;
    if (w > 270) c.font = `bold ${Math.floor(66 * 270 / w)}px sans-serif`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillStyle = '#ffffff';
    c.fillText(label, 175, IH / 2 + 3);
    this.texture.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Pause menu (opened with the Pause button): Resume, or Exit to leave the game.
// The Exit button only exists here, so it is only visible while the game is paused.
// ---------------------------------------------------------------------------
type PauseAction = 'resume' | 'exit';
const PW = 1024, PH = 640;
const P_REGIONS: { id: PauseAction; x: number; y: number; w: number; h: number }[] = [
  { id: 'resume', x: 262, y: 250, w: 500, h: 130 },
  { id: 'exit', x: 337, y: 440, w: 350, h: 120 },
];

export class PauseMenu {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private hover: PauseAction | null = null;

  constructor() {
    const p = canvasPlane(PW, PH, 0.56, 0.35);
    p.mesh.renderOrder = 1002; // in front of the banner and buttons
    this.ctx = p.ctx;
    this.texture = p.texture;
    this.mesh = p.mesh;
    this.redraw();
  }

  get visible() { return this.mesh.visible; }
  show() { this.mesh.visible = true; this.redraw(); }
  hide() { this.mesh.visible = false; this.setHoverFrom(null); }

  private pick(ray: THREE.Raycaster): PauseAction | null {
    if (!this.mesh.visible) return null;
    const hit = ray.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return null;
    const x = hit.uv.x * PW, y = (1 - hit.uv.y) * PH;
    for (const r of P_REGIONS) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y - 8 && y <= r.y + r.h + 8) return r.id;
    }
    return null;
  }

  /** true if the ray points at the panel at all */
  hit(ray: THREE.Raycaster) { return this.mesh.visible && ray.intersectObject(this.mesh, false).length > 0; }

  setHoverFrom(ray: THREE.Raycaster | null) {
    const id = ray ? this.pick(ray) : null;
    if (id !== this.hover) { this.hover = id; this.redraw(); }
  }

  click(ray: THREE.Raycaster): PauseAction | null { return this.pick(ray); }

  private redraw() {
    const c = this.ctx;
    c.clearRect(0, 0, PW, PH);
    drawPanel(c, 8, 8, PW - 16, PH - 16, 50);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#ffd77a';
    c.font = 'bold 96px sans-serif';
    c.fillText('Paused', PW / 2, 110);
    c.fillStyle = '#cfe8ff';
    c.font = '34px sans-serif';
    c.fillText('The timer and insects are stopped', PW / 2, 190);

    // Resume: yellow button, like "Go to level 2"
    const [resume, exit] = P_REGIONS;
    const hr = this.hover === 'resume' ? 6 : 0;
    const g = c.createLinearGradient(0, resume.y, 0, resume.y + resume.h);
    g.addColorStop(0, hr ? '#ffe68a' : '#ffd23f');
    g.addColorStop(1, hr ? '#ffb02e' : '#f29a1a');
    roundRect(c, resume.x - hr, resume.y - hr, resume.w + hr * 2, resume.h + hr * 2, 64);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.fillStyle = '#3a1f00';
    c.font = 'bold 68px sans-serif';
    c.fillText('Resume  ▶', resume.x + resume.w / 2, resume.y + resume.h / 2 + 3);

    // Exit: purple panel with a gold X (leaves the game and returns to the website)
    const he = this.hover === 'exit';
    const ge = he ? 6 : 0;
    drawPanel(c, exit.x - ge, exit.y - ge, exit.w + ge * 2, exit.h + ge * 2, 56, he);
    drawIcon(c, 'exit', exit.x + 95, exit.y + exit.h / 2, 64, he ? '#ffe68a' : '#ffd77a');
    c.textAlign = 'left';
    c.fillStyle = '#ffffff';
    c.font = 'bold 60px sans-serif';
    c.fillText('Exit', exit.x + 160, exit.y + exit.h / 2 + 3);
    this.texture.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Instructions screen (after choosing a level, before the countdown):
// every insect with its real 3D model, what it does, and a Continue button.
// The effects are read from INSECTS in config.ts, so they always match the game.
// ---------------------------------------------------------------------------
const XW = 1600, XH = 1200;            // canvas size (pixels)
const X_PLANE_W = 1.4, X_PLANE_H = 1.05; // panel size (metres)
const GOOD_LIST: InsectType[] = ['gold', 'silver', 'bronze', 'dragonfly', 'firefly', 'elf'];
const BAD_LIST: InsectType[] = ['wasp', 'redwasp', 'fly', 'brownfly'];
const NAMES: Record<InsectType, string> = {
  gold: 'Golden butterfly', silver: 'Silver butterfly', bronze: 'Bronze butterfly',
  dragonfly: 'Dragonfly', firefly: 'Firefly', elf: 'Fairy',
  wasp: 'Wasp', redwasp: 'Red wasp', fly: 'Fly', brownfly: 'Brown fly',
};
const ROW_TOP = 330, ROW_H = 112;
const COL_X = [70, 820];               // left column (catch), right column (avoid)
const CONTINUE = { x: 550, y: 1030, w: 500, h: 120 };
const PANEL_DEPTH = 1.25;              // metres in front of the eyes (set in main.ts)
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

function effectText(type: InsectType): string {
  const d = INSECTS[type];
  if (type === 'elf') return 'Wins the level!';
  if (d.points) return (d.points > 0 ? '+' : '−') + Math.abs(d.points) + (Math.abs(d.points) === 1 ? ' point' : ' points');
  if (d.timeDelta) return (d.timeDelta > 0 ? '+' : '−') + Math.abs(d.timeDelta) + (Math.abs(d.timeDelta) === 1 ? ' second' : ' seconds');
  return '';
}

export class InstructionsScreen {
  readonly group = new THREE.Group();   // panel + 3D insect models, attached to the camera
  private panel: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private models: { insect: Insect; turn: number; view: 'top' | 'side' | 'front' }[] = [];
  private hovered = false;
  private time = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = XW;
    canvas.height = XH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not available');
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // Panel drawn on top of everything (also the net in your hand); the 3D insects are drawn on top of the panel
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(X_PLANE_W, X_PLANE_H),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, toneMapped: false }),
    );
    this.panel.renderOrder = 1000;
    this.group.add(this.panel);
    this.group.visible = false;
    this.redraw();
  }

  get visible() { return this.group.visible; }

  /** canvas pixel -> position on the panel in metres */
  private toPanel(px: number, py: number, z: number) {
    return new THREE.Vector3((px / XW - 0.5) * X_PLANE_W, (0.5 - py / XH) * X_PLANE_H, z);
  }

  show() {
    if (this.models.length === 0) this.buildModels(); // (models are loaded by then)
    this.group.visible = true;
    this.hovered = false;
    this.redraw();
  }

  hide() { this.group.visible = false; this.setHover(false); }

  private buildModels() {
    const lists = [GOOD_LIST, BAD_LIST];
    lists.forEach((list, col) => {
      list.forEach((type, row) => {
        const insect = new Insect(type, 1);
        const o = insect.object;
        // no glow halo here, and scale every insect to fit its row (about 9 cm)
        o.traverse((c) => { if ((c as THREE.Sprite).isSprite) c.visible = false; });
        const length = INSECT_MODELS[type]?.length ?? 0.15;
        o.scale.setScalar((type === 'elf' ? 0.1 : 0.088) / length);
        // the model floats 6 cm in front of the panel: shrink its x/y a little so it appears exactly on its circle
        const slot = this.toPanel(COL_X[col] + 75, ROW_TOP + row * ROW_H + ROW_H / 2, 0);
        const k = (PANEL_DEPTH - 0.06) / PANEL_DEPTH;
        o.position.set(slot.x * k, slot.y * k, 0.06);
        // draw the models after (on top of) the panel: own copies of the materials, in the same render pass as the panel
        o.traverse((c) => {
          c.renderOrder = 1001;
          c.frustumCulled = false;
          const mesh = c as THREE.Mesh;
          if (mesh.isMesh) {
            const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
              const copy = m.clone();
              copy.transparent = true;
              copy.depthWrite = true;
              return copy;
            });
            mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
          }
        });
        this.group.add(o);
        // butterflies and the dragonfly are shown from above (to see their wings), the fairy from the front, the rest from the side
        const view = type === 'elf' ? 'front' : ['gold', 'silver', 'bronze', 'dragonfly'].includes(type) ? 'top' : 'side';
        this.models.push({ insect, turn: Math.random() * Math.PI * 2, view });
      });
    });
  }

  /** wings flap and the models turn slowly, so they are easy to recognise */
  update(dt: number) {
    if (!this.group.visible) return;
    this.time += dt;
    for (const m of this.models) {
      m.insect.pose(dt, this.time);
      const sway = Math.sin(this.time * 0.8 + m.turn);
      const o = m.insect.object;
      if (m.view === 'top') {
        // seen from above with the head pointing up, gently turning
        qa.setFromAxisAngle(AXIS_X, Math.PI / 2 - 0.35);
        qb.setFromAxisAngle(AXIS_Z, Math.PI + sway * 0.3);
        o.quaternion.multiplyQuaternions(qb, qa);
      } else if (m.view === 'front') {
        o.rotation.set(0.1, sway * 0.6, 0);
      } else {
        o.rotation.set(0.25, -Math.PI / 2 + sway * 0.6, 0); // side view, gently swaying
      }
    }
  }

  private continueHit(ray: THREE.Raycaster): boolean {
    if (!this.group.visible) return false;
    const hit = ray.intersectObject(this.panel, false)[0];
    if (!hit || !hit.uv) return false;
    const x = hit.uv.x * XW, y = (1 - hit.uv.y) * XH;
    const r = CONTINUE;
    return x >= r.x && x <= r.x + r.w && y >= r.y - 8 && y <= r.y + r.h + 8;
  }

  /** true if the ray points at the panel at all */
  hit(ray: THREE.Raycaster) { return this.group.visible && ray.intersectObject(this.panel, false).length > 0; }

  setHoverFrom(ray: THREE.Raycaster | null) { this.setHover(ray ? this.continueHit(ray) : false); }

  private setHover(h: boolean) {
    if (h === this.hovered) return;
    this.hovered = h;
    document.body.style.cursor = h ? 'pointer' : '';
    this.redraw();
  }

  /** true when Continue was pressed */
  click(ray: THREE.Raycaster): boolean { return this.continueHit(ray); }

  private badge(text: string, x: number, y: number, good: boolean) {
    const c = this.ctx;
    c.font = 'bold 38px sans-serif';
    const w = c.measureText(text).width + 44;
    roundRect(c, x - w, y - 30, w, 60, 30);
    c.fillStyle = good ? 'rgba(40,150,80,0.95)' : 'rgba(190,40,40,0.95)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = good ? '#a8ffcb' : '#ffb3b3';
    c.stroke();
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.fillText(text, x - w / 2, y + 2);
  }

  private redraw() {
    const c = this.ctx;
    c.clearRect(0, 0, XW, XH);
    drawPanel(c, 8, 8, XW - 16, XH - 16, 50);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#ffd77a';
    c.font = 'bold 90px sans-serif';
    c.fillText('How to play', XW / 2, 95);
    c.fillStyle = '#cfe8ff';
    c.font = '38px sans-serif';
    c.fillText('Swing your net to catch insects. Reach the target score before the time runs out!', XW / 2, 170, XW - 140);

    const lists = [GOOD_LIST, BAD_LIST];
    const heads = ['✔  Catch these!', '✖  Avoid these!'];
    lists.forEach((list, col) => {
      const x0 = COL_X[col], good = col === 0;
      // column header
      roundRect(c, x0, 232, 710, 76, 24);
      c.fillStyle = good ? 'rgba(40,150,80,0.9)' : 'rgba(190,40,40,0.9)';
      c.fill();
      c.fillStyle = '#ffffff';
      c.font = 'bold 50px sans-serif';
      c.textAlign = 'left';
      c.fillText(heads[col], x0 + 26, 272);
      list.forEach((type, row) => {
        const y = ROW_TOP + row * ROW_H;
        // row background + round "spotlight" behind the 3D model
        roundRect(c, x0, y + 6, 710, ROW_H - 12, 22);
        c.fillStyle = 'rgba(255,255,255,0.08)';
        c.fill();
        c.beginPath();
        c.arc(x0 + 75, y + ROW_H / 2, 46, 0, Math.PI * 2);
        c.fillStyle = good ? 'rgba(125,255,176,0.22)' : 'rgba(255,107,107,0.22)';
        c.fill();
        // name
        c.textAlign = 'left';
        c.fillStyle = '#ffffff';
        c.font = 'bold 42px sans-serif';
        c.fillText(NAMES[type], x0 + 145, y + ROW_H / 2 + 2, 290);
        // effect
        this.badge(effectText(type), x0 + 694, y + ROW_H / 2, good);
      });
    });
    // note under the bad column
    c.textAlign = 'left';
    c.fillStyle = '#cfe8ff';
    c.font = '32px sans-serif';
    c.fillText('The fairy appears only once per game.', COL_X[1] + 10, ROW_TOP + 4 * ROW_H + 40);
    c.fillText('Your score never goes below 0.', COL_X[1] + 10, ROW_TOP + 4 * ROW_H + 90);

    // Continue button (yellow, like "Go to level 2")
    const r = CONTINUE, h = this.hovered ? 6 : 0;
    const g = c.createLinearGradient(0, r.y, 0, r.y + r.h);
    g.addColorStop(0, h ? '#ffe68a' : '#ffd23f');
    g.addColorStop(1, h ? '#ffb02e' : '#f29a1a');
    roundRect(c, r.x - h, r.y - h, r.w + h * 2, r.h + h * 2, 60);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.fillStyle = '#3a1f00';
    c.textAlign = 'center';
    c.font = 'bold 68px sans-serif';
    c.fillText('Continue  ▶', r.x + r.w / 2, r.y + r.h / 2 + 3);
    this.texture.needsUpdate = true;
  }
}
