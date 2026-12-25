// Three.js stage: galaxy of real stars, warp, and the star system with chain-accurate orbits.
import * as THREE from "three";
import { Beacon } from "./beacon.ts";
import { Meteors } from "./meteors.ts";
import { lens, M, Pilot, type Rock, showStation, WORLD } from "./ship.ts";
import { rockGeo, rockMat } from "./strike.ts";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FXAAPass } from "three/examples/jsm/postprocessing/FXAAPass.js";
import { angleAt, type Cosmos, type StarPoint, type System } from "./cosmos.ts";
import { COORD_MAX } from "./config.ts";
import { CORE, farGalaxy } from "./galaxy.ts";
import { glareFrag, homePlanet } from "./home.ts";
import { pacer } from "./pace.ts";
import { paint, planetMaterial } from "./planets.ts";
import { Sea } from "./sea.ts";
import { ALIGNED_FOR } from "yonder-kit/galaxy";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { Patch } from "./live.ts";

const CLASS_COLOR = ["#9bb0ff", "#aabfff", "#cad7ff", "#f8f7ff", "#fff4ea", "#ffd2a1", "#ffb56c"];
export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const SMOOTHED = 3_000_000; // the most pixels whose edges are smoothed
const LOW_MEMORY = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4; // gigabytes; only some browsers say
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const seeded = (a: number, b: number, c = 0) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0xc2b2ae35, 0x27d4eb2f) ^ c;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

// ---------- shaders ----------

const pointVert = /* glsl */ `
  attribute float size; attribute vec3 color;
  uniform float uPix; uniform float uWarp; uniform float uNear;
  varying vec3 vColor; varying float vAlpha;
  void main(){
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position,1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = max(1.2, size * uPix * (70.0 / -mv.z));
    vAlpha = clamp(1.0 - uWarp*1.2, 0.0, 1.0) * pow(clamp(-mv.z/max(uNear,1e-3), 0.0, 1.0), 2.0); // closer than uNear a point melts away instead of swelling into a blob
  }`;
const pointFrag = /* glsl */ `
  varying vec3 vColor; varying float vAlpha;
  void main(){
    float d = length(gl_PointCoord-0.5);
    float core = smoothstep(0.5,0.0,d);
    float a = pow(core, 2.2) + 0.25*pow(core,8.0);
    gl_FragColor = vec4(vColor*a, a*vAlpha);
  }`;

// warp: each galaxy star is a segment whose tail sits where the star was a moment ago (further down the view axis),
// so as the camera speeds toward the target the real stars stretch into radial streaks
const streakVert = /* glsl */ `
  attribute float tip; attribute vec3 color; uniform float uWarp;
  varying float vTip; varying vec3 vColor;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position,1.0);
    mv.z -= tip * 45.0 * pow(uWarp, 0.55); // camera speed ~ d(k^2.2)/dk, so length grows with uWarp^0.55
    vTip = tip; vColor = color;
    gl_Position = projectionMatrix * mv;
  }`;
const streakFrag = /* glsl */ `
  uniform float uWarp; varying float vTip; varying vec3 vColor;
  void main(){ float a = (1.0-vTip) * clamp(uWarp*4.0, 0.0, 1.0); gl_FragColor = vec4(vColor*1.6*a, a); }`;

const noise = /* glsl */ `
  vec3 hash3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return -1.0+2.0*fract(sin(p)*43758.5453123); }
  float n3(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); vec3 u=f*f*(3.0-2.0*f);
    return mix(mix(mix(dot(hash3(i),f),dot(hash3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),
                   mix(dot(hash3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(hash3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
               mix(mix(dot(hash3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(hash3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),
                   mix(dot(hash3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(hash3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z); }
  float fbm(vec3 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*n3(p); p*=2.03; a*=0.5; } return s; }`;

const planetVert = /* glsl */ `
  varying vec3 vN; varying vec3 vObjN; varying vec3 vWorld; varying vec3 vCenter;
  void main(){ vObjN = normal; vCenter = modelMatrix[3].xyz; vN = normalize(mat3(modelMatrix)*normal);
    vec4 w = modelMatrix*vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;

const starFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uTime; varying vec3 vObjN; varying vec3 vN; varying vec3 vWorld;
  ${noise}
  void main(){
    float g = fbm(vObjN*4.0 + uTime*0.05);
    vec3 V = normalize(cameraPosition - vWorld);
    float limb = pow(max(dot(normalize(vN),V),0.0),0.5);
    gl_FragColor = vec4(uColor*(1.4+g*0.8)*(0.55+0.6*limb), 1.0);
  }`;

const glowFrag = /* glsl */ `
  uniform vec3 uColor; varying vec2 vUv;
  void main(){ float d = length(vUv-0.5)*2.0; float a = pow(max(1.0-d,0.0),2.6);
    gl_FragColor = vec4(uColor*a, a); }`;
// air seen past the edge of a planet, and as a pale sky once you are down in it
const airFrag = /* glsl */ `
  uniform vec3 uColor; uniform vec3 uStarColor; varying vec3 vN; varying vec3 vWorld; varying vec3 vCenter;
  void main(){
    vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
    float d = -dot(N, V), day = smoothstep(-0.25, 0.5, dot(N, normalize(-vCenter)));
    vec3 cam = cameraPosition - vCenter; // a ray going up from inside the air is lowest at the eye itself
    float low = dot(V, cam) < 0.0 ? length(cam)/distance(vWorld, vCenter) : sqrt(max(1.0-d*d, 0.0));
    float up = clamp((1.025*low - 1.0)/0.025, 0.0, 1.0); // height in the air where this ray passes lowest: 0 ground, 1 top
    float a = exp(-3.5*up) * (1.0-up) * mix(1.0, 0.3, smoothstep(0.22, 0.9, d)) * day * 0.5; // air thins with height, so it has no outer edge
    gl_FragColor = vec4(uColor*mix(vec3(1.0), uStarColor, 0.5)*a, a); }`;
// planet rings: many fine bands with gaps, in the planet's shadow where it falls on them
const ringVert = /* glsl */ `
  varying float vR; varying vec3 vWorld; varying vec3 vCenter;
  void main(){ vR = length(position.xy); vCenter = modelMatrix[3].xyz; vec4 w = modelMatrix*vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;
const ringFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uR; uniform float uSeed; varying float vR; varying vec3 vWorld; varying vec3 vCenter;
  ${noise}
  void main(){
    float x = (vR/uR - 1.4)/0.9;
    float band = 0.62 + 0.8*n3(vec3(x*9.0, uSeed*31.0, 0.5)) + 0.6*n3(vec3(x*41.0, uSeed*17.0, 2.5));
    float lo = 0.35*fract(uSeed*7.0), hi = 1.0 - 0.35*fract(uSeed*13.0);
    float gap = smoothstep(0.0, 0.02, abs(x - mix(0.4,0.75,fract(uSeed*29.0))) - 0.04*fract(uSeed*53.0)); // one clean division
    float a = clamp(band,0.0,1.0)*gap*smoothstep(lo,lo+0.06,x)*smoothstep(hi,hi-0.1,x)*mix(0.35,0.95,fract(uSeed*41.0));
    vec3 L = normalize(-vWorld), c = vCenter - vWorld; float t = dot(c, L);
    float off = length(c - L*t), shade = t > 0.0 ? smoothstep(uR*0.97, uR*1.03, off) : 1.0;
    gl_FragColor = vec4(uColor*(0.06 + 0.6*shade)*(0.8 + 0.4*band), a); }`;
// the habitable zone: an overlay, so it fades at both edges instead of looking like a solid road
const zoneFrag = /* glsl */ `
  uniform float uIn; uniform float uOut; varying float vR;
  void main(){ float x = (vR-uIn)/(uOut-uIn); gl_FragColor = vec4(vec3(0.55,0.99,0.82)*0.04*smoothstep(0.0,0.35,x)*smoothstep(1.0,0.65,x), 1.0); }`;
// the far sky: our galaxy seen from inside, a band of unresolved light with a warm core and dark dust lanes.
// A backdrop only: none of it is a star you can visit or data from the chain.
const BAND = new THREE.Vector3(0.36, 0.82, 0.44).normalize(); // the pole of the band
const skyFrag = /* glsl */ `
  uniform vec3 uPole; varying vec3 vObjN;
  ${noise}
  void main(){
    vec3 D = normalize(vObjN); float lat = dot(D,uPole), core = 0.5 + 0.5*dot(D, normalize(cross(uPole, vec3(0.2,0.1,1.0))));
    float warp = fbm(D*2.7 + 5.0); lat += warp*0.08;
    float band = exp(-lat*lat*26.0), haze = exp(-lat*lat*4.5);
    float cloud = clamp(0.6 + 1.3*fbm(D*6.0 + warp), 0.0, 1.6);
    float dust = smoothstep(-0.05, 0.3, fbm(D*8.5 + 11.0) + 0.5*fbm(D*21.0) + 0.16 - abs(lat)*2.2);
    vec3 tint = mix(vec3(0.50,0.60,0.88), vec3(1.0,0.80,0.58), core*core*band);
    vec3 col = tint*band*cloud*(0.25 + 0.75*core*core)*(1.0 - 0.82*dust)*0.13 + vec3(0.35,0.42,0.7)*haze*0.006;
    col += vec3(0.9,0.28,0.36)*band*smoothstep(0.22,0.5,fbm(D*5.0 + 23.0))*0.03; // hydrogen clouds
    gl_FragColor = vec4(col, 1.0); }`;
