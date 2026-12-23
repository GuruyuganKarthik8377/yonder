// Shooting stars: one for each transaction on Stellar, and a long golden one for
// a star claimed in Yonder. Drawn in one call, and moved by the graphics chip.
import * as THREE from "three";
import { reducedMotion } from "./show.ts";

const MOST = 160; // in the sky at once
const FAR = 4500;

const VERTEX = /* glsl */ `
attribute vec3 from; attribute vec3 way; attribute vec3 tint; attribute vec4 how; attribute vec2 corner;
uniform float uTime; uniform vec2 uSize;
varying vec2 vAt; varying vec3 vTint;
vec4 place(float turn) { return projectionMatrix * viewMatrix * vec4(cameraPosition + (from * cos(turn) + way * sin(turn)) * ${FAR.toFixed(1)}, 1.0); }
void main() {
  float age = (uTime - how.x) / how.y; // how: birth, life, length, width in pixels
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (age <= 0.0 || age >= 1.0) return;
  float turn = age * how.y * 0.42;
  vec4 head = place(turn), tail = place(max(0.0, turn - how.z));
  if (head.w <= 0.0 || tail.w <= 0.0) return;
  vec2 along = (head.xy / head.w - tail.xy / tail.w) * uSize;
  vec2 across = normalize(vec2(-along.y, along.x) + 1e-5) * how.w / uSize;
  vec4 at = corner.x > 0.5 ? head : tail;
  gl_Position = vec4(at.xy + across * corner.y * at.w, at.zw);
  vAt = corner;
  vTint = tint * sin(3.1416 * age);
}`;
const FRAGMENT = /* glsl */ `
varying vec2 vAt; varying vec3 vTint;
void main() { gl_FragColor = vec4(vTint * pow(vAt.x, 1.8) * (1.0 - vAt.y * vAt.y), 1.0); }`;

export class Meteors {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  #next = 0;
  #due: { at: number; gold: boolean }[] = [];
  #t = 0;
  #attributes: Record<"from" | "way" | "tint" | "how", THREE.BufferAttribute>;

  constructor() {
    const g = new THREE.BufferGeometry(), attribute = (n: number) => new THREE.BufferAttribute(new Float32Array(MOST * 4 * n), n).setUsage(THREE.DynamicDrawUsage);
    this.#attributes = { from: attribute(3), way: attribute(3), tint: attribute(3), how: attribute(4) };
    for (const [name, a] of Object.entries(this.#attributes)) g.setAttribute(name, a);
    g.setAttribute("position", attribute(3)); // unused, but three.js counts vertices by it
    g.setAttribute("corner", new THREE.BufferAttribute(new Float32Array(Array.from({ length: MOST }, () => [0, -1, 1, -1, 1, 1, 0, 1]).flat()), 2));
    g.setIndex(Array.from({ length: MOST }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat());
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uTime: { value: 0 }, uSize: { value: new THREE.Vector2(1, 1) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
  }

  /** Lets this many fall over the next seconds, spread out as real traffic is. */
  fall(plain: number, gold: number, sec: number) {
    if (reducedMotion) return;
    const some = (n: number, gold: boolean) => Array.from({ length: n }, () => ({ at: this.#t + Math.random() * sec, gold }));
    this.#due.push(...some(plain, false), ...some(gold, true));
    this.#due.sort((a, b) => b.at - a.at);
  }

  /** `low`: how far down the view they may start, from 1 at the top to -1. */
  update(t: number, camera: THREE.PerspectiveCamera, showing: boolean, low: number) {
    this.#t = t;
    this.mesh.visible = showing && !reducedMotion;
    this.mesh.material.uniforms.uTime.value = t;
    this.mesh.material.uniforms.uSize.value.set(innerWidth / 2, innerHeight / 2);
    while (this.#due.length && this.#due.at(-1)!.at <= t) {
      const { gold } = this.#due.pop()!;
      if (showing) this.#light(t, camera, gold, low);
    }
  }

  #light(t: number, camera: THREE.PerspectiveCamera, gold: boolean, low: number) {
    if (gold) low = Math.max(low, 0.6); // a golden one starts high and near the middle, to be seen
    const x = (Math.random() * 2.2 - 1.1) * (gold ? 0.5 : 1), y = low + Math.random() * ((gold ? 0.9 : 1.05) - low), slant = -Math.PI / 2 + (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.6);
    const tall = Math.tan((camera.fov * Math.PI) / 360);
    const from = new THREE.Vector3(x * tall * camera.aspect, y * tall, -1).normalize().applyQuaternion(camera.quaternion);
    const way = new THREE.Vector3(Math.cos(slant), Math.sin(slant), 0).applyQuaternion(camera.quaternion);
    way.addScaledVector(from, -way.dot(from)).normalize();
    const big = Math.random() ** 3, bright = gold ? 2.4 : 0.5 + big; // most are faint, a few are not
    const tint = gold ? [bright, bright * 0.62, bright * 0.2] : [bright * 0.86, bright * 0.93, bright];
    const how = gold ? [t, 2.2, 0.34, 3.2] : [t, 0.7 + Math.random() * 0.5, 0.06 + big * 0.14, 1.1 + big * 1.3];
    const i = this.#next;
    this.#next = (i + 1) % MOST;
    const { from: f, way: w, tint: c, how: h } = this.#attributes;
    for (let k = i * 4; k < i * 4 + 4; k++) f.setXYZ(k, from.x, from.y, from.z), w.setXYZ(k, way.x, way.y, way.z), c.setXYZ(k, tint[0], tint[1], tint[2]), h.setXYZW(k, how[0], how[1], how[2], how[3]);
    for (const a of [f, w, c, h]) a.needsUpdate = true;
  }
}
