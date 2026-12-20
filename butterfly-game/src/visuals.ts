import * as THREE from 'three';

// Soft round glow, used for halos, sparkles and the sun
let glow: THREE.CanvasTexture | null = null;
export function glowTexture(): THREE.CanvasTexture {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  glow = new THREE.CanvasTexture(c);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

// Gradient sky dome with a warm sun glow
export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3d8fe0) },
      horizonColor: { value: new THREE.Color(0xfdf6ea) },
      groundColor: { value: new THREE.Color(0x8fb58a) },
      sunColor: { value: new THREE.Color(0xffd9a0) },
      sunDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 groundColor;
      uniform vec3 sunColor; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = mix(horizonColor, topColor, pow(clamp(d.y, 0.0, 1.0), 0.5));
        col = mix(col, groundColor, clamp(-d.y * 3.0, 0.0, 1.0));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 400.0) * 2.0 + pow(s, 12.0) * 0.35);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  return sky;
}

// Drifting glowing dust / fireflies around the player
export class Motes {
  readonly points: THREE.Points;
  private base: Float32Array;
  private phase: Float32Array;

  constructor(count = 260) {
    this.base = new Float32Array(count * 3);
    this.phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.base[i * 3] = (Math.random() * 2 - 1) * 9;
      this.base[i * 3 + 1] = 0.2 + Math.random() * 5;
      this.base[i * 3 + 2] = (Math.random() * 2 - 1) * 9;
      this.phase[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(new Float32Array(this.base), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    const mat = new THREE.PointsMaterial({
      map: glowTexture(), color: 0xfff0b0, size: 0.14, transparent: true, opacity: 0.85,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  update(t: number) {
    const attr = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.phase.length; i++) {
      const p = this.phase[i];
      attr.setXYZ(
        i,
        this.base[i * 3] + Math.sin(t * 0.5 + p) * 0.5,
        this.base[i * 3 + 1] + Math.sin(t * 0.7 + p * 2) * 0.35,
        this.base[i * 3 + 2] + Math.cos(t * 0.4 + p) * 0.5,
      );
    }
    attr.needsUpdate = true;
  }
}
