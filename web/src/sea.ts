// The patch of galaxy a hunt plays in: a sea of real stars that can be dragged,
// zoomed and tapped, or left to drift on the big screen. The stage draws it
// (scene.ts), in front of the painted galaxy.
import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { REACH } from "yonder-kit/clue";
import type { StarPoint, System } from "yonder-kit/galaxy";
import type { Place } from "./chain.ts";
import { spot } from "./chain.ts";
import type { Line } from "./crew.ts";
import type { Patch } from "./live.ts";

const VERTEX = `
attribute vec3 tint; attribute float size; attribute float lit; attribute float seed;
uniform float time; uniform float scale;
varying vec3 vTint;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  float twinkle = 0.85 + 0.15 * sin(time * (0.6 + seed) + seed * 40.0);
  float pulse = lit > 1.5 ? 1.25 + 0.3 * sin(time * 3.0 + seed * 6.0) : 1.0;
  vTint = tint * (lit < 0.5 ? 0.13 : lit < 1.5 ? 0.6 * lit * twinkle : 1.25);
  gl_PointSize = clamp(scale * size * pulse * (lit > 1.5 ? 2.3 : 1.0) / -at.z, lit > 1.5 ? 9.0 : 1.4, 90.0);
  gl_Position = projectionMatrix * at;
}`;
const FRAGMENT = `
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.42, 0.12, d), glow = pow(1.0 - d, 2.4) * 0.65;
  gl_FragColor = vec4(pow(vTint * (glow + core * 1.6), vec3(2.0)), 1.0); // the stage works in linear light
}`;

const SIZES = [15, 11.5, 9, 7.5, 6.5, 5.4, 4.4]; // hot stars are big and few
const NEAR = 35, FAR = 420;

export interface Tag {
  star: Place;
  el: HTMLElement;
}

/** How far down a phone's page names stay faded out, in pixels (#tags in hunt.css). */
const UNDER_CLOCK = 112;

/** Glowing lines between stars, each growing from its first star to its second. */
class Threads {
  #group: THREE.Group;
  #look: Record<string, unknown>;
  #lines: LineSegments2 | null = null;
  #ends: [THREE.Vector3, THREE.Vector3][] = [];
  #keys: string[] = [];
  /** How many are drawn, with a fraction for the one that is growing. */
  #drawn = 0;
  #pace = 1;

  constructor(group: THREE.Group, look: Record<string, unknown>) {
    this.#group = group;
    this.#look = look;
  }

