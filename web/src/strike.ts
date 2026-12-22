// The asteroid strike: the first time you come near a star's ring station it hangs still; a rock hits the ring
// edge-on, tears a module off and leaves the station spinning. This file has the rock, the debris and the film
// shots; ship.ts decides when it starts and flies you in to dock afterwards. Our own staging, not a film's.
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fallSound } from "./audio.ts";
import { Particles } from "./particles.ts";
import { ROCK_FLAT, rockShape } from "./ship.ts";

const hash = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, y: number, z: number) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - X), v = f(y - Y), w = f(z - Z), mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const edge = (j: number, k: number) => mix(hash(X, Y + j, Z + k), hash(X + 1, Y + j, Z + k), u);
  return mix(mix(edge(0, 0), edge(1, 0), v), mix(edge(0, 1), edge(1, 1), v), w) * 2 - 1;
}
/** A rock: the shape the ship bumps into, with ridges, rubble and craters on it (rough: how far they may stray from that shape).
 *  Built on a cube, so no pole pinches it. */
const made = new Map<string, THREE.BufferGeometry>();
export function rockGeo(seg: number, rough = 1) {
  const old = made.get(`${seg} ${rough}`);
  if (old) return old;
  const box = new THREE.BoxGeometry(2, 2, 2, seg, seg, seg);
  box.deleteAttribute("normal");
  box.deleteAttribute("uv");
  const g = mergeVertices(box), p = g.attributes.position, d = new THREE.Vector3(), even = (v: number) => Math.tan((v * Math.PI) / 4);
  const pits = Array.from({ length: seg > 20 ? 60 : 14 }, (_, i) => ({ c: new THREE.Vector3(hash(i, 1, 2) - 0.5, hash(i, 3, 4) - 0.5, hash(i, 5, 6) - 0.5).normalize(), r: i < 14 ? 0.12 + 0.3 * hash(i, 7, 8) ** 2 : 0.05 + 0.09 * hash(i, 7, 8) }));
  const octaves = seg > 60 ? 6 : 4;
  for (let i = 0; i < p.count; i++) {
    d.set(even(p.getX(i)), even(p.getY(i)), even(p.getZ(i))).normalize();
    let k = 0;
    for (let o = 0, f = 2.2, a = 0.12; o < octaves; o++, f *= 2.1, a *= 0.52) k += a * (o < 2 ? noise(d.x * f, d.y * f, d.z * f) : 0.4 - Math.abs(noise(d.x * f, d.y * f, d.z * f)));
    for (const { c, r } of pits) {
      const t = d.distanceTo(c) / r;
      if (t < 1.5) k += r * (t < 1 ? 0.34 * (t * t - 0.76) : 0.08 * (1 - (t - 1) / 0.5)); // a bowl with a raised rim
    }
    k = rockShape(d) + k * rough;
    p.setXYZ(i, d.x * k, d.y * k * ROCK_FLAT, d.z * k);
  }
  g.computeVertexNormals();
  made.set(`${seg} ${rough}`, g);
  return g;
}

/** Everything finer than the mesh: small craters, cracks, grain, mineral veins. Worked out per pixel from the place on the
 *  rock, each height with its slope, so one look-up gives both colour and relief. */
