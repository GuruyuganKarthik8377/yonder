// A star's beacon. While Stellar works on a claim, light spirals into the star;
// once the claim is in a ledger, the beacon fires. The shaders do all the moving,
// so it costs four draw calls however much is flying about.
import * as THREE from "three";
import { reducedMotion } from "./show.ts";

const MOTES = 900, FEW = 220; // on a phone that struggles, the few
const GOLD = new THREE.Color("#ffc46b"), WHITE = new THREE.Color("#fff");
const { damp } = THREE.MathUtils;

const flat = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Two beams, up and down from the star, on a sheet that turns to face the camera. */
const beamFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uLevel, uReach, uTime; varying vec2 vUv;
  void main(){
    float across = abs(vUv.x - 0.5) * 2.0, along = abs(vUv.y - 0.5) * 2.0;
    float w = 0.10 + 0.30 * along;
    float core = exp(-pow(across / (w * 0.3), 2.0)), halo = exp(-pow(across / w, 2.0)) * 0.3;
    float pulse = 0.86 + 0.14 * sin(along * 26.0 - uTime * 7.0);
    float a = (core + halo) * pulse * pow(1.0 - along, 1.5) * (1.0 - smoothstep(uReach * 0.8, uReach, along)) * (1.0 - smoothstep(0.7, 1.0, across));
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.55), a * uLevel);
  }`;

/** The plane of the planets: ripples drawn in while it charges, a wave thrown out when it fires. */
const waveFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uCharge, uAge, uGrand, uTime; varying vec2 vUv;
  float ring(float d, float age){
    if (age < 0.0) return 0.0;
    float r = 1.0 - exp(-age * 1.15), k = (d - r) / (0.010 + 0.035 * r);
    float trail = d < r ? pow(d / max(r, 0.01), 5.0) * 0.16 : 0.0;
    return (exp(-k * k) + trail) * exp(-age * 1.05) * 1.5;
  }
  void main(){
    float d = length(vUv - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = pow(0.5 + 0.5 * sin(d * 24.0 + uTime * 3.4), 7.0) * uCharge * 0.2 * smoothstep(0.03, 0.12, d);
    if (uAge >= 0.0) a += ring(d, uAge) + uGrand * (ring(d, uAge - 0.55) + ring(d, uAge - 1.1)) * 0.7;
    gl_FragColor = vec4(uColor, a * (1.0 - smoothstep(0.75, 1.0, d)));
  }`;

const motesVert = /* glsl */ `
  attribute vec4 seed; uniform float uCharge, uAge, uGrand, uTime, uR, uPix; varying float vA;
  void main(){
    vec3 p;
    if (uAge < 0.0) { // spiralling in
      float life = fract(seed.w + uTime * (0.10 + 0.12 * seed.y)), r = uR * (0.3 + 0.6 * seed.y) * pow(1.0 - life, 1.5), a = seed.x + life * 5.0;
      p = vec3(cos(a) * r, (seed.z - 0.5) * uR * 0.3 * (1.0 - life), -sin(a) * r);
      vA = uCharge * smoothstep(0.0, 0.2, life) * (1.0 - smoothstep(0.9, 1.0, life));
    } else { // thrown out, slowing as they go
      float c = seed.z * 2.0 - 1.0, s = sqrt(1.0 - c * c), far = 1.0 - exp(-uAge * (0.7 + 0.9 * seed.w));
      p = vec3(cos(seed.x) * s, c, sin(seed.x) * s) * uR * (0.15 + (0.45 + 0.5 * uGrand) * seed.y) * far;
      vA = exp(-uAge * (0.85 - 0.4 * uGrand)) * (0.6 + 0.4 * sin(uTime * 9.0 + seed.w * 60.0));
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uPix * clamp(uR * 13.0 / -mv.z, 2.0, 12.0) * (0.45 + 0.9 * seed.y * seed.y);
    gl_Position = projectionMatrix * mv;
  }`;
const motesFrag = /* glsl */ `
  uniform vec3 uColor; varying float vA;
  void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.4), min(1.0, vA * 1.5) * pow(max(1.0 - d, 0.0), 1.8)); }`;

