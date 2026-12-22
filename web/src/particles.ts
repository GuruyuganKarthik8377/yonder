// A small particle pool drawn as one Points object: soft round sprites that grow, fade and change colour
// over their life. Used for engine exhaust (additive glow) and smoke (ordinary blending).
import * as THREE from "three";

const vert = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 color;
uniform float uScale;
varying float vA;
varying vec3 vC;
void main() {
  vec4 mv0 = modelViewMatrix * vec4(position, 1.0);
  vA = alpha * smoothstep(0.03, 0.12, -mv0.z); // fade out what drifts up to the camera instead of filling the screen
  vC = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(size * uScale / max(-mv.z, 0.001), 96.0);
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
uniform float uSoft;
varying float vA;
varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), uSoft) * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vC, a);
}`;

export interface Emit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number; // seconds
  size0: number; // world units, at birth
  size1: number; // at death
  alpha: number;
  c0: THREE.Color; // colour at birth
  c1: THREE.Color; // colour at death
  drag?: number; // per second
  carry?: THREE.Vector3; // undamped velocity, e.g. the planet the smoke sits on
}

export class Particles {
  readonly points: THREE.Points;
  private uScale = { value: 1 };
  private pos: Float32Array;
  private col: Float32Array;
  private alpha: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  private carry: Float32Array;
  private c0: Float32Array;
  private c1: Float32Array;
  private st: Float32Array; // per particle: age, life, size0, size1, alpha0, drag
  private next = 0;
  private live = 0;

  constructor(private n: number, blending: THREE.Blending, soft: number) {
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.carry = new Float32Array(n * 3);
    this.c0 = new Float32Array(n * 3);
    this.c1 = new Float32Array(n * 3);
    this.st = new Float32Array(n * 6);
    const g = new THREE.BufferGeometry();
    const attr = (a: Float32Array, k: number) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", attr(this.pos, 3));
    g.setAttribute("color", attr(this.col, 3));
    g.setAttribute("alpha", attr(this.alpha, 1));
    g.setAttribute("size", attr(this.size, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, uniforms: { uScale: this.uScale, uSoft: { value: soft } },
      transparent: true, depthWrite: false, blending,
    }));
    this.points.frustumCulled = false; // particles spread far from the origin of their geometry
  }

  emit(e: Emit) {
    const i = this.next;
    this.next = (i + 1) % this.n;
    this.pos.set([e.pos.x, e.pos.y, e.pos.z], i * 3);
    this.vel.set([e.vel.x, e.vel.y, e.vel.z], i * 3);
    this.carry.set(e.carry ? [e.carry.x, e.carry.y, e.carry.z] : [0, 0, 0], i * 3);
    this.c0.set([e.c0.r, e.c0.g, e.c0.b], i * 3);
    this.c1.set([e.c1.r, e.c1.g, e.c1.b], i * 3);
    this.st.set([0, e.life, e.size0, e.size1, e.alpha, e.drag ?? 0], i * 6);
    this.live = this.n; // something to draw: update() works out the real count
  }

  /** Age every particle; `pxPerUnit` turns world size into pixels at distance 1. */
  update(dt: number, pxPerUnit: number) {
    this.uScale.value = pxPerUnit;
    if (!this.live) return;
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      const s = i * 6, life = this.st[s + 1];
      if (life <= 0) continue;
      const age = (this.st[s] += dt);
      if (age >= life) {
        this.st[s + 1] = 0;
        this.alpha[i] = 0;
        continue;
      }
      live++;
      const k = age / life, p = i * 3, damp = Math.exp(-this.st[s + 5] * dt);
      for (let j = 0; j < 3; j++) {
        this.vel[p + j] *= damp;
        this.pos[p + j] += (this.vel[p + j] + this.carry[p + j]) * dt;
        this.col[p + j] = this.c0[p + j] + (this.c1[p + j] - this.c0[p + j]) * k;
      }
      this.size[i] = this.st[s + 2] + (this.st[s + 3] - this.st[s + 2]) * (1 - (1 - k) ** 2);
      this.alpha[i] = this.st[s + 4] * Math.min(1, k * 10) * (1 - k) ** 1.5; // quick fade-in, long fade-out
    }
    this.live = live;
    const g = this.points.geometry;
    for (const a of ["position", "color", "alpha", "size"]) g.getAttribute(a).needsUpdate = true;
  }
}