const ROCK_GLSL = /* glsl */ `
  varying vec3 vRock; varying mat3 vRockN;
  float rkHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  vec4 rkNoise(vec3 x){ // value -1..1, slope
    vec3 i = floor(x), w = fract(x), u = w*w*w*(w*(w*6.0-15.0)+10.0), du = 30.0*w*w*(w*(w-2.0)+1.0);
    float a = rkHash(i), b = rkHash(i+vec3(1,0,0)), c = rkHash(i+vec3(0,1,0)), d = rkHash(i+vec3(1,1,0)), e = rkHash(i+vec3(0,0,1)), f = rkHash(i+vec3(1,0,1)), g = rkHash(i+vec3(0,1,1)), h = rkHash(i+vec3(1,1,1));
    float k0 = a, k1 = b-a, k2 = c-a, k3 = e-a, k4 = a-b-c+d, k5 = a-c-e+g, k6 = a-b-e+f, k7 = -a+b+c-d+e-f-g+h;
    return vec4(2.0*(k0+k1*u.x+k2*u.y+k3*u.z+k4*u.x*u.y+k5*u.y*u.z+k6*u.z*u.x+k7*u.x*u.y*u.z)-1.0,
      2.0*du*vec3(k1+k4*u.y+k6*u.z+k7*u.y*u.z, k2+k5*u.z+k4*u.x+k7*u.z*u.x, k3+k6*u.x+k5*u.y+k7*u.x*u.y));
  }
  vec4 rkPits(vec3 p, float f){ // height, slope
    vec3 q = p * f, b = floor(q - 0.5); vec4 o = vec4(0.0);
    for (int n = 0; n < 8; n++) {
      vec3 c = b + vec3(n & 1, (n >> 1) & 1, n >> 2); float h = rkHash(c + 7.7);
      vec3 v = q - c - 0.3 - 0.4 * vec3(rkHash(c + 1.3), rkHash(c + 2.9), rkHash(c + 4.1));
      float r = 0.14 + 0.38 * h * h, l = length(v), t = l / r;
      if (t > 1.5) continue;
      float e = exp(-25.0 * (t - 1.0) * (t - 1.0)) * 0.12, in1 = step(t, 1.0);
      o += vec4(r * (in1 * 0.42 * (t*t - 1.0) + e), (in1 * 0.84 * t - e * 50.0 * (t - 1.0)) * v / max(l, 1e-4));
    }
    return vec4(o.x / f, o.yzw);
  }
  vec3 rkSlope; float rkShine;
  vec3 rockColor(vec3 p){
    float px = length(fwidth(p)); // finer than a pixel would only shimmer
    #define SEEN(f) (1.0 - smoothstep(0.22, 0.6, px * (f)))
    vec4 patchy = rkNoise(p * 1.9 + 3.0), tint = rkNoise(p * 4.7 + 11.0);
    vec4 a = rkPits(p, 4.5) * SEEN(9.0), b = rkPits(p + 5.1, 12.0) * SEEN(24.0), c = rkPits(p + 9.4, 33.0) * SEEN(66.0);
    rkSlope = a.yzw * 1.2 + b.yzw * 1.1 + c.yzw * 0.8;
    float grain = 0.0, f = 8.0;
    for (int i = 0; i < 5; i++, f *= 2.17) { // ridged: broken stone, not cloud
      vec4 n = rkNoise(p.zxy * f + float(i) * 4.0); float k = SEEN(f), s = sign(n.x);
      grain += k * (0.42 - abs(n.x)) * 0.5;
      rkSlope -= k * 0.17 * s * n.zwy;
    }
    vec4 w = rkNoise(p * 7.0), n1 = rkNoise(p * 2.3 + w.x * 0.14 + 21.0), n2 = rkNoise(p * 3.1 - w.x * 0.12 + 40.0);
    float wide = 0.02 + px * 2.0, crack = (1.0 - smoothstep(0.0, wide, abs(n1.x))) * smoothstep(-0.15, 0.25, tint.x);
    float vein = (1.0 - smoothstep(0.0, 0.012 + px * 2.0, abs(n2.x - 0.12))) * smoothstep(0.05, 0.4, rkNoise(p * 2.7 + 60.0).x);
    rkSlope += crack * sign(n1.x) * normalize(n1.yzw + 1e-4) * 0.9;
    vec3 col = mix(vec3(0.25, 0.22, 0.195), vec3(0.6, 0.51, 0.42), smoothstep(-0.55, 0.6, patchy.x + grain * 0.35));
    col = mix(col, vec3(0.52, 0.31, 0.18), 0.5 * smoothstep(0.15, 0.7, tint.x)); // rust
    float low = a.x * 4.5 * 2.0 + b.x * 12.0 * 1.4 + c.x * 33.0; // crater floors dark, rims pale
    col *= clamp(1.0 + low * 1.9 + grain * 0.6, 0.3, 1.6);
    col *= 1.0 - 0.8 * crack;
    float fleck = step(0.93, rkHash(floor(p * 70.0))) * SEEN(140.0);
    col = mix(col, vec3(0.75, 0.72, 0.66), 0.65 * vein + 0.25 * fleck);
    rkShine = max(vein * 0.7, fleck);
    return col;
  }`;