export class Beacon {
  readonly group = new THREE.Group();
  /** Extra glow for the whole picture. */
  glow = 0;
  #u = {
    uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uLevel: { value: 0 }, uReach: { value: 1 },
    uCharge: { value: 0 }, uAge: { value: -1 }, uGrand: { value: 0 }, uR: { value: 1 }, uPix: { value: 1 },
  };
  #star = new THREE.Color();
  #beam: THREE.Mesh;
  #wave: THREE.Mesh;
  #motes: THREE.Points;
  #prize: THREE.Sprite;
  #charging = false;
  #steady = 0;

  constructor() {
    const look = { uniforms: this.#u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending };
    this.#beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ ...look, vertexShader: flat, fragmentShader: beamFrag }));
    this.#wave = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...look, vertexShader: flat, fragmentShader: waveFrag }));
    this.#wave.rotation.x = -Math.PI / 2;
    const seed = Float32Array.from({ length: MOTES * 4 }, (_, i) => Math.random() * (i % 4 ? 1 : Math.PI * 2)), geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
    geo.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
    this.#motes = new THREE.Points(geo, new THREE.ShaderMaterial({ ...look, vertexShader: motesVert, fragmentShader: motesFrag }));
    this.#prize = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(document.createElement("canvas")), transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
    this.#prize.renderOrder = 5;
    for (const o of [this.#wave, this.#beam, this.#motes, this.#prize]) (o.frustumCulled = false), this.group.add(o);
  }

  /** Moves to another star, dark. `reach`: how far out its last planet is. */
  place(color: THREE.Color, radius: number, reach: number) {
    this.#star.copy(color).lerp(WHITE, 0.25);
    this.#u.uColor.value.copy(this.#star);
    this.#u.uR.value = reach;
    this.#beam.scale.set(radius * 13, reach * 3.2, 1);
    this.#wave.scale.setScalar(reach * 1.5);
    this.group.visible = true;
    this.#charging = false;
    this.#steady = this.glow = this.#u.uLevel.value = this.#u.uCharge.value = 0;
    this.#u.uAge.value = -1;
    for (const o of this.group.children) o.visible = true; // drawn once unseen, so nothing stutters when it is needed
    this.#prize.material.opacity = 0;
  }

  /** The light of a star that is already claimed: 1 fresh, 0 out. */
  shine(brightness: number) {
    this.#steady = brightness;
  }

  /** Its words are up: nothing else should talk over them. */
  get speaking() {
    return this.#prize.visible;
  }

  charge() {
    this.#charging = true;
    this.#u.uAge.value = -1;
  }

  /** Stellar said no: the light goes out. */
  quench() {
    this.#charging = false;
  }

  /** It is on Stellar. With words, it is a win: gold, and the words hang over the star. */
  fire(words?: { big: string; small: string }) {
    this.#charging = false;
    this.#steady = 1;
    this.#u.uAge.value = 0;
    this.#u.uGrand.value = words ? 1 : 0;
    this.#u.uLevel.value = reducedMotion ? 0.5 : words ? 2.2 : 1.8;
    this.glow = reducedMotion ? 0 : words ? 1.5 : 1.2;
    if (!words) return;
    this.#u.uColor.value.copy(GOLD);
    this.#prize.material.map?.dispose();
    this.#prize.material.map = lettering(words.big, words.small);
  }

  update(t: number, since: number, camera: THREE.PerspectiveCamera, pix: number, lite: boolean) {
    const u = this.#u, dt = Math.min(0.1, since), age = u.uAge.value;
    u.uTime.value = t;
    u.uPix.value = pix;
    u.uCharge.value = damp(u.uCharge.value, this.#charging ? 1 : 0, this.#charging ? 0.5 : 4, dt); // never quite there: only Stellar finishes it
    if (age >= 0) u.uAge.value += dt;
    const fired = age >= 0, waiting = u.uCharge.value * (0.5 + 0.1 * Math.sin(t * 17));
    u.uReach.value = fired ? 1 - Math.exp(-age * 7) : Math.max(this.#steady, 0.12 + 0.3 * u.uCharge.value);
    u.uLevel.value = damp(u.uLevel.value, Math.max(this.#steady * 0.34, waiting), 1.1, dt);
    this.glow = damp(this.glow, this.#charging ? 0.25 : 0, 1.4, dt);

    const p = camera.position, show = this.#prize.material, big = u.uR.value * (camera.aspect < 1 ? 1.6 : 1.25);
    this.#beam.rotation.y = Math.atan2(p.x, p.z);
    this.#beam.visible = u.uLevel.value > 0.004;
    this.#wave.visible = !reducedMotion && (u.uCharge.value > 0.01 || (fired && age < 7));
    this.#motes.visible = this.#wave.visible;
    this.#motes.geometry.setDrawRange(0, lite ? FEW : MOTES);
    const hold = fired && u.uGrand.value ? THREE.MathUtils.smoothstep(age, 0.5, 1.4) * (1 - THREE.MathUtils.smoothstep(age, 7.2, 8.2)) : 0;
    show.opacity = hold;
    this.#prize.visible = hold > 0;
    this.#prize.position.y = u.uR.value * (0.2 + 0.16 * (1 - Math.exp(-Math.max(0, age - 0.5) * 1.6)));
    this.#prize.scale.set(big, big / 3, 1);
  }
}

/** Words in the title's lettering, as a picture to hang in space. */
function lettering(big: string, small: string) {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = 1200;
  c.height = 400;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const line = (text: string, y: number, size: number, weight: number, gap: number, color: string | CanvasGradient) => {
    g.letterSpacing = `${gap}px`;
    g.font = `${weight} ${size}px Jost, "Century Gothic", sans-serif`;
    const wide = g.measureText(text).width;
    if (wide > 1120) g.font = `${weight} ${(size * 1120) / wide}px Jost, "Century Gothic", sans-serif`;
    g.fillStyle = color;
    for (const [blur, dark] of [[60, "rgba(8,4,0,0.9)"], [18, "rgba(8,4,0,0.8)"]] as const) (g.shadowBlur = blur), (g.shadowColor = dark), g.fillText(text, 600 + gap / 2, y);
    g.shadowBlur = 0;
    g.fillText(text, 600 + gap / 2, y);
  };
  const metal = g.createLinearGradient(0, 60, 0, 250);
  metal.addColorStop(0, "#fff6e0");
  metal.addColorStop(1, "#ffb95e");
  line(big, 235, 210, 300, 14, metal);
  line(small.toUpperCase(), 325, 44, 400, 16, "#ffe9c8");
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