// far stars keep their direction whatever the camera does: they are too far to show any parallax
const farVert = /* glsl */ `
  attribute vec3 color; attribute float size; uniform float uPix; varying vec3 vC;
  void main(){ vC = color; gl_PointSize = size*uPix; gl_Position = projectionMatrix*vec4(mat3(viewMatrix)*position, 1.0); }`;
const farFrag = /* glsl */ `varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); gl_FragColor = vec4(vC*smoothstep(0.5,0.05,d), 1.0); }`;
const uvVert = /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

const bodyFrag = /* glsl */ `
  uniform vec3 uLight; uniform vec3 uBase; uniform vec3 uRim; uniform float uTime; uniform float uCrescent;
  varying vec3 vN; varying vec3 vObjN; varying vec3 vWorld; varying vec3 vCenter;
  ${noise}
  // A body lit from behind: a near-black face and a thin silver crescent only on the
  // edge that faces the star (measured across the screen, so it holds as the camera moves).
  void main(){
    vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld), L = normalize(uLight - vCenter); // one direction for the whole body: the star is too close for per-pixel
    float edge = 1.0 - clamp(dot(N, V), 0.0, 1.0);
    vec3 Lp = L - V * dot(L, V);
    float side = smoothstep(-0.25, 0.7, dot(N, normalize(Lp + vec3(1e-5)))); // upper ~60% of the outline, fading down the sides
    float tex = 0.75 + 0.5 * fbm(vObjN * 6.0);
    vec3 Lf = normalize(normalize(Lp + vec3(1e-5)) * 0.47 - V * 0.88); // light ~62° behind the limb, toward the star on screen
    vec3 col = uBase * tex * 0.04 + uRim * tex * smoothstep(0.0, 0.12, dot(N, Lf)) * 0.75 * uCrescent; // the sunlit sliver is the crescent
    col += uRim * side * side * pow(edge, 6.0) * 0.8 * uCrescent;
    col += uRim * pow(edge, 5.0) * (1.0 - uCrescent); // the planet: a soft limb all round, no crescent
    gl_FragColor = vec4(col, 1.0);
  }`;