let stone: THREE.MeshStandardMaterial | null = null;
export function rockMat() {
  if (stone) return stone;
  stone = new THREE.MeshStandardMaterial({ roughness: 1 });
  stone.onBeforeCompile = (sh) => {
    const put = (src: string, at: string, add: string) => src.replace(`#include <${at}>`, `#include <${at}>\n${add}`);
    sh.vertexShader = put(put(sh.vertexShader, "common", "varying vec3 vRock; varying mat3 vRockN;"), "begin_vertex", `vRock = position;
      vRockN = normalMatrix;
      #ifdef USE_INSTANCING
        vRockN = normalMatrix * mat3(instanceMatrix);
        vRock += mod(float(gl_InstanceID) * vec3(1.7, 2.3, 0.9), 17.0); // no two with the same craters
      #endif
      vRockN = mat3(normalize(vRockN[0]), normalize(vRockN[1]), normalize(vRockN[2]));`);
    sh.fragmentShader = put(put(put(put(sh.fragmentShader, "common", ROCK_GLSL), "color_fragment", "diffuseColor.rgb *= rockColor(vRock);"),
      "roughnessmap_fragment", "roughnessFactor = mix(1.0, 0.42, rkShine);"),
      "normal_fragment_maps", "{ vec3 sl = vRockN * rkSlope; normal = normalize(normal - sl + normal * dot(sl, normal)); }");
  };
  return stone;
}

/** Fire round the falling rock: a ball drawn out along +Z, its flames running back over it. Not physics: space has no air to burn in. */
const FLAME = { uTime: { value: 0 } };
const NOISE_GLSL = /* glsl */ `
  float fh(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float fn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(fh(i), fh(i+vec3(1,0,0)), f.x), mix(fh(i+vec3(0,1,0)), fh(i+vec3(1,1,0)), f.x), f.y),
      mix(mix(fh(i+vec3(0,0,1)), fh(i+vec3(1,0,1)), f.x), mix(fh(i+vec3(0,1,1)), fh(i+vec3(1,1,1)), f.x), f.y), f.z); }`;
