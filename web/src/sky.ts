// The patch of galaxy a hunt plays in: a tilted sea of real stars that can be
// dragged, zoomed and tapped, or left to drift on the big screen.
import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { StarPoint, System } from "yonder-kit/galaxy";
import { REACH } from "yonder-kit/clue";
import type { Place } from "./chain.ts";
import { spot } from "./chain.ts";
import type { Patch } from "./live.ts";

const VERTEX = `
attribute vec3 tint; attribute float size; attribute float lit; attribute float seed;
uniform float time; uniform float scale;
varying vec3 vTint; varying float vLit;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  float twinkle = 0.85 + 0.15 * sin(time * (0.6 + seed) + seed * 40.0);
  float pulse = lit > 1.5 ? 1.25 + 0.3 * sin(time * 3.0 + seed * 6.0) : 1.0;
  vTint = tint * (lit < 0.5 ? 0.13 : lit < 1.5 ? 0.75 * twinkle : 1.25);
  vLit = lit;
  gl_PointSize = clamp(scale * size * pulse * (lit > 1.5 ? 2.3 : 1.0) / -at.z, lit > 1.5 ? 9.0 : 1.4, 90.0);
  gl_Position = projectionMatrix * at;
}`;
const FRAGMENT = `
varying vec3 vTint; varying float vLit;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.42, 0.12, d), glow = pow(1.0 - d, 2.4) * 0.65;
  gl_FragColor = vec4(vTint * (glow + core) + vTint * core * 0.6, 1.0);
}`;

const SIZES = [15, 11.5, 9, 7.5, 6.5, 5.4, 4.4]; // hot stars are big and few

export interface Tag {
  star: Place;
  el: HTMLElement;
}

export class Sky {
  readonly canvas: HTMLCanvasElement;
  readonly stars: System[];
  /** Called with the star nearest to a tap, among those that can be picked. */
  onpick: (s: System) => void = () => {};
  /** Slow drift for a screen nobody touches. */
  drifting = false;

  #centre: Place;
  #labels: HTMLElement;
  #gl: THREE.WebGLRenderer;
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(46, 1, 1, 2000);
  #lit: THREE.BufferAttribute;
  #uniforms = { time: { value: 0 }, scale: { value: 600 } };
  #index = new Map<string, number>();
  #look = { x: 0, y: 0, far: 250, turn: 0 };
  #goal = { x: 0, y: 0, far: 250, turn: 0 };
  #tags: Tag[] = [];
  #lines: LineSegments2 | null = null;
  #pairs = 0;
  #drawn = 0;
  #calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  #stop = new AbortController();
  #last = 0;
  /** Room kept free for a panel, in pixels. */
  #bottom = 0;