// title sky: each star breathes at its own pace
const twinkleVert = /* glsl */ `
  uniform float uTime; uniform float uPix; attribute vec3 color; varying vec3 vC;
  void main(){ float ph = fract(sin(dot(position, vec3(12.99, 78.23, 37.72))) * 4375.85) * 6.283;
    vC = color * (0.7 + 0.3 * sin(uTime * (0.6 + fract(ph) * 1.8) + ph));
    gl_PointSize = 2.0 * uPix; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const twinkleFrag = /* glsl */ `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }`;
const MOON_R = 520;
const LIMB = { far: 900, down: 39, top: 9 }; // the title's planet: how far, how many degrees down its centre is, and where that puts its edge
const ORIGIN = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const DISC = 1050; // how far a million cells reaches over the painted disc
const OVERLOOK = new THREE.Vector3(0, -95, 34); // where the camera rests over the stars around the target, looking along the disc to the core
const FLY_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"]);

// ---------- stage ----------

export type Mode = "horizon" | "galaxy" | "warp" | "system" | "sea";

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, 1, 0.01, 6000);
  controls: OrbitControls;
  composer: EffectComposer;
  bloom: UnrealBloomPass;

  private dust!: THREE.Points;
  private sky!: THREE.Points;
  private skyGlow!: THREE.CubeTexture;
  private galaxy = new THREE.Group();
  private spiral: THREE.Group | null = null; // painted the first time the galaxy is shown
  private goal!: THREE.Mesh; // the light of the star the course is set for
  private horizon = new THREE.Group();
  private hz!: { planet: THREE.Mesh; moon: THREE.Mesh; star: THREE.Group; light: { value: THREE.Vector3 }; glow: { value: THREE.Color }; sun: { value: THREE.Vector3 };
    glare: THREE.ShaderMaterial; port: THREE.Group; key: THREE.DirectionalLight; st: ReturnType<typeof showStation> };
  private system = new THREE.Group();
  private turnedAt = 0; // the time up to which the planets have been turned
  private planets: { mesh: THREE.Mesh; i: number; r: number; label: string; color: string }[] = [];
  private uniformsT: { value: number }[] = [];
  private flight: ((t: number) => boolean) | null = null;
  private follow: THREE.Object3D | null = null;
  private swinging = false; // the slow turn round a planet after a flight to it
  private glare!: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; // the system's star, as a lens sees it
  private starR = 1;
  private clockStart = performance.now();

  mode: Mode = "horizon";
  warp = { value: 0 };
  sys: System | null = null;
  flash = 0; // extra glow for a moment: a winner on the big screen
  readonly beacon = new Beacon();
  /** Stellar's transactions, as shooting stars: over the title, the galaxy and the sea of stars. */
  readonly meteors = new Meteors();
  height = () => 0; // supplies the ledger, with a fraction
  onPick: (i: number) => void = () => {};
  onShot: (i: number, n: number) => void = () => {}; // the film of planet i, after a touchdown, is on its shot n (1 to 3)
  onLand: (i: number, fresh?: boolean) => void = () => {}; // the lander touched down on planet i (-1: lifted off)
  onDock: () => void = () => {};
  onLeave: (title: string, sub: string) => void = () => {}; // a lift-off or undocking is on its last shot; empty when it is over
  labelsEl: HTMLElement;

  constructor(canvas: HTMLCanvasElement, private cosmos: Cosmos, labels: HTMLElement, private pilotsEl: HTMLElement) {
    this.labelsEl = labels;
    addEventListener("pointermove", (e) => this.ptr.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1), { passive: true });
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.pix.value);
    this.renderer.setClearColor(0x000000);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.5, 0.55);
    // one pixel that is not a number would spread through the glow and black out the screen: such a pixel never gets in
    const high = this.bloom.materialHighPassFilter, read = "vec4 texel = texture2D( tDiffuse, vUv );";
    high.fragmentShader = high.fragmentShader.replace(read, `${read}\n texel = any(isnan(texel)) || any(isinf(texel)) ? vec4(0.0) : texel; // safety net`);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.smooth);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.enabled = false;
    this.controls.minDistance = 0.3;
    this.controls.maxDistance = 1000;
    this.controls.addEventListener("start", () => this.stopSwing());

    this.buildDust();
    this.buildSky();
    this.buildHorizon();
    this.scene.add(this.horizon, this.galaxy, this.marks, this.system, this.beacon.group, this.meteors.mesh);
    this.camera.position.set(0, 0, 60);

    this.resize();
    addEventListener("resize", () => this.resize());
    this.bindPick(canvas);
    const fly = (e: KeyboardEvent, on: boolean) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return this.keys.clear(); // the browser's shortcut, as in the lander
      if (!this.exploring || !FLY_KEYS.has(e.code) || (e.target as HTMLElement).matches?.("input, textarea")) return;
      e.preventDefault();
      on ? this.keys.add(e.code) : this.keys.delete(e.code);
    };
    addEventListener("keydown", (e) => fly(e, true));
    addEventListener("keyup", (e) => fly(e, false));
    addEventListener("blur", () => this.keys.clear());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** The stars of a hunt, to search and to tap (sea.ts). It borrows this stage's camera, glow and painted galaxy. */
  sea: Sea | null = null;
  showSea() {
    if (!this.sea) return;
    if (!this.spiral) this.scene.add((this.spiral = farGalaxy(this.renderer, this.warp, this.pointsMaterial(420))));
    this.horizon.visible = this.galaxy.visible = this.system.visible = false;
    this.labelsEl.innerHTML = "";
    this.mode = "sea";
    this.flight = this.follow = null;
    this.controls.enabled = false;
  }
  openSea(labels: HTMLElement, patch: Patch): Sea {
    this.sea = new Sea(this.camera, this.renderer.domElement, this.pix, labels, patch);
    this.scene.add(this.sea.group);
    return this.sea;
  }

  /** Room for a sheet along the bottom of a phone, in pixels. */
  private floorTo = 0;
  private floorPx = 0;
  setFloor(px: number) {
    this.floorTo = px;
  }

  // Scroll drift: each wheel or swipe nudges a spring that pushes the camera along its view and tips it,
  // so near things slide past far ones. It is undone at the start of the next frame, so flights
  // and orbit controls never see it.
  private drift = 0;
  private driftV = 0;
  private driftZ = 0;
  private driftR = 0;
  nudge(dy: number) {
    if (reducedMotion || this.exploring || this.mode === "sea") return;
    this.driftV += Math.max(-120, Math.min(120, dy)) * 0.0002;
  }
  private applyDrift() {
    this.driftV = (this.driftV - this.drift * 0.06) * 0.86;
    this.drift = Math.max(-0.12, Math.min(0.12, this.drift + this.driftV));
    if (Math.abs(this.drift) < 1e-4 && Math.abs(this.driftV) < 1e-5) this.drift = this.driftV = 0;
    const ref = this.mode === "horizon" ? 420 : this.mode === "warp" ? 0
      : this.camera.position.distanceTo(this.mode === "system" ? this.controls.target : ORIGIN);
    this.driftZ = this.drift * ref;
    this.driftR = this.drift * 0.12;
    this.camera.translateZ(-this.driftZ);
    this.camera.rotateX(this.driftR);
    document.documentElement.style.setProperty("--drift", this.drift.toFixed(4));
  }

  /** The ring station and its lander, parked in every system; Pilot mode hands the player the lander (ship.ts). */
  ships: Pilot | null = null;
  piloting = false;
  startPilot(hud: HTMLElement) {
    if (!this.ships || this.piloting) return;
    this.flight = null;
    this.follow = null;
    this.controls.enabled = false;
    this.setPanel(0, true);
    this.piloting = true;
    this.ships.activate(hud);
  }
  /** On Arrival the lander waits bottom centre, ready to fly. */
  shipFront = false;
  setShipFront(on: boolean) {
    this.shipFront = on;
    this.ships?.setReady(on);
  }
  stopPilot() {
    if (!this.piloting) return;
    this.ships?.deactivate();
    this.piloting = false;
    this.controls.target.set(0, 0, 0);
    this.controls.enabled = true;
  }

  /** Planet tags in screen space. While flying, a planet off-screen or behind you keeps its tag,
   *  pinned to the edge with an arrow toward it, so none is ever lost. */
  private placeLabels() {
    const w = innerWidth, hh = innerHeight, pad = 34, padY = 96; // clear of the header and the Time row
    const low = this.ships?.seated ? 0.22 : 1; // in the cockpit the view ends at the dashboard, this far below the middle
    this.camera.updateMatrixWorld();
    const tags: { el: HTMLElement; x: number; y: number; d: number }[] = [];
    for (const p of this.planets) {
      const el = this.labelsEl.children[p.i] as HTMLElement;
      const ndc = this.tmp.copy(p.mesh.position).project(this.camera);
      const on = ndc.z < 1 && Math.abs(ndc.x) < 1 && ndc.y < 1 && ndc.y > -low;
      el.classList.toggle("plabel--edge", !on);
      el.classList.toggle("plabel--here", p.i === this.ships?.on);
      if (this.piloting) {
        el.dataset.dist = `${((p.mesh.position.distanceTo(this.camera.position) * M) / 1000).toFixed(1)} km`;
      } else delete el.dataset.dist;
      if (on) {
        el.style.display = "";
        const x = ((ndc.x + 1) / 2) * w, y = ((1 - ndc.y) / 2) * hh;
        el.style.transform = `translate(${x}px, ${y}px)`;
        tags.push({ el, x, y, d: p.mesh.position.distanceToSquared(this.camera.position) });
        continue;
      }
      if (low < 1) {
        el.style.display = "none"; // in the cockpit the navigation screen lists the planets out of view
        continue;
      }
      // direction to the planet in the camera's frame (x right, y up): valid behind you too
      const c = this.tmp.copy(p.mesh.position).applyMatrix4(this.camera.matrixWorldInverse);
      let dx = c.x, dy = c.y;
      if (Math.hypot(dx, dy) < 1e-6) (dx = 0), (dy = -1);
      const k = Math.min((w / 2 - pad) / Math.abs(dx || 1e-9), (hh / 2 - padY) / Math.abs(dy || 1e-9));
      const x = w / 2 + dx * k, y = hh / 2 - dy * k;
      el.style.display = "";
      el.style.setProperty("--a", `${Math.atan2(-dy, dx)}rad`);
      el.style.transform = `translate(${x}px, ${y}px)${x > w / 2 ? " translateX(-100%)" : ""}`;
      tags.push({ el, x: x > w / 2 ? x - 110 : x, y, d: p.mesh.position.distanceToSquared(this.camera.position) });
    }
    // tags that would print over each other while flying: the nearest planet keeps its distance reading, the rest shorten (CSS)
    tags.sort((a, b) => a.d - b.d).forEach((t, i) => t.el.classList.toggle("plabel--bare",
      this.piloting && tags.slice(0, i).some((o) => Math.abs(o.x - t.x) < 115 && Math.abs(o.y - t.y) < 17 && !o.el.classList.contains("plabel--bare"))));
  }

  private stopSwing() {
    if (this.swinging) this.flight = null;
    this.swinging = false;
  }

  exploring = false;
  private keys = new Set<string>();
  /** Free roam of the system: drag to look round, scroll or pinch to zoom toward the pointer,
   *  right-drag or two fingers to pan, WASD / arrows to fly, Q and E to sink and rise. */
  explore(on: boolean) {
    this.exploring = on;
    this.stopSwing();
    const c = this.controls;
    c.enableZoom = c.enablePan = c.zoomToCursor = on;
    c.screenSpacePanning = true;
    c.maxDistance = on ? (this.planets.at(-1)?.r ?? 20 * WORLD) * 6 : 1000;
    this.keys.clear();
  }

  panelPx = 0;
  private panelTo = 0;
  private panelV = 0; // the view slides on a critically damped spring: starts gently, settles without overshoot
  /** Room for the log beside the scene. The view glides over rather than jumping. */
  setPanel(px: number, instant = false) {
    this.panelTo = px;
    if (instant || reducedMotion) {
      this.panelPx = px;
      this.panelV = 0;
      this.applyOffset();
    }
  }

  /** Smooths the edges of planets and lines on a small or coarse screen, where steps show most.
   *  A large and sharp one has too many pixels to go over again, and fine enough ones not to need it.
   *  It works on the finished picture: smoothing while drawing (MSAA) left black specks round the meteors. */
  private smoothEdges() {
    this.smooth.enabled = innerWidth * innerHeight * Math.min(devicePixelRatio, 2) ** 2 <= SMOOTHED;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.smoothEdges();
    this.camera.aspect = w / h;
    this.camera.fov = lens(w / h);
    this.applyOffset();
    if (this.mode === "system" && !this.follow && !this.flight && !this.piloting && !this.exploring) this.camera.position.copy(this.overviewAt(this.planets.at(-1)?.r ?? 20 * WORLD));
  }

  private applyOffset() {
    const w = innerWidth, h = innerHeight;
    // the log box sits on the left on wide screens: shift the system right; on phones, up
    const k = this.panelPx;
    const offX = w > 760 ? -k / 2 : 0;
    const offY = this.floorPx ? this.floorPx / 2 : w <= 760 ? h * 0.16 * Math.min(1, k / 300) : 0;
    if (Math.abs(offX) > 0.1 || offY > 0.1) this.camera.setViewOffset(w, h, offX, offY, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  private pointsMaterial(near = 0) {
    return new THREE.ShaderMaterial({
      vertexShader: pointVert, fragmentShader: pointFrag, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, uniforms: { uPix: this.pix, uWarp: this.warp, uNear: { value: near } },
    });
  }

  // far decorative dust so the sky is never empty (visual only, not stars)
  private buildDust() {
    const n = 4000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = 1500 + Math.random() * 1500, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph)], i * 3);
      const c = new THREE.Color(CLASS_COLOR[Math.floor(Math.random() * 7)]).multiplyScalar(0.5);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 8 + Math.random() * 18;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("size", new THREE.BufferAttribute(size, 1));
    this.dust = new THREE.Points(g, this.pointsMaterial());
    this.scene.add(this.dust);
  }

  /** The sky behind a star system. The band is drawn once into a cube map, so it costs next to nothing per frame. */
  private buildSky() {
    const rt = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ vertexShader: planetVert, fragmentShader: skyFrag, side: THREE.BackSide, uniforms: { uPole: { value: BAND } } }));
    const s = new THREE.Scene();
    s.add(dome);
    new THREE.CubeCamera(0.1, 100, rt).update(this.renderer, s);
    dome.geometry.dispose();
    dome.material.dispose();
    this.skyGlow = rt.texture as THREE.CubeTexture;

    const n = 14000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), v = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      do v.randomDirection();
      while (i % 3 && Math.random() > Math.exp(-(v.dot(BAND) ** 2) * 14)); // two in three crowd into the band
      pos.set(v.multiplyScalar(5000).toArray(), i * 3);
      const mag = Math.random() ** 9; // a few bright ones, thousands of faint ones
      c.set(CLASS_COLOR[Math.floor(Math.random() ** 0.8 * 7)]).multiplyScalar(0.1 + 0.25 * Math.random() + mag * 0.9);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 1.3 + mag * 2.2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("size", new THREE.BufferAttribute(size, 1));
    this.sky = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: farVert, fragmentShader: farFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPix: this.pix },
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this.showSky();
  }
  private showSky() {
    const on = this.mode === "system";
    this.sky.visible = on;
    this.scene.background = on ? this.skyGlow : null;
    this.scene.backgroundIntensity = 1.9;
  }

  // ---------- opening: planet horizon, a moon, and the target star rising behind it ----------

  private buildHorizon() {
    const light = { value: new THREE.Vector3(0, 0, -3000) };
    const t = { value: 0 };
    this.uniformsT.push(t);
    const body = (base: string, rim: string, crescent = 1) =>
      new THREE.ShaderMaterial({
        vertexShader: planetVert, fragmentShader: bodyFrag,
        uniforms: { uLight: light, uBase: { value: new THREE.Color(base) }, uRim: { value: new THREE.Color(rim) }, uTime: t, uCrescent: { value: crescent } },
      });
    const sun = { value: new THREE.Vector3(0, 1, 0) };
    const planet = homePlanet(this.renderer, 669, t, sun);
    planet.rotation.set(-0.5, 0, 0.3); // both poles out of sight
    const moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_R, 96, 48), body("#4a4a50", "#f2eee9"));
    const glowColor = { value: new THREE.Color("#ff9a6a") };
    const star = new THREE.Group();
    const flare = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), new THREE.ShaderMaterial({
      vertexShader: uvVert, fragmentShader: glowFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: glowColor },
    }));
    const core = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.MeshBasicMaterial({ color: 0xf4f8ff }));
    star.add(flare, core);
    const glare = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), new THREE.ShaderMaterial({
      vertexShader: uvVert, fragmentShader: glareFrag, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color() }, uA: { value: 0 } },
    }));
    glare.renderOrder = 2;
    star.add(glare);
    // the ring station hangs over the sunrise, lit by it from behind and by the planet from below
    const st = showStation(this.skyGlow), key = new THREE.DirectionalLight(0xffe2c4, 3.2), port = new THREE.Group();
    st.root.scale.setScalar(6.5);
    st.root.rotation.set(0.35, -0.75, 0.2);
    key.position.set(-1, 0.8, -0.25);
    port.add(st.root, key, key.target, new THREE.HemisphereLight(0x3a4a66, 0x4f86c8, 1.6));
    // a dense far field of faint stars, as in the reference; the planet and moon hide what is behind them
    const n = 9000, sky = new Float32Array(n * 3), tint = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(5000);
      sky.set([v.x, v.y, v.z], i * 3);
      c.setHSL(Math.random() < 0.5 ? 0.08 : 0.58, 0.35, 0.18 + Math.random() ** 4 * 0.4); // kept under the bloom threshold: pin-pricks, not blobs
      tint.set([c.r, c.g, c.b], i * 3);
    }
    const field = new THREE.BufferGeometry();
    field.setAttribute("position", new THREE.BufferAttribute(sky, 3));
    field.setAttribute("color", new THREE.BufferAttribute(tint, 3));
    const dust = new THREE.Points(field, new THREE.ShaderMaterial({ vertexShader: twinkleVert, fragmentShader: twinkleFrag, uniforms: { uTime: t, uPix: this.pix } }));
    this.horizon.add(dust, planet, moon, star, port);
    this.hz = { planet, moon, star, light, glow: glowColor, sun, glare: glare.material, port, key, st };
    this.horizonPose(0);
  }

  /** k = 0: title (only the planet's limb); k = 1: the moon has risen and the star crests it. */
  private risen = 0;
  private horizonPose(k: number) {
    this.risen = k;
    const at = (o: THREE.Object3D, elevDeg: number, dist: number) => {
      const e = (elevDeg * Math.PI) / 180;
      o.position.set(0, Math.sin(e) * dist, -Math.cos(e) * dist);
    };
    const lerp = (a: number, b: number) => a + (b - a) * k, h = this.hz;
    at(h.planet, lerp(-LIMB.down, -52), lerp(LIMB.far, 1000));
    at(h.moon, lerp(-34, 0.5), 1700); // behind the planet's limb, scaled up to 17.8° radius
    const up = ease(this.dawn), el = LIMB.top - 5 + up * 6.2; // on the title the sun climbs over the edge of the planet once
    at(h.star, lerp(el, 18.6), 3000);
    h.star.lookAt(0, 0, 0);
    h.star.children[1].scale.setScalar(lerp(0.42, 1));
    h.light.value.copy(h.star.position);
    const seen = THREE.MathUtils.smoothstep(el, LIMB.top - 2.4, LIMB.top + 1) * (1 - k); // how much of it clears the edge
    h.glare.uniforms.uA.value = seen;
    h.glare.uniforms.uColor.value.setRGB(1, 0.62 + 0.3 * seen, 0.34 + 0.5 * seen); // first light is red
    // the light that rakes the planet stays a little over its edge, wherever the sun has climbed to: always dawn, city lights below
    const e = (lerp(el + 3, -3) * Math.PI) / 180;
    h.sun.value.set(0, Math.sin(e), -Math.cos(e));
    h.key.intensity = 0.4 + 3 * up;
    h.port.visible = k < 1;
    at(h.port, 14.5 + 34 * k, 30);
    h.port.position.x = 15.5 + 10 * k;
  }

  /** Title shot. starColor tints the rising star (the real colour of the target). */
  showHorizon(starColor?: string) {
    void starColor;
    this.horizon.visible = true;
    this.galaxy.visible = this.system.visible = false;
    this.mode = "horizon";
    this.controls.enabled = false;
    this.camera.position.set(0, 0, 0);
    this.camera.lookAt(0, 0, -1);
    this.horizonPose(0);
  }

  /** Begin: the moon rises over the horizon and the star crests behind it. */
  sunrise(sec = 2.4): Promise<void> {
    if (reducedMotion) return Promise.resolve(this.horizonPose(1));
    return this.fly(sec, (k) => this.horizonPose(ease(k)));
  }

  /** Dive towards the moon's dark face, the cut into the next scene. */
  dive(sec = 1.4): Promise<void> {
    const d = this.hz.moon.position.length(); // stop just outside the surface: its dark face fills the view
    const to = this.hz.moon.position.clone().multiplyScalar((d - MOON_R * 1.22) / d);
    if (reducedMotion) return Promise.resolve();
    const lookFrom = new THREE.Vector3(0, 0, -1000), look = new THREE.Vector3();
    return this.fly(sec, (k) => {
      // a push that keeps accelerating into the moon; the aim eases over so the first frame doesn't jerk
      this.camera.position.lerpVectors(new THREE.Vector3(), to, k * k * k);
      this.camera.lookAt(look.lerpVectors(lookFrom, this.hz.moon.position, ease(Math.min(1, k * 1.6))));
    });
  }

  /** Real stars from areaStars, laid on the galactic plane around (cx, cy). */
  showGalaxy(stars: StarPoint[], cx: number, cy: number, scale = 1) {
    this.clear(this.galaxy);
    this.clear(this.marks);
    this.pilotsEl.replaceChildren();
    if (!this.spiral) this.scene.add((this.spiral = farGalaxy(this.renderer, this.warp, this.pointsMaterial(420))));
    const n = stars.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    stars.forEach((s, i) => {
      const z = (seeded(s.x, s.y) - 0.5) * 6; // visual depth only, seeded so everyone sees the same sky
      pos.set([(s.x - cx) * scale, (s.y - cy) * scale, z], i * 3);
      const edge = Math.max(0.06, Math.min(1, (96 - Math.hypot(s.x - cx, s.y - cy)) / 45)); // the survey is a square: its rim fades, so no corner shows
      const c = new THREE.Color(CLASS_COLOR[s.cls] ?? "#fff").multiplyScalar(edge);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = [9, 7, 5.5, 4.5, 4, 3.4, 2.8][s.cls] ?? 3;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("size", new THREE.BufferAttribute(size, 1));
    this.galaxy.add(new THREE.Points(g, this.pointsMaterial()));
    // the same stars as warp streaks (zero length until a jump): two vertices each, head and tail
    const lp = new Float32Array(n * 6), lc = new Float32Array(n * 6), tip = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      lp.set(pos.subarray(i * 3, i * 3 + 3), i * 6); lp.set(pos.subarray(i * 3, i * 3 + 3), i * 6 + 3);
      lc.set(col.subarray(i * 3, i * 3 + 3), i * 6); lc.set(col.subarray(i * 3, i * 3 + 3), i * 6 + 3);
      tip[i * 2 + 1] = 1;
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(lp, 3));
    lg.setAttribute("color", new THREE.BufferAttribute(lc, 3));
    lg.setAttribute("tip", new THREE.BufferAttribute(tip, 1));
    const lines = new THREE.LineSegments(lg, new THREE.ShaderMaterial({
      vertexShader: streakVert, fragmentShader: streakFrag, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, uniforms: { uWarp: this.warp },
    }));
    lines.frustumCulled = false;
    const goal = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      vertexShader: uvVert, fragmentShader: glowFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(CLASS_COLOR[stars.find((s) => s.x === cx && s.y === cy)?.cls ?? 4]).multiplyScalar(1.6) } },
    }));
    goal.position.z = (seeded(cx, cy) - 0.5) * 6;
    goal.onBeforeRender = (_r, _s, cam) => goal.quaternion.copy(cam.quaternion).premultiply(this.tmpQ.copy(this.galaxy.quaternion).invert());
    this.goal = goal;
    this.galaxy.add(lines, goal);
    this.galaxy.rotation.z = this.marks.rotation.z = Math.PI / 2 - Math.atan2(-cy, -cx); // the core lies where the grid's centre really is from here
    this.galaxy.visible = true;
    this.horizon.visible = false;
    this.system.visible = false;
    this.mode = "galaxy";
    this.controls.enabled = false;
  }

  /** The explored galaxy over the painted one, at its own scale: a light for every claimed star, a tag for every ship.
   *  Tags come in order of importance: where two would overlap, the first is shown. */
  private marks = new THREE.Group();
  private pilots: { el: HTMLElement; at: THREE.Vector3 }[] = [];
  showExplored(lights: { x: number; y: number; color: string }[], tags: { x: number; y: number; el: HTMLElement }[]) {
    const spot = (p: { x: number; y: number }) => new THREE.Vector3(p.x, p.y, 0).multiplyScalar(DISC / COORD_MAX).setZ(8);
    const c = new THREE.Color(), g = new THREE.BufferGeometry().setFromPoints(lights.map(spot));
    g.setAttribute("color", new THREE.Float32BufferAttribute(lights.flatMap((l) => c.set(l.color).multiplyScalar(1.6).toArray()), 3));
    g.setAttribute("size", new THREE.Float32BufferAttribute(lights.map(() => 150), 1));
    this.clear(this.marks);
    this.marks.position.copy(CORE);
    this.marks.add(new THREE.Points(g, this.pointsMaterial()));
    this.pilots = tags.map((t) => ({ el: t.el, at: spot(t) }));
    this.pilotsEl.replaceChildren(...tags.map((t) => t.el));
  }
  private placePilots() {
    this.camera.updateMatrixWorld();
    this.marks.updateMatrixWorld();
    const shown: { x: number; y: number }[] = [], boards = [...document.querySelectorAll("#log, .pc-row")].map((e) => e.getBoundingClientRect());
    for (const { el, at } of this.pilots) {
      const p = this.tmp.copy(at).applyMatrix4(this.marks.matrixWorld).project(this.camera);
      const x = ((p.x + 1) / 2) * innerWidth, y = ((1 - p.y) / 2) * innerHeight;
      const on = p.z < 1 && x > 0 && x < innerWidth - 120 && y > 70 && y < innerHeight - 70
        && !shown.some((o) => Math.abs(o.x - x) < 130 && Math.abs(o.y - y) < 40) && !boards.some((b) => x > b.left - 130 && x < b.right && y > b.top - 30 && y < b.bottom + 14);
      el.style.visibility = on ? "" : "hidden";
      if (!on) continue;
      el.style.transform = `translate(${x}px, ${y}px)`;
      shown.push({ x, y });
    }
  }

  private tmpQ = new THREE.Quaternion();
  /** Skim the stars and rise over them, the core ahead; far: keep going until the whole galaxy is in view. */
  galaxyFlight(sec: number, far = false): Promise<void> {
    const from = far ? OVERLOOK : new THREE.Vector3(-26, -44, 4), to = far ? new THREE.Vector3(-420, -560, 980) : OVERLOOK;
    const look = new THREE.Vector3(), aim = far ? CORE.clone().multiplyScalar(0.72) : ORIGIN;
    const step = (k: number) => {
      const e = 1 - Math.pow(1 - k, 2.4); // already moving as the picture comes up, then settling
      this.camera.position.lerpVectors(from, to, far ? e * e : e);
      this.camera.lookAt(look.lerpVectors(ORIGIN, aim, e));
    };
    if (reducedMotion) return Promise.resolve(step(1));
    return this.fly(sec, step);
  }

  /** Hyperspace jump through the galaxy just shown: the camera speeds straight at the target (the origin)
   *  and the real stars around it streak past. Keeps the Galaxy camera when coming from there. Resolves at the flash. */
  private camVel = new THREE.Vector3();
  private camPrev = new THREE.Vector3();
  async warpJump(sec = 3, fromGalaxy = true): Promise<void> {
    this.mode = "warp";
    const v0 = fromGalaxy ? this.camVel.clone() : new THREE.Vector3(); // the Galaxy drift still under way
    if (!fromGalaxy || this.camera.position.length() < 1) this.camera.position.copy(OVERLOOK);
    this.camera.lookAt(0, 0, 0);
    this.galaxy.visible = true;
    this.horizon.visible = false;
    this.system.visible = false;
    this.labelsEl.innerHTML = "";
    const from = this.camera.position.clone(), to = from.clone().multiplyScalar(Math.max(0.04, 6 / Math.max(6, Math.abs(from.z)))); // stop 6+ above the disk (stars sit within z ±3)
    if (reducedMotion) {
      this.warp.value = 0.5;
      await new Promise((r) => setTimeout(r, 600));
    } else {
      // Hermite path: leaves with the Galaxy camera's own velocity (no jolt or reversal), arrives at the
      // speed of the k^2.2 plunge the streaks are drawn for
      const t0 = v0.multiplyScalar(sec), t1 = to.clone().sub(from).multiplyScalar(2.2), cam = this.camera;
      await this.fly(sec, (k) => {
        this.warp.value = Math.pow(k, 2.2);
        const k2 = k * k, k3 = k2 * k;
        cam.position.copy(from).multiplyScalar(2 * k3 - 3 * k2 + 1).addScaledVector(t0, k3 - 2 * k2 + k)
          .addScaledVector(to, -2 * k3 + 3 * k2).addScaledVector(t1, k3 - k2);
        cam.lookAt(0, 0, 0);
        cam.rotateZ(0.5 * k3 * k); // a slow roll, and the lens opens as the speed builds
        cam.fov = lens(cam.aspect) + 34 * k3;
        cam.updateProjectionMatrix();
      });
      cam.fov = lens(cam.aspect);
      cam.updateProjectionMatrix();
    }
    this.galaxy.visible = false;
    this.warp.value = 0;
  }

  // ---------- system ----------

  private maxOrbit = 1000;
  // sqrt scale normalised so the outermost planet sits at r = 20; the panel shows true AU
  // both scaled by WORLD: planets are 6–12x the lander's length at WORLD = 1, 60–120x now
  orbitRadius = (mau: number) => (2.6 + Math.sqrt(mau / this.maxOrbit) * 17.4) * WORLD;
  planetSize = (ce: number) => (0.16 + Math.sqrt(ce / 100) * 0.15) * WORLD;

  /** visit: a quick stop, without the station and the lander, which take longer to build. */
  showSystem(s: System, visit = false) {
    this.sys = s;
    this.maxOrbit = s.planets.at(-1)?.orbitMAU ?? s.frostMAU; // some stars have no planets: frame their zones instead
    this.stopPilot();
    this.ships?.dispose();
    this.ships = null;
    this.clear(this.system);
    this.planets = [];
    this.orbits = [];
    this.labelsEl.innerHTML = "";
    const starColor = new THREE.Color(s.star.color);
    const daylight = starColor.clone().lerp(new THREE.Color("#fff"), 0.7); // as an eye used to it would see: undimmed, a red dwarf's light paints every planet the same orange
    const t = { value: 0 };
    this.uniformsT.push(t);

    // star body + glow sprite
    const sr = (0.45 + (6 - s.star.cls) * 0.09) * WORLD;
    const star = new THREE.Mesh(new THREE.SphereGeometry(sr, 64, 32), new THREE.ShaderMaterial({
      vertexShader: planetVert, fragmentShader: starFrag, uniforms: { uColor: { value: starColor }, uTime: t },
    }));
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(sr * 9, sr * 9), new THREE.ShaderMaterial({
      vertexShader: uvVert, fragmentShader: glowFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: starColor.clone().multiplyScalar(0.9) } },
    }));
    glow.onBeforeRender = (_r, _s, cam) => glow.quaternion.copy(cam.quaternion);
    const glare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      vertexShader: uvVert, fragmentShader: glareFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: starColor.clone().lerp(new THREE.Color("#fff"), 0.3) }, uA: { value: 0 } },
    }));
    glare.frustumCulled = false;
    this.glare = glare;
    this.starR = sr;
    this.system.add(star, glow, glare);

    // habitable zone: faint green band
    const hz = new THREE.Mesh(
      new THREE.RingGeometry(this.orbitRadius(s.hzInnerMAU), this.orbitRadius(s.hzOuterMAU), 128),
      new THREE.ShaderMaterial({ vertexShader: ringVert, fragmentShader: zoneFrag, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uIn: { value: this.orbitRadius(s.hzInnerMAU) }, uOut: { value: this.orbitRadius(s.hzOuterMAU) } } }),
    );
    hz.rotation.x = -Math.PI / 2;
    hz.visible = this.layers.zone;
    this.system.add(hz);
    this.hzRing = hz;

    const solid: Rock[] = []; // handed to the ship, which bounces off them
    // asteroid belt (seeded from coordinates; placement is visual)
    if (s.belt && s.planets.length > 1) {
      const inner = s.planets.findIndex((p) => p.type === "GasGiant" || p.type === "IceGiant");
      const k = inner > 0 ? inner : Math.floor(s.planets.length / 2);
      const r0 = s.beltMAU ? this.orbitRadius(s.beltMAU) : (this.orbitRadius(s.planets[k - 1]?.orbitMAU ?? s.frostMAU) + this.orbitRadius(s.planets[k].orbitMAU)) / 2;
      const n = 1600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const a = seeded(s.x, s.y, i) * Math.PI * 2, rr = r0 + (seeded(s.y, s.x, i) - 0.5) * 0.9 * WORLD;
        pos.set([Math.cos(a) * rr, (seeded(i, s.x, s.y) - 0.5) * 0.12 * WORLD, Math.sin(a) * rr], i * 3);
        const shade = 0.5 + seeded(i, s.y, 3) * 0.6;
        col.set([0.5 * shade, 0.45 * shade, 0.4 * shade], i * 3);
        size[i] = (0.3 + seeded(i, i, s.x) ** 3 * 0.8) * WORLD; // points shrink with distance, and the system is WORLD times wider
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setAttribute("size", new THREE.BufferAttribute(size, 1));
      this.system.add(new THREE.Points(g, this.pointsMaterial(70)));
      // among the dust, real rocks you can fly past (10 to 200 m)
      const m = 1000, rocks = new THREE.InstancedMesh(rockGeo(12, 0.35), rockMat(), m), o = new THREE.Object3D(), tint = new THREE.Color();
      for (let i = 0; i < m; i++) {
        const u = (c: number) => seeded(s.x + i, s.y - i, c);
        const a = u(11) * Math.PI * 2, rr = r0 + (u(12) - 0.5) * 0.9 * WORLD;
        o.position.set(Math.cos(a) * rr, (u(13) - 0.5) * 0.12 * WORLD, Math.sin(a) * rr);
        o.rotation.set(u(14) * 6.3, u(15) * 6.3, u(16) * 6.3);
        o.scale.setScalar(0.02 + u(17) ** 4 * 0.36);
        o.updateMatrix();
        rocks.setMatrixAt(i, o.matrix);
        solid.push({ pos: o.position.clone(), inv: o.quaternion.clone().invert(), size: o.scale.x });
        rocks.setColorAt(i, tint.setHSL(0.07, 0.1 + u(18) * 0.15, 0.6 + u(19) * 0.35));
      }
      this.system.add(rocks);
    }

    // planets + orbits
    s.planets.forEach((p, i) => {
      const r = this.orbitRadius(p.orbitMAU);
      const ring = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(Array.from({ length: 160 }, (_, k) => new THREE.Vector3(Math.cos((k / 160) * Math.PI * 2) * r, 0, Math.sin((k / 160) * Math.PI * 2) * r))),
        new THREE.LineBasicMaterial({ color: p.habitable ? 0x8dfdd2 : 0xaab6c4, transparent: true, opacity: p.habitable ? 0.45 : 0.14 }),
      );
      ring.visible = this.layers.orbits;
      this.orbits.push(ring);
      this.system.add(ring);
      const look = paint(s, i);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(this.planetSize(p.radiusCE), 128, 64) /* smooth when the lander flies close */, planetMaterial(p.type, look, planetVert, t, daylight));
      mesh.rotation.z = (look.t[19] - 0.5) * 1.2;
      mesh.userData.i = i;
      if (p.rings) {
        const rs = this.planetSize(p.radiusCE);
        const rg = new THREE.Mesh(new THREE.RingGeometry(rs * 1.4, rs * 2.3, 160), new THREE.ShaderMaterial({
          vertexShader: ringVert, fragmentShader: ringFrag, transparent: true, side: THREE.DoubleSide, depthWrite: false,
          uniforms: { uColor: { value: look.pal[2].clone() }, uR: { value: rs }, uSeed: { value: look.t[18] } },
        }));
        rg.rotation.x = -Math.PI / 2 + 0.35;
        mesh.add(rg);
      }
      if (look.air.r > 0) {
        mesh.add(new THREE.Mesh(new THREE.SphereGeometry(this.planetSize(p.radiusCE) * 1.025, 128, 64), new THREE.ShaderMaterial({
          vertexShader: planetVert, fragmentShader: airFrag, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
          uniforms: { uColor: { value: look.air }, uStarColor: { value: daylight } },
        })));
      }
      this.system.add(mesh);
      const label = document.createElement("button");
      label.className = "plabel" + (p.habitable ? " hab" : "");
      label.innerHTML = `<span class="plabel__star">${s.name.replace(/[<&]/g, "")} </span>${p.letter}`;
      label.setAttribute("aria-label", `${s.name} ${p.letter}, ${p.typeName}. Fly closer`);
      label.onclick = () => this.onPick(i);
      this.labelsEl.appendChild(label);
      this.planets.push({ mesh, i, r, label: `${s.name} ${p.letter}`, color: look.dot });
    });

    // comet: a bright head and a tail that always points away from the star
    if (s.comet) {
      const outer = this.orbitRadius(s.planets.at(-1)?.orbitMAU ?? s.frostMAU) * 0.8;
      const a = seeded(s.x, s.y, 7) * Math.PI * 2;
      const head = new THREE.Vector3(Math.cos(a) * outer, 0.6 * WORLD, Math.sin(a) * outer);
      const comet = new THREE.Group();
      const n = 300, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
      const away = head.clone().normalize();
      for (let k = 0; k < n; k++) {
        const f = k / n, spread = f * 0.35 * WORLD;
        const pnt = head.clone().addScaledVector(away, f * 4 * WORLD).add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread));
        pos.set([pnt.x, pnt.y, pnt.z], k * 3);
        col.set([0.7 * (1 - f), 0.9 * (1 - f), 1.0 * (1 - f)], k * 3);
        size[k] = ((1 - f) * 4 + 0.6) * WORLD;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setAttribute("size", new THREE.BufferAttribute(size, 1));
      comet.add(new THREE.Points(g, this.pointsMaterial()));
      this.system.add(comet);
    }

    this.syzygyAt = -1;
    this.syzygy.frustumCulled = false;
    this.system.add(this.syzygy);
    this.beacon.place(starColor, sr, this.planets.at(-1)?.r ?? 20 * WORLD);
    if (!visit) this.berth(starColor, sr, solid);
    this.galaxy.visible = false;
    this.horizon.visible = false;
    this.system.visible = true;
    this.mode = "system";
    this.follow = null;
    this.showSky();
    this.composer.render(); // one frame now, while the flash or black still covers the screen: shaders and buffers upload here, not on the arrival's first frame
  }

  /** Parks the ring station and the lander in the system. After the planet labels: their indices must match the planets. */
  private berth(starColor: THREE.Color, sr: number, solid: Rock[]) {
    const s = this.sys!;
    const tag = document.createElement("button");
    tag.className = "plabel plabel--ship";
    tag.dataset.act = "pilot";
    this.labelsEl.appendChild(tag);
    const bodies = this.planets.map((p) => ({ i: p.i, name: p.label, pos: p.mesh.position, r: this.planetSize(s.planets[p.i].radiusCE), color: p.color }));
    this.ships = new Pilot(this.system, this.camera, starColor, this.renderer.domElement, tag, bodies, sr, solid, this.skyGlow);
    this.ships.onLand = (i, fresh) => this.onLand(i, fresh);
    this.ships.onShot = (i, n) => this.onShot(i, n);
    this.ships.onDock = () => this.onDock();
    this.ships.onLeave = (title, sub) => this.onLeave(title, sub);
    this.ships.setReady(this.shipFront);
  }

  /** Arrival: drop in from above and settle into orbit around the star. */
  arrive(sec = 5.5): Promise<void> {
    const out = this.planets.at(-1)?.r ?? 20 * WORLD;
    const end = this.overviewAt(out);
    this.controls.target.set(0, 0, 0);
    if (reducedMotion) {
      this.camera.position.copy(end);
      this.camera.lookAt(0, 0, 0);
      this.controls.enabled = true;
      return Promise.resolve();
    }
    // dropping out of warp: in fast from far out and braking (ease-out), so the speed carries on through the flash
    const start = new THREE.Vector3(0, out * 0.05, out * 6);
    return this.fly(sec, (k) => {
      const e = 1 - Math.pow(1 - k, 3);
      this.camera.position.lerpVectors(start, end, e);
      this.camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), (1 - e) * 1.5);
      this.camera.lookAt(0, 0, 0);
    }).then(() => void (this.controls.enabled = true));
  }

  /** Fly the camera close to planet i and follow it along its orbit. */
  private hzRing: THREE.Mesh | null = null;
  private orbits: THREE.LineLoop[] = [];
  /** Viewer switches for the system view; they persist across systems. */
  layers = { orbits: true, zone: true, labels: true };
  /** A golden line from the star, where its planets last stood in line. Only in the view that has words for it:
   *  from the lander the planets are off to the side, and it looks like a mistake. */
  private syzygy = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ color: 0xffcf6a, linewidth: 2.6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  private syzygyAt = -1;
  private alignment: number | null = null;
  private showAlignment(height: number) {
    const s = this.sys!, now = Math.floor(height), line = this.syzygy;
    if (now !== this.syzygyAt) {
      this.syzygyAt = now;
      const planets = this.cosmos.alignment(s, now), found = planets ? this.cosmos.nextAlignment(s, now - ALIGNED_FOR + 1, ALIGNED_FOR, planets) : null;
      this.alignment = found?.ledger ?? null;
      if (found) {
        const angles = s.planets.map((_, i) => this.cosmos.planetAngle(s.x, s.y, i, found.ledger)), turn = (a: number, from: number) => (a - from + 360_000) % 360_000;
        const first = angles.find((from) => angles.filter((a) => turn(a, from) <= 5000).length === planets)!, there = angles.map((a) => turn(a, first) <= 5000);
        const a = ((first + Math.max(...angles.filter((_, i) => there[i]).map((a) => turn(a, first))) / 2) * Math.PI) / 180_000, r = this.planets[there.lastIndexOf(true)].r * 1.08;
        line.geometry.dispose();
        line.geometry = new LineSegmentsGeometry().setPositions([0, 0, 0, Math.cos(a) * r, 0, -Math.sin(a) * r]);
      }
    }
    line.visible = this.alignment !== null && this.mode === "system" && !this.follow && !this.piloting && !this.exploring;
    if (line.visible) line.material.opacity = 0.85 - (0.6 * (height - this.alignment!)) / ALIGNED_FOR;
  }
  setLayer(name: keyof Stage["layers"], on: boolean) {
    this.layers[name] = on;
    this.orbits.forEach((o) => (o.visible = this.layers.orbits));
    if (this.hzRing) this.hzRing.visible = this.layers.zone && !this.follow;
  }
  /** reveal: arrive on the night side, the star at the planet's edge, then swing slowly round into daylight. */
  flyTo(i: number, reveal = false): Promise<void> {
    const pl = this.planets[i];
    if (!pl) return Promise.resolve();
    if (this.hzRing) this.hzRing.visible = false; // seen edge-on from a planet it floods the frame
    const p = this.sys!.planets[i], size = this.planetSize(p.radiusCE), dist = size * (p.rings ? 6.4 : 4.3);
    this.controls.enabled = false;
    // where to stand: an angle round the planet from the side that faces the star, the star ending up off to the right
    const spot = (deg: number, lift: number) => {
      const a = Math.atan2(-pl.mesh.position.z, -pl.mesh.position.x) + (deg * Math.PI) / 180;
      return this.tmp.set(Math.cos(a) * Math.cos(lift), Math.sin(lift), Math.sin(a) * Math.cos(lift)).multiplyScalar(dist).add(pl.mesh.position);
    };
    const NIGHT = 163, DAY = 68;
    const from = this.camera.position.clone(), tFrom = this.controls.target.clone(), q0 = this.camera.quaternion.clone();
    const rise = from.distanceTo(pl.mesh.position) * 0.16; // over the top of the star, not through it
    const finish = () => {
      this.follow = pl.mesh;
      this.controls.enabled = true;
      this.controls.minDistance = size * 1.6;
    };
    if (reducedMotion) {
      this.controls.target.copy(pl.mesh.position);
      this.camera.position.copy(spot(DAY, 0.24));
      return Promise.resolve(finish());
    }
    return this.fly(2.6, (k) => {
      const e = ease(k), target = pl.mesh.position;
      this.controls.target.lerpVectors(tFrom, target, e);
      this.camera.position.lerpVectors(from, reveal ? spot(NIGHT, 0.1) : spot(DAY, 0.24), e);
      this.camera.position.y += Math.sin(Math.PI * e) * rise;
      this.turnFrom(q0, e);
    }).then(() => {
      finish();
      if (!reveal) return;
      const turn = this.fly(11, (k) => {
        const e = k * k * (3 - 2 * k);
        this.controls.target.copy(pl.mesh.position);
        this.camera.position.copy(spot(NIGHT + (DAY - NIGHT) * e, 0.1 + 0.14 * e));
      });
      this.swinging = true;
      void turn.then(() => (this.swinging = false));
    });
  }

  /** The star's glare keeps its size on screen however far away it is, and goes out as a planet covers the star. */
  private placeGlare() {
    const cam = this.camera.position, d = cam.length(), sr = this.starR, half = Math.asin(Math.min(1, sr / d));
    let open = 1;
    for (const p of this.planets) {
      const far = this.tmp.copy(p.mesh.position).sub(cam).length();
      if (far > d) continue;
      const size = this.planetSize(this.sys!.planets[p.i].radiusCE) * p.mesh.scale.x, ang = Math.acos(THREE.MathUtils.clamp(-this.tmp.dot(cam) / (far * d), -1, 1));
      const r = Math.asin(Math.min(1, size / far));
      open = Math.min(open, THREE.MathUtils.smoothstep(ang, r - half, r + half));
    }
    const g = this.glare, k = Math.max(0.05, 1 - (sr * 1.05) / d); // just in front of the star's face
    g.position.copy(cam).multiplyScalar(1 - k);
    g.quaternion.copy(this.camera.quaternion);
    g.scale.setScalar(d * k * (1.5 + 4 * Math.tan(half)));
    g.material.uniforms.uA.value = open * (this.piloting ? 0.35 : this.follow || this.flight ? 0.85 : 0.5) * 0.06 + g.material.uniforms.uA.value * 0.94;
  }

  /** Copy the current frame into a 2D canvas for screen wipes (a GPU copy, no encode: no hitch).
   *  Drawn right after rendering, so no preserveDrawingBuffer is needed. */
  snapshotTo(out: HTMLCanvasElement) {
    this.composer.render();
    const src = this.renderer.domElement;
    out.width = src.width;
    out.height = src.height;
    out.getContext("2d")!.drawImage(src, 0, 0);
  }

  /** Back to the system after another scene used the stage (Explorers and Galaxy show the galaxy). */
  resume() {
    if (!this.sys) return;
    this.galaxy.visible = this.horizon.visible = false;
    this.system.visible = true;
    this.mode = "system";
    this.follow = null;
    if (this.hzRing) this.hzRing.visible = this.layers.zone;
    this.controls.minDistance = 0.3;
    this.controls.enabled = true;
  }

  /** Where the camera rests over a whole system: as close as it can be with every orbit in view, clear of the star record. */
  private overviewAt(out: number) {
    const tall = Math.tan((lens(this.camera.aspect) * Math.PI) / 360), wide = tall * this.camera.aspect * (0.94 - (2 * this.record()) / innerWidth);
    const up = 0.377, back = 0.926; // looking down at 22 degrees
    const seen = (d: number) => Array.from({ length: 48 }, (_, i) => (i * Math.PI) / 24).every((a) => {
      const deep = d - Math.sin(a) * back;
      return deep > 0 && Math.abs(Math.cos(a)) < wide * deep && Math.abs(Math.sin(a)) * up < tall * 0.8 * deep;
    });
    let d = 1;
    while (!seen(d) && d < 5) d += 0.05;
    return new THREE.Vector3(0, up, back).multiplyScalar(out * d);
  }
  record = () => 0; // width the star record takes on the right, in pixels

  /** Back out to the whole system. */
  overview(): Promise<void> {
    this.follow = null;
    if (this.hzRing) this.hzRing.visible = this.layers.zone;
    this.controls.minDistance = 0.3;
    const out = this.planets.at(-1)?.r ?? 20 * WORLD;
    const from = this.camera.position.clone(), tFrom = this.controls.target.clone(), q0 = this.camera.quaternion.clone();
    const end = this.overviewAt(out);
    if (reducedMotion) {
      this.controls.target.set(0, 0, 0);
      this.camera.position.copy(end);
      return Promise.resolve();
    }
    this.controls.enabled = false;
    return this.fly(2, (k) => {
      const e = ease(k);
      this.controls.target.lerpVectors(tFrom, new THREE.Vector3(), e);
      this.camera.position.lerpVectors(from, end, e);
      this.turnFrom(q0, e);
    }).then(() => void (this.controls.enabled = true));
  }
  /** Once round the star, dipping in close: for a win. */
  sweep(sec = 8) {
    if (reducedMotion || this.mode !== "system") return;
    this.follow = null;
    this.controls.enabled = false;
    const out = this.planets.at(-1)?.r ?? 20 * WORLD, end = new THREE.Spherical().setFromVector3(this.overviewAt(out));
    const from = new THREE.Spherical().setFromVector3(this.camera.position), at = new THREE.Spherical();
    const tFrom = this.controls.target.clone(), q0 = this.camera.quaternion.clone(), { lerp } = THREE.MathUtils;
    void this.fly(sec, (k) => {
      const e = ease(k), near = Math.sin(Math.PI * e);
      at.set(lerp(from.radius, end.radius, e) * (1 - 0.36 * near), lerp(from.phi, end.phi, e) + 0.16 * near, from.theta + e * Math.PI * 1.5);
      this.controls.target.lerpVectors(tFrom, ORIGIN, Math.min(1, k * 4));
      this.camera.position.setFromSpherical(at);
      this.turnFrom(q0, Math.min(1, k * 4));
    }).then(() => void (this.controls.enabled = true));
  }
  /** Face the controls target, blended from the starting attitude q0 (so a rolled pilot view eases level, no snap). */
  private turnFrom(q0: THREE.Quaternion, e: number) {
    this.camera.lookAt(this.controls.target);
    this.camera.quaternion.copy(q0.clone().slerp(this.camera.quaternion, e));
  }

  /** current planet angle in degrees (for the HUD) */
  planetDeg = (i: number) => (this.sys ? angleAt(this.cosmos, this.sys, i, this.height()) : 0);

  private fly(sec: number, step: (k: number) => void): Promise<void> {
    this.swinging = false; // a new flight takes over
    return new Promise((res) => {
      const t0 = performance.now();
      this.flight = (now) => {
        const k = Math.min(1, (now - t0) / (sec * 1000));
        step(k);
        if (k >= 1) {
          res();
          return false;
        }
        return true;
      };
    });
  }

  private bindPick(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster(), v = new THREE.Vector2();
    let down = { x: 0, y: 0 };
    canvas.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener("pointerup", (e) => {
      if (this.mode !== "system" || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      v.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(v, this.camera);
      // generous hit area on phones: test enlarged invisible spheres
      let best = -1, bestD = Infinity;
      for (const p of this.planets) {
        const sph = new THREE.Sphere(p.mesh.position, Math.max(0.6, this.planetSize(this.sys!.planets[p.i].radiusCE) * 2.5));
        const hit = ray.ray.intersectSphere(sph, new THREE.Vector3());
        if (hit) {
          const d = hit.distanceTo(this.camera.position);
          if (d < bestD) (bestD = d), (best = p.i);
        }
      }
      if (best >= 0) this.onPick(best);
    });
  }

  private clear(g: THREE.Group) {
    g.traverse((o: any) => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    g.clear();
  }

  private fwd = new THREE.Vector3();
  private side = new THREE.Vector3();
  /** Move camera and orbit target together, so looking round still works after flying. */
  private flyKeys() {
    const k = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const f = k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown"), r = k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft"), u = k("KeyE") - k("KeyQ");
    if (!f && !r && !u) return;
    this.follow = null; // flying off breaks the lock on a planet
    const dist = this.camera.position.distanceTo(this.controls.target);
    const step = Math.max(0.03, dist) * 0.018 * (k("ShiftLeft", "ShiftRight") ? 4 : 1);
    this.camera.getWorldDirection(this.fwd);
    this.side.crossVectors(this.fwd, this.camera.up).normalize();
    this.tmp.set(0, 0, 0).addScaledVector(this.fwd, f).addScaledVector(this.side, r).addScaledVector(this.camera.up, u).multiplyScalar(step);
    this.camera.position.add(this.tmp);
    this.controls.target.add(this.tmp);
  }

  // ---------- title life: the view leans toward the pointer ----------
  private dawn = reducedMotion ? 1 : 0; // the title's sunrise, 0..1
  private ptr = new THREE.Vector2();
  private liveHorizon(t: number, dt: number) {
    if (this.dawn < 1) {
      this.dawn = Math.min(1, this.dawn + Math.min(dt, 0.05) / 9);
      if (!this.flight) this.horizonPose(this.risen);
    }
    this.hz.st.spin.rotation.z = t * 0.06;
    this.hz.st.run(t, dt);
    this.hz.st.strobes.forEach((s) => (s.visible = t % 1.6 < 0.12));
    if (this.leanTo.x || this.leanTo.y) this.ptr.set(this.leanTo.x * 2, this.leanTo.y * 2);
    const h = this.horizon, k = 1 - Math.exp(-2.5 * dt); // the horizon group holds everything; turning it about the camera is a look
    h.rotation.y += (this.ptr.x * 0.03 - h.rotation.y) * k;
    h.rotation.x += (this.ptr.y * 0.02 + Math.sin(t * 0.13) * 0.006 - h.rotation.x) * k;
  }

  private tmp = new THREE.Vector3();
  private lastNow = performance.now();
  private pix = { value: Math.min(devicePixelRatio, 2) }; // pixels drawn per CSS pixel: fewer while the device can't keep up
  private pace = pacer(3);
  private smooth = new FXAAPass();
  /** The device struggles, or has little memory: effects draw less. */
  lite = LOW_MEMORY;
  /** Where a tilted phone would like to look from, -1 to 1 each way. */
  leanTo = { x: 0, y: 0 };
  private leaning = { x: 0, y: 0 };
  private leant = new THREE.Quaternion();
  /** Carries the camera round what it looks at. Like the drift, it is undone before the next frame. */
  private lean(q: THREE.Quaternion) {
    const { target } = this.controls;
    this.camera.position.sub(target).applyQuaternion(q).add(target);
    this.camera.quaternion.premultiply(q);
  }
  private applyLean(dt: number) {
    const l = this.leaning, k = 1 - Math.exp(-6 * dt), on = this.controls.enabled && !this.flight && !this.piloting && !this.exploring;
    for (const a of ["x", "y"] as const) l[a] += ((on ? this.leanTo[a] : 0) - l[a]) * k;
    if (Math.abs(l.x) + Math.abs(l.y) < 0.002) return;
    const side = this.tmp.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.leant.setFromAxisAngle(side, l.y * 0.22).premultiply(this.tmpQ.setFromAxisAngle(UP, -l.x * 0.5));
    this.lean(this.leant);
  }
  private frame() {
    this.camera.rotateX(-this.driftR); // undo last frame's scroll drift
    this.camera.translateZ(this.driftZ);
    this.lean(this.leant.invert());
    this.leant.identity();
    this.driftZ = this.driftR = 0;
    if (Math.abs(this.panelPx - this.panelTo) > 0.5 || Math.abs(this.panelV) > 0.05) {
      this.panelV += (this.panelTo - this.panelPx) * 0.0025 - this.panelV * 0.1;
      this.panelPx += this.panelV;
      this.applyOffset();
    }
    if (Math.abs(this.floorPx - this.floorTo) > 0.5) {
      this.floorPx = reducedMotion || Math.abs(this.floorPx - this.floorTo) < 2 ? this.floorTo : this.floorPx + (this.floorTo - this.floorPx) * 0.12;
      this.applyOffset();
    }
    const now = performance.now();
    const t = (now - this.clockStart) / 1000;
    const dt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    const softer = this.pace(this.ships?.gliding ? 0 : dt), pix = Math.min(devicePixelRatio, 2) * [1, 0.75, 0.55][softer];
    this.lite = LOW_MEMORY || softer > 0;
    if (pix !== this.pix.value) {
      this.pix.value = pix;
      this.renderer.setPixelRatio(pix);
      this.composer.setPixelRatio(pix);
    }
    this.uniformsT.forEach((u) => (u.value = t));
    if (this.flight && !this.flight(now)) this.flight = null;
    if (dt > 0 && dt < 0.1) this.camVel.subVectors(this.camera.position, this.camPrev).divideScalar(dt); // so a jump can carry on the motion
    this.camPrev.copy(this.camera.position);

    if (this.spiral) this.spiral.visible = this.galaxy.visible || this.mode === "sea";
    this.sea?.show(this.mode === "sea");
    if (this.mode === "sea" && !this.flight) this.sea?.update(t, dt);
    if (this.galaxy.visible) this.goal.scale.setScalar(5 + Math.sin(t * 2.2) * 0.7 + 26 * this.warp.value ** 2); // the star ahead beats softly, then rushes up
    this.marks.visible = this.mode === "galaxy";
    this.pilotsEl.hidden = !this.marks.visible;
    if (this.marks.visible) this.placePilots();
    if (this.mode === "galaxy" && !this.flight && !reducedMotion) this.galaxy.rotation.z += 0.00005;
    if (this.mode === "horizon" && !reducedMotion) this.liveHorizon(t, dt);
    this.meteors.update(t, this.camera, this.mode === "horizon" || this.mode === "sea" || this.mode === "galaxy", this.mode === "galaxy" ? -0.4 : 0.25);
    this.showSky();
    this.dust.rotation.y += reducedMotion ? 0 : 0.00003;

    if (this.mode === "system" && this.sys) {
      const h = this.height();
      for (const p of this.planets) {
        // exact at every whole ledger; +angle is counter-clockwise seen from above
        const a = (angleAt(this.cosmos, this.sys, p.i, h) * Math.PI) / 180;
        p.mesh.position.set(Math.cos(a) * p.r, 0, -Math.sin(a) * p.r);
        p.mesh.rotation.y += (t - this.turnedAt) * 0.15 * (this.ships?.turning(p.i) ?? 1);
        // from far off a planet is never drawn smaller than about 20 pixels (Earth's size), so you can find it; up close it is true to size
        const far = p.mesh.position.distanceTo(this.camera.position) * Math.tan((this.camera.fov * Math.PI) / 360) * 2;
        p.mesh.scale.setScalar(Math.max(1, (far * 32) / innerHeight / WORLD));
      }
      this.showAlignment(h);
      this.turnedAt = t;
      if (this.follow) {
        this.tmp.copy(this.follow.position).sub(this.controls.target);
        this.controls.target.add(this.tmp);
        this.camera.position.add(this.tmp);
      }
    }
    if (this.exploring && this.keys.size && !this.flight) this.flyKeys();
    if (!this.piloting && this.controls.enabled) this.controls.update();
    this.beacon.group.visible = this.mode === "system";
    if (this.mode === "system") {
      this.applyLean(Math.min(dt, 0.1));
      this.ships?.update(dt);
      this.placeGlare();
      this.beacon.update(t, dt, this.camera, pix, this.lite);
      this.placeLabels(); // after the ship has moved the camera, so tags don't trail a frame behind
    }
    if (this.drift || this.driftV) this.applyDrift();
    this.labelsEl.style.visibility = this.mode === "system" && this.layers.labels ? "visible" : "hidden";
    this.labelsEl.style.opacity = this.ships?.shot !== 3 && (this.ships?.cinematic || this.ships?.resting) || this.beacon.speaking ? "0" : ""; // a clean picture for the wide shot after docking
    this.bloom.strength = (this.mode === "horizon" ? 0.42 : this.mode === "sea" ? 0.3 : 0.7 + this.beacon.glow) + this.flash;
    this.bloom.threshold = this.mode === "system" ? 0.8 : 0.55; // sunlit cloud and ice are bright without glowing
    this.composer.render();
  }
}