const flameMat = () => new THREE.ShaderMaterial({
  uniforms: FLAME, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vS; ${NOISE_GLSL}
    void main(){
      vec3 d = normalize(position); float b = max(0.0, d.z), n = fn(vec3(d.xy * 3.0, d.z * 2.0 - uTime * 6.0));
      vec3 p = d; p.z += 2.8 * b * b * (0.6 + 0.8 * n); p.xy *= (1.0 - 0.35 * b) * (1.0 + (n - 0.4) * (0.2 + 0.9 * b));
      vP = p; vS = d.z;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vN = normalMatrix * normalize(vec3(d.xy, d.z / (1.0 + 5.6 * b))); vV = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vS; ${NOISE_GLSL}
    void main(){
      vec3 q = vec3(vP.xy * 4.5, vP.z * 1.3 - uTime * 8.0);
      float f = 0.5 * fn(q) + 0.32 * fn(q * 2.3 + 5.0) + 0.18 * fn(q * 5.1 + 9.0);
      float face = abs(dot(normalize(vN), normalize(vV))), tail = max(0.0, vS);
      float a = smoothstep(0.36 + 0.3 * tail, 0.78, f) * (0.16 + 0.84 * pow(1.0 - face, 1.3)) * smoothstep(0.0, 0.45, face) // no hard edge to the ball
        * (1.0 - smoothstep(0.45, 1.0, tail)) * smoothstep(0.25, 0.8, length(vV));
      vec3 c = mix(vec3(0.9, 0.12, 0.01), vec3(1.0, 0.42, 0.06), smoothstep(0.05, 0.4, a));
      gl_FragColor = vec4(mix(c, vec3(1.0, 0.82, 0.45), smoothstep(0.4, 0.9, a)) * a * 2.4, 1.0);
    }`,
});

const HIT = 8; // seconds into the scene
const CUTS = { rock: 3.4, pass: 4.7, ride: 5.8, loom: 6.9, close: 7.75, wide: 10.8, home: 16 };
export const SCENE = 19.5;
const SPEED = 9; // of the rock, system units/s: 4.5 km/s
const PASS = 5.25; // when it tears past the camera beside its path
const SIZE = 0.36;
const ease = (k: number) => ((k = Math.max(0, Math.min(1, k))), k * k * (3 - 2 * k));

interface Bit { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; turn: number; s: THREE.Vector3 }

export class Strike {
  t = 0;
  hit = false;
  shake = 0; // of the picture: 1 is the blow itself
  private rock: THREE.Mesh;
  private flames: THREE.Mesh; // two skins of fire, one inside the other
  private loose: THREE.InstancedMesh; // stones drifting along with the rock
  private chunks: THREE.Mesh[];
  private bits: { mesh: THREE.InstancedMesh; list: Bit[] }[];
  private big: { o: THREE.Object3D; v: THREE.Vector3; axis: THREE.Vector3; turn: number }[] = []; // the torn module and the two halves of the rock
  private sparks = new Particles(900, THREE.AdditiveBlending, 1.6);
  private smoke = new Particles(500, THREE.NormalBlending, 1.1);
  private flash: THREE.Sprite;
  private pod: THREE.Object3D;
  private scar = new THREE.Object3D(); // turns with the ring: the stump goes on venting
  private at = new THREE.Vector3(); // where the module was struck
  private mark = new THREE.Vector3(); // the rock's centre as it strikes
  private up = new THREE.Vector3();
  private path = new THREE.Vector3(); // back along the way the rock falls
  private right = new THREE.Vector3(); // as seen from in front of the port
  private real = 0; // seconds since the strike
  private since = 0; // scene seconds since the strike (slowed down just after it)
  private warm = true;
  private sound: ReturnType<typeof fallSound> = null;
  private heard = { t: 0, d: 0 }; // the last frame, for how fast it is closing in
  private look = new THREE.Vector3();
  private tilt = new THREE.Vector3();
  fill = 0.6; // how strongly the soft light beside the camera shines in this shot

  /** pods: the ring's modules. centre, n: the station and the way its port faces. */
  constructor(private parent: THREE.Object3D, pods: THREE.Object3D[], private centre: THREE.Vector3, private n: THREE.Vector3, hull: THREE.Material, glow: THREE.Texture | null) {
    const here = new THREE.Vector3(), best = new THREE.Vector3(0, -1e9, 0);
    this.pod = pods[0];
    for (const p of pods) if (p.getWorldPosition(here).y > best.y) (best.copy(here), (this.pod = p)); // the top of the ring
    this.at.copy(best);
    this.up.copy(best).sub(centre).normalize();
    this.right.crossVectors(this.up, n).normalize();
    this.path.copy(this.right).addScaledVector(this.up, 0.45).addScaledVector(n, 0.55).normalize(); // aslant, so the ring lies open ahead of it
    this.pod.parent!.add(this.scar);
    this.scar.position.copy(this.pod.position);
    this.mark.copy(this.at).addScaledVector(this.right, 0.62).addScaledVector(this.up, 0.16);
    const stone = rockMat(), small = rockGeo(4);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const any = () => new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
    this.rock = new THREE.Mesh(rockGeo(96), stone);
    this.rock.scale.setScalar(SIZE);
    // boulders lying on it, half sunk, and a swarm of loose stones round it
    const o = new THREE.Object3D(), rp = this.rock.geometry.attributes.position, boulders = new THREE.InstancedMesh(small, stone, 170);
    for (let i = 0; i < 170; i++) {
      o.position.fromBufferAttribute(rp, Math.floor(Math.random() * rp.count));
      o.quaternion.setFromAxisAngle(any(), rnd(0, 6));
      o.scale.set(1, rnd(0.6, 1), rnd(0.7, 1.2)).multiplyScalar(0.01 + 0.065 * Math.random() ** 3);
      o.updateMatrix();
      boulders.setMatrixAt(i, o.matrix);
    }
    boulders.frustumCulled = false;
    this.rock.add(boulders);
    const ball = new THREE.SphereGeometry(1, 64, 48), fire = flameMat(), outer = new THREE.Mesh(ball, fire);
    outer.scale.set(1.22, 1.22, 1.3);
    outer.rotation.z = 2;
    outer.frustumCulled = false;
    this.flames = new THREE.Mesh(ball, fire).add(outer);
    this.flames.scale.setScalar(SIZE * 1.08);
    this.flames.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.path);
    this.loose = new THREE.InstancedMesh(small, stone, 90);
    for (let i = 0; i < 90; i++) {
      o.position.copy(any()).multiplyScalar(rnd(0.42, 0.8)).addScaledVector(this.right, rnd(-0.05, 0.3));
      o.quaternion.setFromAxisAngle(any(), rnd(0, 6));
      o.scale.setScalar(0.003 + 0.028 * Math.random() ** 4);
      o.updateMatrix();
      this.loose.setMatrixAt(i, o.matrix);
    }
    this.chunks = [0.62, 0.45].map((k) => {
      const m = new THREE.Mesh(rockGeo(40), stone);
      m.scale.set(SIZE * k, SIZE * k * 0.8, SIZE * k * 1.1);
      return m;
    });
    const spray = (n: number, size: () => THREE.Vector3): Bit[] => Array.from({ length: n }, () => ({
      p: this.at.clone().addScaledVector(any(), rnd(0, 0.25)),
      // thrown on along the rock's path and out from the ring, in a ragged cone
      v: any().multiplyScalar(rnd(0.15, 1.1)).addScaledVector(this.right, -rnd(0.2, 2.6)).addScaledVector(this.up, rnd(-0.2, 0.9)),
      q: new THREE.Quaternion().setFromAxisAngle(any(), rnd(0, 6)), axis: any(), turn: rnd(1, 11), s: size(),
    }));
    const plate = hull;
    this.bits = [
      { list: spray(150, () => new THREE.Vector3(1, 0.8, 1.2).multiplyScalar(0.008 + 0.06 * Math.random() ** 3)), mesh: new THREE.InstancedMesh(small, stone, 150) },
      { list: spray(110, () => new THREE.Vector3(rnd(0.01, 0.09), rnd(0.002, 0.006), rnd(0.01, 0.05))), mesh: new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), plate, 110) },
      { list: spray(40, () => new THREE.Vector3(0.005, rnd(0.04, 0.26), 0.005)), mesh: new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), plate, 40) }, // broken struts
    ];
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd9a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flash.position.copy(this.at).addScaledVector(this.right, 0.35);
    this.flash.scale.setScalar(0.001);
    for (const o of this.all()) {
      o.frustumCulled = false; // also draws each once at the star's first frame, hidden behind the arrival flash, so nothing stalls mid-scene
      parent.add(o);
    }
    this.place(0);
  }

  private all() {
    return [this.rock, this.flames, this.loose, ...this.chunks, ...this.bits.map((b) => b.mesh), this.flash, this.sparks.points, this.smoke.points];
  }

  /** Runs every frame, scene or not: afterwards the wreckage keeps drifting and the stump venting. */
  update(dt: number, playing: boolean, pxPerUnit: number) {
    if (this.warm) {
      this.warm = false;
      for (const o of [this.rock, this.flames, this.loose, ...this.chunks, ...this.bits.map((b) => b.mesh), this.flash]) o.visible = false;
    }
    if (playing) {
      if (!this.t) this.sound = fallSound();
      this.t += dt;
      const s = this.t - HIT;
      this.rock.visible = this.flames.visible = this.loose.visible = !this.hit && this.t > 0.6;
      this.rock.position.copy(this.mark).addScaledVector(this.path, -s * SPEED);
      this.loose.position.copy(this.rock.position);
      this.flames.position.copy(this.rock.position);
      FLAME.uTime.value = this.t;
      this.loose.rotation.set(this.t * 0.5, 0, this.t * 0.3);
      this.rock.rotation.set(this.t * 1.9, this.t * 1.2, 1);
      this.shake = this.t < CUTS.rock ? 0 : 0.06 + 0.34 * ease((this.t - CUTS.pass) / (HIT - CUTS.pass)); // a rumble that grows as it bears down
      if (s >= 0) this.strike();
      else if (this.rock.visible) this.shed(dt);
    }
    if (!this.hit) {
      if (playing) this.smoke.update(dt, pxPerUnit), this.sparks.update(dt, pxPerUnit);
      return;
    }
    // time stretches for a moment as it strikes, so you can see it happen
    this.real += dt;
    const slow = playing ? 1 - 0.68 * ease(this.real / 0.25) * (1 - ease((this.real - 0.9) / 1.2)) : 1, step = dt * slow;
    this.since += step;
    this.shake = Math.exp(-this.real * 1.1);
    this.flash.visible = this.real < 1.2;
    this.flash.material.opacity = Math.exp(-this.real * 5);
    this.flash.scale.setScalar(0.6 + 3.4 * Math.exp(-this.real * 7));
    if (this.since < 90) this.place(step); // long gone from view by then
    else for (const o of [...this.chunks, ...this.bits.map((b) => b.mesh)]) o.visible = false;
    for (const b of this.big) (b.o.position.addScaledVector(b.v, step), b.o.rotateOnAxis(b.axis, b.turn * step));
    this.vent(step);
    this.sparks.update(step, pxPerUnit);
    this.smoke.update(step, pxPerUnit);
  }

  private place(dt: number) {
    const m = new THREE.Matrix4(), turn = new THREE.Quaternion();
    for (const { mesh, list } of this.bits) {
      list.forEach((b, i) => {
        b.p.addScaledVector(b.v, dt);
        b.q.premultiply(turn.setFromAxisAngle(b.axis, b.turn * dt));
        mesh.setMatrixAt(i, m.compose(b.p, b.q, b.s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Smoke, fire and embers torn off the tumbling rock, left behind as a tail. */
  private shed(dt: number) {
    for (let i = Math.floor(dt * 130 + Math.random()); i > 0; i--) {
      const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.smoke.emit({ pos: d.clone().multiplyScalar(SIZE * 0.9).add(this.rock.position), vel: d.multiplyScalar(0.3).addScaledVector(this.path, -SPEED * (0.6 + 0.3 * Math.random())),
        life: 0.5 + 0.7 * Math.random(), size0: 0.03, size1: 0.12 + 0.2 * Math.random(), alpha: 0.22, c0: this.dust, c1: this.dark });
    }
    for (let i = Math.floor(dt * 260 + Math.random()); i > 0; i--) {
      const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), ember = Math.random() < 0.3;
      this.sparks.emit({ pos: d.clone().multiplyScalar(SIZE).add(this.rock.position), vel: d.multiplyScalar(ember ? 0.9 : 0.25).addScaledVector(this.path, -SPEED * (0.62 + 0.25 * Math.random())),
        life: ember ? 0.5 + 0.6 * Math.random() : 0.2 + 0.3 * Math.random(), size0: ember ? 0.016 : 0.2, size1: ember ? 0.004 : 0.04, alpha: ember ? 1 : 0.3, c0: ember ? this.ember : this.flame, c1: this.red });
    }
  }

  private strike() {
    if (this.hit) return;
    this.hit = true;
    this.sound?.stop();
    this.rock.visible = this.flames.visible = this.loose.visible = false;
    for (const o of [...this.chunks, ...this.bits.map((b) => b.mesh)]) o.visible = true;
    // the module tears off; the rock breaks in two and goes on past
    this.parent.attach(this.pod);
    const go = (o: THREE.Object3D, l: number, u: number, out: number, turn: number) =>
      this.big.push({ o, v: this.right.clone().multiplyScalar(-l).addScaledVector(this.up, u).addScaledVector(this.n, out), axis: new THREE.Vector3(0.6, turn > 1 ? 0.3 : -0.8, 0.5).normalize(), turn });
    go(this.pod, 0.85, 0.5, 0.15, 1.7);
    this.chunks.forEach((c, i) => {
      c.position.copy(this.mark).addScaledVector(this.up, i ? -0.08 : 0.2).addScaledVector(this.n, i ? 0.14 : -0.1);
      go(c, i ? 2.3 : 1.9, i ? 0.75 : 0.8, i ? 1.5 : -0.4, i ? 4.5 : 2.4); // the smaller one comes at the camera
    });
    const hot = new THREE.Color(1, 0.85, 0.55);
    const dir = () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    for (let i = 0; i < 620; i++) {
      const v = dir().multiplyScalar(0.4 + 3.4 * Math.random() ** 2).addScaledVector(this.right, -1.1 * Math.random()).addScaledVector(this.up, 0.3 * Math.random());
      this.sparks.emit({ pos: this.flash.position, vel: v, life: 0.5 + 2.2 * Math.random(), size0: 0.014 + 0.02 * Math.random(), size1: 0.004, alpha: 1, c0: hot, c1: this.red, drag: 0.25 });
    }
    for (let i = 0; i < 260; i++) {
      const v = dir().multiplyScalar(0.1 + 0.55 * Math.random()).addScaledVector(this.right, -0.5 * Math.random());
      this.smoke.emit({ pos: this.flash.position.clone().addScaledVector(dir(), 0.15 * Math.random()), vel: v, life: 2 + 4 * Math.random(), size0: 0.05, size1: 0.35 + 0.3 * Math.random(), alpha: 0.22, c0: this.dust, c1: this.dark, drag: 0.5 });
    }
  }

  private flame = new THREE.Color(1, 0.45, 0.08);
  private red = new THREE.Color(0.9, 0.2, 0.03);
  private dust = new THREE.Color(0x8d8175);
  private dark = new THREE.Color(0x2c2925);
  private white = new THREE.Color(0xbfd0dc);
  private ember = new THREE.Color(1, 0.6, 0.25);
  private vent(dt: number) {
    const left = 1 - this.since / 40;
    if (left <= 0) return;
    const p = this.scar.getWorldPosition(this.look), out = p.clone().sub(this.centre).normalize();
    for (let i = Math.floor(dt * 34 * left + Math.random()); i > 0; i--) {
      const v = out.clone().multiplyScalar(0.35 + 0.3 * Math.random()).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.16));
      this.smoke.emit({ pos: p, vel: v, life: 1 + Math.random(), size0: 0.02, size1: 0.2, alpha: 0.16 * left, c0: this.white, c1: this.white });
    }
    if (Math.random() < dt * 1.6 * left) for (let i = 0; i < 26; i++) // a short circuit in the torn wiring
      this.sparks.emit({ pos: p, vel: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.8), life: 0.3 + 0.5 * Math.random(), size0: 0.012, size1: 0.003, alpha: 1, c0: this.white, c1: this.ember });
  }

  /** How bright the fire lights the rock, then the blast the wreck, and where from. */
  blast(at: THREE.Vector3) {
    if (!this.hit) {
      at.copy(this.rock.position).addScaledVector(this.path, -0.75);
      return 0.07 + 0.02 * Math.sin(this.t * 37) * Math.sin(this.t * 23);
    }
    at.copy(this.flash.position).addScaledVector(this.n, 0.3);
    return Math.exp(-this.real * 2.6);
  }

  /** 0 before the strike, 1 once the station has its full spin. */
  get spun() {
    return this.hit ? ease(this.since / 5) : 0;
  }

  /** Skip to the end of it. */
  finish(dt = 0) {
    this.t = SCENE;
    if (this.hit) return;
    this.strike();
    this.since = 5;
    this.place(5 + dt);
    for (const b of this.big) b.o.position.addScaledVector(b.v, 5);
  }

  /** Where the rock is at scene time t. */
  rockAt(t: number, out: THREE.Vector3) {
    return out.copy(this.mark).addScaledVector(this.path, -(t - HIT) * SPEED);
  }

  /** The shots with the rock in front of the camera. */
  get falling() {
    return this.t >= CUTS.rock && this.t < CUTS.close;
  }

  /** Is the scene away from the lander (the two shots at the ring and the wide one)? */
  get away() {
    return this.t >= CUTS.rock && this.t < CUTS.home;
  }
  get home() {
    return Math.max(0, (this.t - CUTS.home) / (SCENE - CUTS.home));
  }

  private hear(cam: THREE.PerspectiveCamera) {
    const h = this.heard, d = cam.position.distanceTo(this.rock.position), v = (h.d - d) / Math.max(this.t - h.t, 1e-3) / SPEED;
    h.t = this.t;
    h.d = d;
    const side = this.look.copy(this.rock.position).sub(cam.position).divideScalar(d).dot(this.tilt.set(1, 0, 0).applyQuaternion(cam.quaternion));
    this.sound?.set(Math.min(1, (1.3 * SIZE) / (d * Math.tan((cam.fov * Math.PI) / 360))), ease((this.t - CUTS.rock) / (HIT - CUTS.rock)),
      Math.abs(v) < 1.2 ? v : 0, side); // faster than the rock itself: a cut, not a move
  }

  /** Where the camera stands while the scene is away from the lander. Each shot is a straight cut. */
  shot(cam: THREE.PerspectiveCamera) {
    const { t, right: r, up: u, n, look } = this, from = cam.position, tilt = this.tilt.copy(u);
    this.fill = 0.6;
    if (t < CUTS.pass) {
      // from its dark side: it slides across the star and puts it out
      const o = t - 4.1;
      const away = look.copy(this.rock.position).normalize();
      from.copy(this.rock.position).addScaledVector(away, 1.7).addScaledVector(this.path, 1.3 * o);
      look.set(0, 0, 0);
      cam.fov = 48;
      this.fill = 0.2;
    } else if (t < CUTS.ride) {
      // beside its path: out of the dark, past the lens and gone, the camera whipping round after it
      from.copy(this.mark).addScaledVector(this.path, (HIT - PASS) * SPEED).addScaledVector(n, 0.8).addScaledVector(u, -0.45);
      look.copy(this.rock.position).addScaledVector(this.path, 0.3);
      cam.fov = 52;
      this.fill = 1.5;
    } else if (t < CUTS.loom) {
      // on its back, low over the craters, the station coming up over the edge
      const k = (t - CUTS.ride) / (CUTS.loom - CUTS.ride);
      tilt.applyAxisAngle(this.path, 0.4 - 0.55 * k);
      from.copy(this.rock.position).addScaledVector(this.path, 0.6).addScaledVector(u, 0.68);
      look.copy(this.centre);
      cam.fov = 60;
      this.fill = 1.5;
    } else if (t < CUTS.close) {
      // from behind the module it is going to hit, through a long lens: it only gets bigger
      const k = (t - CUTS.loom) / (CUTS.close - CUTS.loom);
      from.copy(this.at).addScaledVector(this.path, -2.2).addScaledVector(u, 0.75);
      look.copy(this.rock.position).addScaledVector(u, -0.1);
      cam.fov = 23 - 6 * k * k;
      this.fill = 2.4;
    } else if (t < CUTS.wide) {
      // at the ring, from the side the wreckage flies to
      const k = (t - CUTS.close) / (CUTS.wide - CUTS.close);
      from.copy(this.at).addScaledVector(r, -2.3 - 0.5 * k).addScaledVector(u, 0.75 + 0.2 * k).addScaledVector(n, 2.2 + 0.3 * k);
      look.copy(this.at).addScaledVector(r, 0.5 - 0.7 * ease(k * 1.4)).addScaledVector(u, -0.12);
      cam.fov = 42;
    } else {
      // the whole station, beginning to turn
      const k = ease((t - CUTS.wide) / (CUTS.home - CUTS.wide));
      from.copy(this.centre).addScaledVector(r, -5.4 + 1.2 * k).addScaledVector(u, 1.9 - 1.3 * k).addScaledVector(n, 7.6 - 0.9 * k);
      look.copy(this.centre).addScaledVector(u, 0.25 - 0.25 * k);
      cam.fov = 46;
    }
    if (t < CUTS.wide && (this.hit || (t >= CUTS.pass && t < CUTS.ride))) for (const o of this.hit ? this.chunks : [this.rock]) this.shake += 0.7 * Math.exp(-o.position.distanceToSquared(from)); // anything that size going by the lens
    cam.up.copy(tilt);
    cam.lookAt(look);
    cam.up.set(0, 1, 0);
    cam.updateProjectionMatrix();
    if (!this.hit) this.hear(cam);
  }
}