  constructor(parent: HTMLElement, { stars, centre, around }: Patch) {
    this.stars = stars;
    this.#centre = centre;
    this.#gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.#gl.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.#gl.setClearColor(0x05060d);
    this.canvas = this.#gl.domElement;
    this.#labels = document.createElement("div");
    this.#labels.className = "labels";
    parent.append(this.canvas, this.#labels);

    const colors = new Map(stars.map((s) => [s.star.cls, new THREE.Color().setStyle(s.star.color, THREE.LinearSRGBColorSpace)]));
    const faint = 1 / (REACH * 1.2);
    this.#lit = this.#points(stars.map((s) => ({ x: s.x, y: s.y, cls: s.star.cls })), colors, () => 1);
    // Neighbours fade with distance, so the patch has no edge.
    this.#points(around, colors, (x, y) => 0.55 * Math.max(0, Math.min(1, (REACH * 2.2 - Math.hypot(x, y)) * faint)));
    stars.forEach((s, i) => this.#index.set(spot(s), i));

    new ResizeObserver(() => this.#resize()).observe(parent);
    this.#resize();
    this.#touch();
    this.#gl.setAnimationLoop((t) => this.#frame(t / 1000));
  }

  #points(stars: StarPoint[], colors: Map<number, THREE.Color>, bright: (x: number, y: number) => number) {
    const n = stars.length, at = new Float32Array(n * 3), tint = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n);
    const white = new THREE.Color(1, 1, 1);
    stars.forEach((s, i) => {
      const p = this.#at(s), c = colors.get(s.cls) ?? white, b = bright(p.x, p.y);
      at.set([p.x, p.y, p.z], i * 3);
      tint.set([c.r * b, c.g * b, c.b * b], i * 3);
      size[i] = SIZES[s.cls];
      seed[i] = depth(s.y, s.x);
    });
    const lit = new THREE.BufferAttribute(new Float32Array(n).fill(1), 1), geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
    geometry.setAttribute("tint", new THREE.BufferAttribute(tint, 3));
    geometry.setAttribute("size", new THREE.BufferAttribute(size, 1));
    geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    geometry.setAttribute("lit", lit);
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.#uniforms, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
    }));
    points.frustumCulled = false;
    this.#scene.add(points);
    return lit;
  }

  destroy() {
    this.#gl.setAnimationLoop(null);
    this.#stop.abort();
    this.#gl.dispose();
    this.canvas.remove();
    this.#labels.remove();
  }

  /** Lights up some stars and dims the rest; null shows them all alike. */
  light(stars: Iterable<Place> | null) {
    const lit = this.#lit.array as Float32Array;
    lit.fill(stars ? 0 : 1);
    if (stars) for (const s of stars) {
      const i = this.#index.get(spot(s));
      if (i !== undefined) lit[i] = 2;
    }
    this.#lit.needsUpdate = true;
  }

  /** Puts elements beside stars. */
  tag(tags: Tag[]) {
    this.#tags = tags.filter((t) => this.#index.has(spot(t.star)));
    // Leave the ones already there alone, or their animations would start again.
    const keep = new Set(this.#tags.map((t) => t.el));
    for (const el of [...this.#labels.children]) if (!keep.has(el as HTMLElement)) el.remove();
    for (const { el } of this.#tags) if (!el.isConnected) this.#labels.append(el);
  }

  /** Joins stars with glowing lines, which draw themselves in. */
  join(pairs: [Place, Place][]) {
    if (this.#lines) this.#scene.remove(this.#lines);
    this.#lines = null;
    if (!pairs.length) return;
    const g = new LineSegmentsGeometry().setPositions(pairs.flatMap(([a, b]) => [...this.#at(a).toArray(), ...this.#at(b).toArray()]));
    this.#lines = new LineSegments2(g, new LineMaterial({ color: 0xffd479, linewidth: 2.2, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthTest: false }));
    this.#pairs = pairs.length;
    this.#lines.frustumCulled = false;
    this.#drawn = this.#calm ? pairs.length : 0;
    this.#scene.add(this.#lines);
  }

  fly(to: Place, far = 70) {
    const p = this.#at(to);
    Object.assign(this.#goal, { x: p.x, y: p.y, far });
  }

  /** Pulls back until every one of these stars is in view. */
  frame(stars: Place[], margin = 1.3) {
    if (!stars.length) return this.home();
    this.#goal.turn = Math.round(this.#look.turn / (2 * Math.PI)) * 2 * Math.PI; // north up, the short way round
    const xs = stars.map((s) => s.x - this.#centre.x), ys = stars.map((s) => s.y - this.#centre.y);
    const [l, r, b, t] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const tall = Math.tan((this.#camera.fov * Math.PI) / 360) * 2;
    const far = Math.max((r - l) / (tall * this.#camera.aspect), (t - b) / (tall * (1 - this.#bottom / (this.canvas.clientHeight || 1))), 45) * margin;
    Object.assign(this.#goal, { x: (l + r) / 2, y: (b + t) / 2, far: Math.min(far, 1000) });
  }

  home() {
    Object.assign(this.#goal, { x: 0, y: 0, far: this.#camera.aspect < 0.8 ? 330 : 270 });
  }

  /** Keeps the middle of the view clear of a panel this many pixels tall. */
  inset(bottom: number) {
    this.#bottom = bottom;
    this.#resize();
  }

  #at(s: Place) {
    return new THREE.Vector3(s.x - this.#centre.x, s.y - this.#centre.y, (depth(s.x, s.y) - 0.5) * 36);
  }

  #resize() {
    const box = this.canvas.parentElement;
    if (!box) return;
    const { clientWidth: w, clientHeight: tall } = box;
    if (!w || !tall) return;
    this.#gl.setSize(w, tall, false);
    this.#camera.aspect = w / tall;
    if (this.#bottom) this.#camera.setViewOffset(w, tall, 0, this.#bottom / 2, w, tall);
    else this.#camera.clearViewOffset();
    this.#camera.updateProjectionMatrix();
    this.#uniforms.scale.value = tall * this.#gl.getPixelRatio() * 0.42;
  }

  #frame(t: number) {
    const dt = Math.min(0.1, t - this.#last);
    this.#last = t;
    const look = this.#look, goal = this.#goal, k = this.#calm ? 1 : 1 - Math.exp(-dt * 3.2);
    if (this.drifting && !this.#calm) goal.turn += dt * 0.018;
    for (const f of ["x", "y", "far", "turn"] as const) look[f] += (goal[f] - look[f]) * k;
    const tilt = 0.62;
    this.#camera.up.set(Math.sin(look.turn), Math.cos(look.turn), 0);
    this.#camera.position.set(look.x - Math.sin(look.turn) * Math.sin(tilt) * look.far, look.y - Math.cos(look.turn) * Math.sin(tilt) * look.far, Math.cos(tilt) * look.far);
    this.#camera.lookAt(look.x, look.y, 0);
    this.#uniforms.time.value = this.#calm ? 0 : t;
    if (this.#lines) {
      this.#drawn = Math.min(this.#pairs, this.#drawn + dt * Math.max(3, this.#pairs / 4));
      this.#lines.geometry.instanceCount = Math.floor(this.#drawn);
    }
    this.#gl.render(this.#scene, this.#camera);
    const box = this.canvas.getBoundingClientRect();
    const spots = this.#tags.map((t) => this.#project(t.star, box));
    for (const [i, { el }] of this.#tags.entries()) {
      const p = spots[i];
      // A name goes to the left when another star is close on the right.
      el.classList.toggle("left", spots.some((q, j) => j !== i && q.x >= p.x && q.x - p.x < 90 && Math.abs(q.y - p.y) < 18 && (q.x > p.x || j > i)));
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      el.style.visibility = p.seen ? "" : "hidden";
    }
  }

  #project(s: Place, box: DOMRect) {
    const v = this.#at(s).project(this.#camera);
    return { x: ((v.x + 1) / 2) * box.width, y: ((1 - v.y) / 2) * box.height, seen: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }

  /** Where a star is on the page, for tests and effects. */
  where(s: Place) {
    return this.#project(s, this.canvas.getBoundingClientRect());
  }

  #touch() {
    const c = this.canvas, on = { signal: this.#stop.signal };
    const down = new Map<number, { x: number; y: number }>();
    let moved = 0, spread = 0;
    c.style.touchAction = "none";
    const pan = (dx: number, dy: number) => {
      const per = (2 * Math.tan((this.#camera.fov * Math.PI) / 360) * this.#look.far) / c.clientHeight;
      const [sin, cos] = [Math.sin(this.#look.turn), Math.cos(this.#look.turn)], up = (dy * per) / Math.cos(0.62), side = -dx * per;
      for (const l of [this.#look, this.#goal]) {
        l.x = clamp(l.x + side * cos + up * sin, REACH);
        l.y = clamp(l.y - side * sin + up * cos, REACH);
      }
    };
    const zoom = (by: number) => (this.#goal.far = Math.min(420, Math.max(35, this.#goal.far * by)));
    c.addEventListener("pointerdown", (e) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 1) moved = 0;
      spread = 0;
      c.setPointerCapture(e.pointerId);
    }, on);
    c.addEventListener("pointermove", (e) => {
      const from = down.get(e.pointerId);
      if (!from) return;
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 8 || down.size > 1) pan(dx / down.size, dy / down.size);
      if (down.size === 2) {
        const [a, b] = [...down.values()], now = Math.hypot(a.x - b.x, a.y - b.y);
        if (spread) zoom(spread / now);
        spread = now;
        moved = 99;
      }
    }, on);
    const up = (e: PointerEvent) => {
      if (down.delete(e.pointerId) && !down.size && moved <= 8 && e.type === "pointerup") this.#pick(e);
    };
    c.addEventListener("pointerup", up, on);
    c.addEventListener("pointercancel", up, on);
    c.addEventListener("wheel", (e) => (e.preventDefault(), zoom(Math.exp(e.deltaY * 0.0012))), { ...on, passive: false });
  }

  #pick(e: PointerEvent) {
    const box = this.canvas.getBoundingClientRect(), lit = this.#lit.array;
    let best: System | null = null, near = e.pointerType === "mouse" ? 22 : 34;
    this.stars.forEach((s, i) => {
      if (!lit[i]) return;
      const p = this.#project(s, box), d = Math.hypot(p.x - (e.clientX - box.left), p.y - (e.clientY - box.top));
      if (p.seen && d < near) (best = s), (near = d);
    });
    if (best) this.onpick(best);
  }
}

const clamp = (v: number, to: number) => Math.max(-to, Math.min(to, v));
/** A number from 0 to 1 that is always the same for a star. Decoration only. */
function depth(x: number, y: number) {
  let n = Math.imul(x ^ 0x5bd1e995, 0x1b873593) ^ Math.imul(y ^ 0x2545f491, 0xcc9e2d51 | 0);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 2 ** 32;
}