  /** Those already there stay as they are, and only new ones grow. */
  set(lines: { key: string; ends: [THREE.Vector3, THREE.Vector3] }[]) {
    const there = this.#keys.slice(0, Math.floor(this.#drawn)), wanted = new Map(lines.map((l) => [l.key, l]));
    const old = there.filter((k) => wanted.has(k)), kept = new Set(old), order = [...old.map((k) => wanted.get(k)!), ...[...wanted.values()].filter((l) => !kept.has(l.key))];
    if (order.length === this.#keys.length && order.every((l, i) => l.key === this.#keys[i])) return;
    if (this.#lines) this.#group.remove(this.#lines), this.#lines.geometry.dispose();
    this.#lines = null;
    this.#keys = order.map((l) => l.key);
    this.#ends = order.map((l) => l.ends);
    this.#drawn = old.length;
    this.#pace = Math.max(0.9, (order.length - old.length) / 4); // one takes a second, and a whole constellation four
    if (!order.length) return;
    const g = new LineSegmentsGeometry().setPositions(this.#ends.flatMap(([a, b]) => [...a.toArray(), ...b.toArray()]));
    this.#lines = new LineSegments2(g, new LineMaterial({ ...this.#look, transparent: true, blending: THREE.AdditiveBlending, depthTest: false }));
    this.#lines.frustumCulled = false;
    this.#lines.geometry.instanceCount = old.length;
    this.#group.add(this.#lines);
  }

  grow(sec: number) {
    if (!this.#lines || this.#drawn >= this.#ends.length) return;
    const from = Math.floor(this.#drawn), end = this.#lines.geometry.attributes.instanceEnd as THREE.InterleavedBufferAttribute;
    this.#drawn = Math.min(this.#ends.length, this.#drawn + sec * this.#pace);
    for (let i = from; i < Math.min(this.#ends.length, this.#drawn + 1); i++) {
      const [a, b] = this.#ends[i], tip = a.clone().lerp(b, Math.min(1, this.#drawn - i));
      end.setXYZ(i, tip.x, tip.y, tip.z);
    }
    end.data.needsUpdate = true;
    this.#lines.geometry.instanceCount = Math.ceil(this.#drawn);
  }
}

export class Sea {
  readonly group = new THREE.Group();
  readonly stars: System[];
  /** Called with the star nearest to a tap, among those that can be picked. */
  onpick: (s: System) => void = () => {};
  /** Sways slowly and shows every star: for a screen nobody touches. */
  drifting = false;

  #centre: Place;
  #deep: number;
  #camera: THREE.PerspectiveCamera;
  #canvas: HTMLCanvasElement;
  #labels: HTMLElement;
  /** How wide each tag's words are, once they have been laid out. */
  #widths: number[] = [];
  #pix: { value: number };
  #lit: THREE.BufferAttribute;
  #outside: THREE.BufferAttribute;
  #uniforms = { time: { value: 0 }, scale: { value: 600 } };
  #index = new Map<string, number>();
  #look = { x: 0, y: 0, far: 380, turn: 0 };
  #goal = { x: 0, y: 0, far: 250, turn: 0 };
  #tags: Tag[] = [];
  #bright = new Threads(this.group, { color: 0xffcf8a, linewidth: 2.2, opacity: 0.85 });
  #faint = new Threads(this.group, { color: 0x9fb4d8, linewidth: 1.3, opacity: 0.32 });
  #rings: LineSegments2 | null = null;
  #calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Pixels covered by a sheet at the bottom, and by one on the left. */
  #floor = 0;
  #left = 0;
  /** The stars being kept in view, until something else moves it. */
  #framed: { stars: Place[]; margin: number } | null = null;

  constructor(camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement, pix: { value: number }, labels: HTMLElement, { stars, centre, around, flat }: Patch) {
    this.#deep = flat ? 4 : 36;
    this.#camera = camera;
    this.#canvas = canvas;
    this.#pix = pix;
    this.#labels = labels;
    this.#centre = centre;
    this.stars = stars;
    const colors = new Map(stars.map((s) => [s.star.cls, new THREE.Color().setStyle(s.star.color, THREE.LinearSRGBColorSpace)]));
    const faint = 1 / (REACH * 1.2);
    this.#lit = this.#points(stars.map((s) => ({ x: s.x, y: s.y, cls: s.star.cls })), colors, () => 1);
    // Neighbours fade with distance, so the patch has no edge.
    this.#outside = this.#points(around, colors, (x, y) => 0.55 * Math.max(0, Math.min(1, (REACH * 2.2 - Math.hypot(x, y)) * faint)));
    stars.forEach((s, i) => this.#index.set(spot(s), i));
    this.#touch();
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
    this.group.add(points);
    return lit;
  }

  show(on: boolean) {
    this.group.visible = on;
    this.#labels.hidden = !on;
  }

  /** Lights up some stars and dims the rest; null shows them all alike.
   *  `quietly`: they only keep their own light, for when there are thousands. */
  light(stars: Iterable<Place> | null, quietly = false) {
    const lit = this.#lit.array as Float32Array;
    lit.fill(stars ? 0 : 1);
    if (stars) for (const s of stars) {
      const i = this.#index.get(spot(s));
      if (i !== undefined) lit[i] = quietly ? 1.45 : 2;
    }
    (this.#outside.array as Float32Array).fill(stars ? 0 : 1);
    this.#lit.needsUpdate = this.#outside.needsUpdate = true;
  }

  /** Puts elements beside stars. */
  tag(tags: Tag[]) {
    this.#tags = tags.filter((t) => this.#index.has(spot(t.star)));
    // Leave the ones already there alone, or their animations would start again.
    const keep = new Set(this.#tags.map((t) => t.el));
    for (const el of [...this.#labels.children]) if (!keep.has(el as HTMLElement)) el.remove();
    for (const { el } of this.#tags) if (!el.isConnected) this.#labels.append(el);
    this.#widths = [];
  }

  /** Joins stars with glowing lines, which draw themselves in. New ones are added to those already there. */
  join(bright: Line[], faint: Line[] = []) {
    const strung = (lines: Line[]) => lines.map(([a, b]) => ({ key: [a, b].map(spot).join(" "), ends: [this.#at(a), this.#at(b)] as [THREE.Vector3, THREE.Vector3] }));
    this.#bright.set(strung(bright));
    this.#faint.set(strung(faint));
  }

  /** Draws circles round stars, as far out as each radius. */
  ring(circles: { at: Place; radius: number }[]) {
    if (this.#rings) this.group.remove(this.#rings), this.#rings.geometry.dispose();
    this.#rings = null;
    if (!circles.length) return;
    const sides = 120, along = (k: number, r: number) => [Math.cos((k / sides) * 2 * Math.PI) * r, Math.sin((k / sides) * 2 * Math.PI) * r];
    const positions = circles.flatMap(({ at, radius }) => {
      const c = this.#at(at);
      return Array.from({ length: sides }, (_, k) => [k, k + 1].flatMap((j) => { const [x, y] = along(j, radius); return [c.x + x, c.y + y, 0]; })).flat();
    });
    this.#rings = new LineSegments2(new LineSegmentsGeometry().setPositions(positions), new LineMaterial({ color: 0x8fd8c8, linewidth: 1.4, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthTest: false }));
    this.#rings.frustumCulled = false;
    this.group.add(this.#rings);
  }

  fly(to: Place, far = 70) {
    const p = this.#at(to);
    this.#framed = null;
    Object.assign(this.#goal, { x: p.x, y: p.y, far });
  }

  /** Pulls back until every one of these stars is in view. */
  frame(stars: Place[], margin = 1.3) {
    if (!stars.length) return this.home();
    this.#framed = { stars, margin };
    this.#goal.turn = Math.round(this.#look.turn / (2 * Math.PI)) * 2 * Math.PI; // north up, the short way round
    const xs = stars.map((s) => s.x - this.#centre.x), ys = stars.map((s) => s.y - this.#centre.y);
    const [l, r, b, t] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const tall = Math.tan((this.#camera.fov * Math.PI) / 360) * 2, top = innerWidth <= 760 ? UNDER_CLOCK : 0;
    const far = Math.max((r - l) / (tall * this.#camera.aspect * (1 - this.#left / innerWidth)), (t - b) / (tall * Math.max(0.2, 1 - (this.#floor + top) / innerHeight)), 45, this.#deep * 3) * margin; // too close, and a star's depth throws it off the middle
    const away = Math.min(far, 1000), lower = (top * 0.35 * tall * away) / innerHeight / Math.cos(this.#tilt(away)); // down from under the clock
    Object.assign(this.#goal, { x: (l + r) / 2, y: (b + t) / 2 + lower, far: away });
  }

  home() {
    this.#framed = null;
    Object.assign(this.#goal, { x: 0, y: 0, far: this.drifting ? 345 : this.#camera.aspect < 0.8 ? 330 : 270 });
  }

  /** Tells it how much of the page is covered. The stage moves the picture clear of it. */
  inset(bottom: number, left = 0) {
    this.#floor = bottom;
    this.#left = left;
    if (this.#framed) this.frame(this.#framed.stars, this.#framed.margin);
  }

  /** Closes in on a star until it fills the view. The caller cuts away. */
  async plunge(to: Place, sec: number) {
    if (this.#calm) return;
    const p = this.#at(to), before = { ...this.#goal };
    this.#framed = null;
    Object.assign(this.#goal, { x: p.x, y: p.y, far: 3 });
    await new Promise((r) => setTimeout(r, sec * 1000));
    // Out of sight by now. Coming back, it pulls out to where it was.
    Object.assign(this.#goal, before);
    this.#look.far = before.far * 0.6;
  }

  #at(s: Place) {
    return new THREE.Vector3(s.x - this.#centre.x, s.y - this.#centre.y, (depth(s.x, s.y) - 0.5) * this.#deep);
  }

  /** The camera leans back as it pulls out, until the heart of the galaxy rises over the stars. */
  #tilt = (far = this.#look.far) => 0.6 + 0.42 * Math.max(0, Math.min(1, (far - 70) / 200));

  /** Moves the camera and the tags. The stage calls it every frame while the sea shows. */
  update(t: number, since: number) {
    const dt = Math.min(0.1, since), look = this.#look, goal = this.#goal, k = this.#calm ? 1 : 1 - Math.exp(-dt * 3.2);
    if (this.drifting && !this.#calm) goal.turn = 0.14 * Math.sin(t * 0.05); // a sway, so the bright heart of the galaxy stays clear of the words
    for (const f of ["x", "y", "far", "turn"] as const) look[f] += (goal[f] - look[f]) * k;
    const tilt = this.#tilt(), camera = this.#camera;
    camera.up.set(Math.sin(look.turn) * Math.cos(tilt), Math.cos(look.turn) * Math.cos(tilt), Math.sin(tilt));
    camera.position.set(look.x - Math.sin(look.turn) * Math.sin(tilt) * look.far, look.y - Math.cos(look.turn) * Math.sin(tilt) * look.far, Math.cos(tilt) * look.far);
    camera.lookAt(look.x, look.y, 0);
    camera.up.set(0, 1, 0);
    this.#uniforms.time.value = this.#calm ? 0 : t;
    this.#uniforms.scale.value = innerHeight * this.#pix.value * 0.42;
    for (const threads of [this.#bright, this.#faint]) threads.grow(this.#calm ? Infinity : dt);
    camera.updateMatrixWorld();
    if (!this.#widths[0]) this.#widths = this.#tags.map(({ el }) => (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0);
    const spots = this.#tags.map((t) => this.where(t.star)), shown: number[] = [];
    for (const [i, { el }] of this.#tags.entries()) {
      const p = spots[i];
      // A name goes to the left at the edge, or when another star is close on the right.
      el.classList.toggle("left", p.x > innerWidth - 80 || spots.some((q, j) => j !== i && q.x >= p.x && q.x - p.x < 90 && Math.abs(q.y - p.y) < 18 && (q.x > p.x || j > i)));
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      // An event's name gives way to the ones before it, until there is room for both.
      const clash = el.classList.contains("event") && shown.some((j) => Math.abs(spots[j].x - p.x) < (this.#widths[i] + this.#widths[j]) / 2 + 10 && Math.abs(spots[j].y - p.y) < 22);
      if (p.seen && !clash) shown.push(i);
      el.style.visibility = p.seen && !clash ? "" : "hidden";
    }
  }

  /** Where a star is on the page. */
  where(s: Place) {
    const v = this.#at(s).project(this.#camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight, seen: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }

  #touch() {
    const c = this.#canvas, down = new Map<number, { x: number; y: number }>();
    let moved = 0, spread = 0;
    const pan = (dx: number, dy: number) => {
      const per = (2 * Math.tan((this.#camera.fov * Math.PI) / 360) * this.#look.far) / innerHeight;
      const [sin, cos] = [Math.sin(this.#look.turn), Math.cos(this.#look.turn)], up = (dy * per) / Math.cos(this.#tilt()), side = -dx * per;
      this.#framed = null;
      for (const l of [this.#look, this.#goal]) {
        l.x = clamp(l.x + side * cos + up * sin, REACH);
        l.y = clamp(l.y - side * sin + up * cos, REACH);
      }
    };
    const zoom = (by: number) => {
      this.#framed = null;
      this.#goal.far = Math.min(FAR, Math.max(NEAR, this.#goal.far * by));
    };
    c.addEventListener("pointerdown", (e) => {
      if (!this.group.visible) return;
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 1) moved = 0;
      spread = 0;
      c.setPointerCapture(e.pointerId);
    });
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
    });
    const up = (e: PointerEvent) => {
      if (down.delete(e.pointerId) && !down.size && moved <= 8 && e.type === "pointerup" && this.group.visible) this.#pick(e);
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", (e) => this.group.visible && (e.preventDefault(), zoom(Math.exp(e.deltaY * 0.0012))), { passive: false });
  }

  #pick(e: PointerEvent) {
    const lit = this.#lit.array;
    let best: System | null = null, near = e.pointerType === "mouse" ? 22 : 34;
    this.stars.forEach((s, i) => {
      if (!lit[i]) return;
      const p = this.where(s), d = Math.hypot(p.x - e.clientX, p.y - e.clientY);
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
