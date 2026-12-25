// The ships: an original two-craft design (no film's ship is copied). A ring station hangs
// above the planets' plane, still until an asteroid strikes it (strike.ts), with a small lander docked at its hub. In Pilot mode the player flies
// the lander anywhere in the system, lands on planets, and docks nose-first at the hub, which means
// matching the station's spin first. Everything here is in system units; readouts show metres at M per unit.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { shipSay } from "./voice.ts";
import { bumpSound, dockMusic, engineSound, initAudio, latchSound, readyDock, strikeSound } from "./audio.ts";
import { award, landedOn } from "./badges.ts";
import { SCALE } from "./cabin.ts";
import { Cockpit } from "./cockpit.ts";
import { AFTER_JUMP, burnFuel, LOW, refuel, RESERVE, tank } from "./fuel.ts";
import { Particles } from "./particles.ts";
import { buildStation } from "./station.ts";
import { SCENE, Strike } from "./strike.ts";

const SPIN = { slow: 0.25, fast: 1.2 }; // station spin, rad/s about its +Z axis
export const SS = 6; // the station is modelled in station units: 1 = 6 system units (ring 2.5 units, about 1.3 km)
export const PORT_Z = 0.25; // docking port, in station units, on the spin axis: it turns but never moves
const L = 0.05; // lander length in system units (modelled at length 1)
const NOSE = 0.5 * L; // nose tip ahead of the lander's centre
const GEAR = 0.23 * L; // centre height above the ground when standing on its footpads (gear down)
export const M = 500; // metres per system unit, for the readouts (the lander is 25 m)
export const WORLD = 10; // star-system scale: star, planets and orbits; the lander and station keep their size
const HOME = new THREE.Vector3(1.5, 4.2, -8).multiplyScalar(WORLD); // above and behind the star in the overview, clear of the panels; above the planets' plane, so no orbit crosses it
const OK = { speed: 0.03, align: 15, spin: 0.4, lateral: 0.03 }; // docking tolerances (15 m/s, 15°, 15 m); the capture ring draws you the rest of the way
const LAND_SPEED = 0.08; // come down slower than this (40 m/s) or bounce off; sliding sideways may be three times as fast
const LAND_RANGE = 40; // this near a planet (20 km) the ship can land itself
const sink = (alt: number) => 0.02 + Math.max(0, alt - GEAR) * 0.6; // how fast the landing assist lets you drop: 10 m/s at the ground
const ACC = 0.22, BOOST = 5;
const TURN = 0.8, ROLL = 0.9; // steering rates, rad/s (halved for fine control)
const GRAV = 0.06 / WORLD; // planet pull: GRAV * r^3 / d^2 (mass grows with volume), so surface gravity is GRAV * r
const STAR_GRAV = 0.3 / WORLD; // the star pulls STAR_GRAV * R^3 / d^2: at its surface more than full thrust, faint out at the station
const TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, 0, 0)); // chase camera looks slightly down
const CHASE = new THREE.Vector3(0, 0.046, 0.125).applyQuaternion(TILT.clone().invert()); // behind and above, in the camera's frame
const COCKPIT = new THREE.Vector3(0, 0.006, -0.012);
const VAPOUR = new THREE.Color(0xe8eef4);
const SPARK_HOT = new THREE.Color(1, 0.72, 0.3), SPARK_COOL = new THREE.Color(0.9, 0.18, 0.02);
const SMOKE = new THREE.Color(0xb8b0a4), SMOKE_END = new THREE.Color(0x6e6a64);
const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches;
const KEYS = !matchMedia("(hover: none)").matches; // without them there is the Thrust button (style.css), and what it says must not name a key
const STRIKE_RANGE = 14; // come this near the port (7 km) and the asteroid strikes
const ASSIST_RANGE = 2.0; // docking assist engages within this of the port (1 km), nose roughly toward the hub
const PILOT_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyF", "KeyQ", "KeyE", "KeyC", "KeyU", "KeyL", "KeyH",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "ShiftLeft", "ShiftRight"]);

/** An asteroid: a lumpy ball, squashed along its own Y. The belt's mesh and the collisions use the same shape. */
export interface Rock { pos: THREE.Vector3; inv: THREE.Quaternion; size: number }
export const ROCK_FLAT = 0.75;
/** Distance from the centre to the surface along unit direction d, for a rock of size 1. */
export const rockShape = (d: THREE.Vector3) => 0.87 + 0.35 * Math.sin(d.x * 3.1 + 1) * Math.sin(d.y * 2.7 + 2) * Math.sin(d.z * 3.7);
export const lens = (aspect: number) => (aspect < 1 ? 70 : 55); // the camera's usual field of view; portrait phones see more
const PACE = 1.3; // how fast the film after docking runs
const OPEN = 3; // seconds of the asteroid scene spent on the wide opening shot
const DOCK = [3.6, 6, 9.5]; // the auto-dock's last stretch, in seconds: the first try glances off the collar, it backs off, the second latches
const DOCK_CLOSE = DOCK[1] + 1.2; // the film stays over the shoulder through the knock and the retreat, then cuts close on the collar
/** How far the nose is from the collar, u seconds into the last stretch. */
const reach = (u: number) =>
  u < DOCK[0] ? 0.35 - 0.346 * ease(u / DOCK[0]) : u < DOCK[1] ? 0.004 + 0.05 * Math.sin(((u - DOCK[0]) / (DOCK[1] - DOCK[0])) * Math.PI / 2) : 0.054 * (1 - ease(Math.min(1, (u - DOCK[1]) / (DOCK[2] - DOCK[1]))));
/** How hard the spinning ring throws the ship about: worst at the first touch, steady for the last half second. */
const sway = (u: number) => (STILL ? 0 : u < DOCK[0] ? (0.4 + (0.6 * u) / DOCK[0]) * Math.min(1, u / 0.8) : u < DOCK[1] ? 1 : Math.max(0, 1 - (u - DOCK[1]) / (DOCK[2] - DOCK[1] - 0.5)));
const TOUR = [3, 8.2, 12.8, 17.4]; // seconds after touchdown: the planet, its year, its zone, and back to the ship
const RISE = [2.5, 4.9, 8.2]; // seconds after ignition: the ground shot, the climb, and the one from above end here
const UP = 1.1, PASS = 5.4; // when the skids leave the ground, and (counted from there) when the ship passes the last camera
const climb = (t: number) => 0.0089 * Math.max(0, t) ** 2.6; // height t seconds after leaving the ground
const AWAY = [2.6, 4.9, 7.7]; // the same for leaving the port: on the latches, backing off and swinging round, and the burn away
const FREE = 0.7; // when the latches let go
const back = (t: number) => ((t = Math.max(0, t - FREE)), (0.04 * t * t) / (t + 1) + 0.09 * Math.max(0, t - 4.2) ** 2.4); // how far off the collar, t seconds in
const DUST = 2.4; // width of the box of passing dust, in system units
const HULL = 0.02; // the lander as a ball of 10 m, for bumping into rocks

export interface Body { i: number; name: string; pos: THREE.Vector3; r: number; color: string }

// ---------- surfaces: drawn on canvases at start-up, so there are no image files ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
export function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const lines = (g: CanvasRenderingContext2D, s: number, step: number, style: string, vertical = true, horizontal = true) => {
  g.strokeStyle = style;
  g.beginPath();
  for (let p = 0; p <= s; p += step) {
    if (vertical) (g.moveTo(p + 0.5, 0), g.lineTo(p + 0.5, s));
    if (horizontal) (g.moveTo(0, p + 0.5), g.lineTo(s, p + 0.5));
  }
  g.stroke();
};

// ---------- engine fire ----------
const FIRE = { uTime: { value: 0 }, uPower: { value: 0 }, uBoost: { value: 0 } }; // shared by every plume
const plume = (core: number) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { ...FIRE, uCore: { value: core } },
  vertexShader: /* glsl */ `
    varying float vT; varying vec3 vN, vV, vA;
    void main(){
      vT = uv.y;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalMatrix * normal; vV = -mv.xyz; vA = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uPower, uBoost, uCore; varying float vT; varying vec3 vN, vV, vA;
    void main(){
      // thick in the middle and gone at the edge, judged across the jet so it holds from any angle, even from dead astern
      // (dead along its axis both vanish: dividing by their length there gives no number at all, and the glow smears that into a black screen)
      vec3 n = vN - vA * dot(vN, vA), v = vV - vA * dot(vV, vA);
      n /= max(length(n), 1e-6); v /= max(length(v), 1e-6);
      float body = pow(abs(dot(n, v)), mix(2.4, 1.3, uCore));
      float flow = 0.5 + 0.5 * sin(vT * 34.0 - uTime * 60.0 + 2.0 * sin(vT * 15.0 - uTime * 37.0));
      float fall = pow(max(1.0 - vT, 0.0), mix(1.7, 2.1, uCore));
      float shock = pow(max(0.5 + 0.5 * cos(vT * 46.0), 0.0), 5.0) * exp(-vT * 3.2) * uCore; // the standing bright knots of a fast jet
      vec3 c = mix(mix(vec3(0.16, 0.42, 1.0), vec3(0.3, 0.16, 0.85), vT), mix(vec3(0.85, 0.94, 1.0), vec3(0.25, 0.55, 1.0), vT), uCore);
      gl_FragColor = vec4(c * body * fall * (0.78 + 0.22 * flow) * (1.0 + shock * 2.2) * uPower * mix(0.3, mix(0.42, 0.75, uCore), uBoost), 1.0);
    }`,
});
/** Dust hanging in space: a box of specks that follows the camera and wraps round it, each drawn out along the flight path. */
function buildDust() {
  const n = 420, pos = new Float32Array(n * 6), end = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const p = [Math.random(), Math.random(), Math.random()];
    pos.set([...p, ...p], i * 6);
    end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("end", new THREE.BufferAttribute(end, 1));
  const uniforms = { uAt: { value: new THREE.Vector3() }, uTail: { value: new THREE.Vector3() }, uShow: { value: 0 } };
  const lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
    vertexShader: /* glsl */ `
      attribute float end; uniform vec3 uAt, uTail; uniform float uShow; varying float vA;
      void main(){
        vec3 p = (fract(position - uAt) - 0.5) * ${DUST.toFixed(1)};
        vec4 mid = viewMatrix * vec4(p, 0.0);
        vA = uShow * (1.0 - end) * (1.0 - smoothstep(0.3, 0.5, length(p) / ${DUST.toFixed(1)})) * smoothstep(0.07, 0.22, length(mid.xy)); // none across the ship itself
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + p + uTail * end, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying float vA; void main(){ gl_FragColor = vec4(vec3(0.72, 0.86, 1.0) * vA, 1.0); }`,
  }));
  lines.frustumCulled = false;
  lines.visible = false;
  return { lines, ...uniforms };
}

export type Mats = ReturnType<typeof makeMats>;
let mats: Mats | null = null;
let cabin: Cockpit | null = null; // one for every star
function makeMats() {
  const panels = canvasTex(256, (g, s) => {
    g.fillStyle = "#bdbeb9";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 110; i++) {
      const v = (168 + rnd() * 44) | 0;
      g.fillStyle = `rgb(${v},${v},${v - 5})`;
      g.fillRect((rnd() * s) | 0, (rnd() * s) | 0, (12 + rnd() * 70) | 0, (12 + rnd() * 50) | 0);
    }
    lines(g, s, 32, "rgba(35,36,38,0.55)", true, false);
    lines(g, s, 64, "rgba(35,36,38,0.55)", false, true);
    g.fillStyle = "rgba(30,30,32,0.55)";
    for (let i = 0; i < 50; i++) g.fillRect(rnd() * s, rnd() * s, 4, 3); // hatches and vents
  }, 2);
  const cells = canvasTex(256, (g, s) => {
    for (let y = 0; y < s; y += 16) for (let x = 0; x < s; x += 16) {
      const v = rnd() * 18;
      g.fillStyle = `rgb(${14 + v},${26 + v},${58 + v * 2})`;
      g.fillRect(x, y, 16, 16);
    }
    lines(g, s, 16, "rgba(150,160,175,0.45)");
    g.lineWidth = 3;
    lines(g, s, 128, "rgba(190,195,200,0.8)", false, true);
  }, 3);
  const ribs = canvasTex(64, (g, s) => {
    g.fillStyle = "#e4e6e4";
    g.fillRect(0, 0, s, s);
    lines(g, s, 8, "rgba(120,124,126,0.6)", true, false);
  }, 4);
  const tiles = canvasTex(128, (g, s) => {
    for (let y = 0; y < s; y += 16) for (let x = 0; x < s; x += 16) {
      const v = 22 + rnd() * 14;
      g.fillStyle = `rgb(${v},${v},${v + 2})`;
      g.fillRect(x, y, 16, 16);
    }
    lines(g, s, 16, "rgba(5,5,6,0.9)");
  }, 3);
  // the lander's plating: one layout of plates drawn three times, as colour, height and roughness
  const PX = 1024, plates: [number, number, number, number, number][] = [];
  const split = (x: number, y: number, w: number, h: number) => {
    if (Math.max(w, h) < 110 || (Math.max(w, h) < 260 && rnd() < 0.3)) return void plates.push([x, y, w, h, rnd()]);
    const k = 0.35 + rnd() * 0.3;
    if (w > h) (split(x, y, w * k, h), split(x + w * k, y, w * (1 - k), h));
    else (split(x, y, w, h * k), split(x, y + h * k, w, h * (1 - k)));
  };
  split(0, 0, PX, PX);
  const rivets = (g: CanvasRenderingContext2D, style: string) => {
    g.fillStyle = style;
    for (const [x, y, w, h] of plates) {
      for (let a = 10; a < w - 5; a += 14) (g.fillRect(x + a, y + 6, 2, 2), g.fillRect(x + a, y + h - 8, 2, 2));
      for (let a = 10; a < h - 5; a += 14) (g.fillRect(x + 6, y + a, 2, 2), g.fillRect(x + w - 8, y + a, 2, 2));
    }
  };
  const plate = canvasTex(PX, (g) => {
    for (const [x, y, w, h, t] of plates) {
      const v = 186 + t * 26;
      g.fillStyle = t > 0.93 ? "#a3a6a7" : `rgb(${v},${v},${v - 4})`;
      g.fillRect(x, y, w, h);
    }
    for (let i = 0; i < 260; i++) { // dirt, drawn out along the airflow
      const x = rnd() * PX, y = rnd() * PX, len = 40 + rnd() * 240, d = g.createLinearGradient(0, y, 0, y + len);
      d.addColorStop(0, `rgba(52,46,40,${0.05 + rnd() * 0.16})`);
      d.addColorStop(1, "rgba(52,46,40,0)");
      g.fillStyle = d;
      g.fillRect(x, y, 1 + rnd() * 7, len);
    }
    rivets(g, "rgba(60,60,62,0.35)");
    g.strokeStyle = "rgba(28,29,32,0.8)";
    g.lineWidth = 2;
    for (const [x, y, w, h, t] of plates) {
      g.strokeRect(x, y, w, h);
      if (t > 0.1 && t < 0.28) g.strokeRect(x + w * 0.25, y + h * 0.25, w * 0.5, h * 0.5); // access doors
    }
  }, 2);
  const plateBump = canvasTex(PX, (g) => {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, PX, PX);
    rivets(g, "#a8a8a8");
    g.strokeStyle = "#202020";
    g.lineWidth = 3;
    for (const [x, y, w, h, t] of plates) {
      g.strokeRect(x, y, w, h);
      if (t > 0.1 && t < 0.28) g.strokeRect(x + w * 0.25, y + h * 0.25, w * 0.5, h * 0.5);
    }
  }, 2);
  const plateRough = canvasTex(PX, (g) => {
    for (const [x, y, w, h, t] of plates) {
      const v = 95 + ((t * 7) % 1) * 75; // each plate catches the light a little differently
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, w, h);
    }
  }, 2);
  plateBump.colorSpace = plateRough.colorSpace = THREE.NoColorSpace;
  const name = canvasTex(512, (g, s) => {
    g.fillStyle = "#2b2f34";
    g.font = `600 ${s * 0.27}px Jost, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.setTransform(1, 0, 0, 2.6, 0, 0); // the panel is about 2.6 times wider than deep
    g.fillText("YONDER", s / 2, s / 5.2, s * 0.96);
  });
  const burn = canvasTex(128, (g, s) => { // an engine seen from behind: white-hot, blue at the rim
    const d = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    d.addColorStop(0, "#ffffff");
    d.addColorStop(0.62, "#dcecff");
    d.addColorStop(0.85, "#6fa3e8");
    d.addColorStop(1, "#16305c");
    g.fillStyle = d;
    g.fillRect(0, 0, s, s);
  });
  const flareTex = canvasTex(128, (g, s) => {
    const d = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    for (const [at, a] of [[0, 1], [0.12, 0.5], [0.35, 0.14], [1, 0]]) d.addColorStop(at, `rgba(255,255,255,${a})`);
    g.fillStyle = d;
    g.fillRect(0, 0, s, s);
  });
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  return {
    hull: std({ color: 0xffffff, map: panels, metalness: 0.35, roughness: 0.6 }),
    // the lander: painted alloy, carbon, bare steel, a colour band and its name
    skin: std({ color: 0xfff1da, map: plate, bumpMap: plateBump, bumpScale: 0.6, roughnessMap: plateRough, roughness: 1, metalness: 0.45 }),
    carbon: std({ color: 0x24262a, bumpMap: plateBump, bumpScale: 0.4, metalness: 0.35, roughness: 0.55 }),
    armour: std({ color: 0x4c5056, map: plate, bumpMap: plateBump, bumpScale: 0.6, roughnessMap: plateRough, roughness: 1, metalness: 0.5 }),
    hole: new THREE.MeshBasicMaterial({ color: 0x050607 }),
    jet: new THREE.MeshBasicMaterial({ color: 0xb4c0cc, map: burn }),
    idle: new THREE.MeshBasicMaterial({ color: 0x40525f, map: burn }),
    steel: std({ color: 0x9a9da0, metalness: 0.95, roughness: 0.35 }),
    bell: std({ color: 0x8a7a6c, metalness: 0.9, roughness: 0.42, side: THREE.DoubleSide }), // heat-tinted
    accent: std({ color: 0xa8482a, roughnessMap: plateRough, roughness: 1, metalness: 0.2 }),
    decal: std({ color: 0xffffff, map: name, transparent: true, depthWrite: false, metalness: 0.2, roughness: 0.7 }),
    dark: std({ color: 0x55585c, map: panels, metalness: 0.55, roughness: 0.6 }),
    tiles: std({ color: 0xffffff, map: tiles, metalness: 0.1, roughness: 0.9 }),
    foil: std({ color: 0xd2a24a, map: panels, metalness: 1, roughness: 0.32 }),
    white: std({ color: 0xffffff, map: ribs, metalness: 0.1, roughness: 0.75 }),
    solar: std({ color: 0xffffff, map: cells, metalness: 0.6, roughness: 0.3, emissive: 0x02050b }),
    glass: std({ color: 0x0a1016, metalness: 0.9, roughness: 0.06, emissive: 0x12222e }),
    nozzle: std({ color: 0x3b3d40, metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide }),
    window: new THREE.MeshBasicMaterial({ color: 0xffe3ad }),
    approach: new THREE.MeshBasicMaterial({ color: 0x8f7f5e }), // port lights: dim enough not to bloom up close
    red: new THREE.MeshBasicMaterial({ color: 0xff3b2e }),
    greenLight: new THREE.MeshBasicMaterial({ color: 0x3dff86 }),
    strobe: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    glowIn: new THREE.MeshBasicMaterial({ color: 0x35607f }),
    plume: plume(0),
    plumeCore: plume(1),
    flare: new THREE.SpriteMaterial({ color: 0x8fc0ff, map: flareTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
}

export function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  parent.add(o);
  return o;
}
export const cyl = (rt: number, rb: number, h: number, seg = 24, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const ball = (r: number) => new THREE.SphereGeometry(r, 10, 8);
/** A lathe turned about Y, then laid along Z: profile y > 0 points to -Z when `forward`, to +Z otherwise. */
export const lathe = (pts: [number, number][], seg: number, forward: boolean) => {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.rotateX(forward ? -Math.PI / 2 : Math.PI / 2);
  return g;
};
const extrude = (pts: [number, number][], depth: number, bevel = 0) =>
  new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2,
  });

/** A smooth skin over rows of points (row by row, counter-clockwise seen from outside). UVs are in lander lengths,
 *  u along a row and v down the hull, so panels are one size everywhere and dirt always streaks aft. */
function skin(rows: THREE.Vector3[][], flip = false) {
  const w = rows[0].length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  rows.forEach((row, j) => {
    let u = 0;
    row.forEach((p, i) => {
      if (i) u += p.distanceTo(row[i - 1]);
      pos.push(p.x, p.y, p.z);
      uv.push(u, -p.z);
      if (!i || !j) return;
      const d = j * w + i, c = d - 1, b = d - w, a = b - 1;
      idx.push(...(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const steps = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
type P2 = [number, number];
type P3 = [number, number, number];

/** A faceted solid through a row of convex sections with the same number of corners, capped at both ends. `pick` chooses
 *  each facet's material from the way it faces. Facets are turned to face outward, so mirrored parts need no care. */
function solid(parent: THREE.Object3D, rows: P3[][], pick: THREE.Material | ((n: THREE.Vector3, at: THREE.Vector3) => THREE.Material)) {
  const by = new Map<THREE.Material, { pos: number[]; uv: number[] }>(), V = (p: P3) => new THREE.Vector3(...p);
  const mid = (row: P3[]) => row.reduce((c, p) => c.add(V(p)), new THREE.Vector3()).divideScalar(row.length);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, inside: THREE.Vector3) => {
    const at = a.clone().add(b).add(c).divideScalar(3), n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.lengthSq() < 1e-14) return;
    if (n.dot(at.clone().sub(inside)) < 0) (n.negate(), ([b, c] = [c, b]));
    n.normalize();
    const mat = pick instanceof THREE.Material ? pick : pick(n, at);
    let out = by.get(mat);
    if (!out) by.set(mat, (out = { pos: [], uv: [] }));
    const u = new THREE.Vector3(-n.y, n.x, 0).normalize(); // across the facet; the plates and dirt run fore and aft
    for (const p of [a, b, c]) {
      out.pos.push(p.x, p.y, p.z);
      out.uv.push(...(Math.abs(n.z) > 0.8 ? [p.x, p.y] : [p.dot(u), -p.z]));
    }
  };
  const mids = rows.map(mid);
  for (let j = 1; j < rows.length; j++) {
    const inside = mids[j].clone().lerp(mids[j - 1], 0.5), k = rows[j].length;
    for (let i = 0; i < k; i++) {
      const a = V(rows[j - 1][i]), b = V(rows[j - 1][(i + 1) % k]), c = V(rows[j][i]), d = V(rows[j][(i + 1) % k]);
      tri(a, b, c, inside);
      tri(b, d, c, inside);
    }
  }
  for (const [row, c, next] of [[rows[0], mids[0], mids[1]], [rows.at(-1)!, mids.at(-1)!, mids.at(-2)!]] as const)
    row.forEach((p, i) => tri(c, V(p), V(row[(i + 1) % row.length]), next));
  by.forEach(({ pos, uv }, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    add(parent, g, mat);
  });
}

// the wedge: z, half width, deck height, belly depth
const WEDGE = [[-0.47, 0.128, 0.05, 0.05], [-0.3, 0.166, 0.056, 0.072], [-0.05, 0.205, 0.064, 0.086], [0.2, 0.235, 0.072, 0.088], [0.36, 0.235, 0.072, 0.08], [0.44, 0.205, 0.058, 0.06]];
const wedgeAt = (z: number) => {
  const i = Math.max(1, WEDGE.findIndex((s) => s[0] >= z)), a = WEDGE[i - 1], b = WEDGE[i], k = (z - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((c) => a[c] + (b[c] - a[c]) * k);
};
/** Height of the top surface: the flat deck, with the cabin swelling out of it. */
const CABIN = { z0: -0.215, z1: 0.32, h: 0.056 };
const cabinHalf = (z: number) => 0.145 * (0.7 + 0.3 * Math.sin(Math.PI * ((z - CABIN.z0) / (CABIN.z1 - CABIN.z0))));
const topAt = (x: number, z: number) => {
  const k = (z - CABIN.z0) / (CABIN.z1 - CABIN.z0), deck = wedgeAt(z)[1];
  if (k <= 0 || k >= 1) return deck;
  return deck + CABIN.h * Math.sin(Math.PI * k ** 0.8) ** 0.6 * (1 - Math.min(1, Math.abs(x) / cabinHalf(z)) ** 2.6) ** 0.6;
};
/** A patch lying on the top surface, just proud of it. */
const onTop = (x0: number, x1: number, z0: number, z1: number, lift: number) =>
  skin(steps(z0, z1, 8).map((z) => steps(x0, x1, 8).map((x) => new THREE.Vector3(x, topAt(x, z) + lift, z))));

// cabin windows, as corners (x, z): three on the centreline, the rest mirrored to both sides
const PANES_MID: P2[][] = [
  [[-0.018, -0.152], [0.018, -0.152], [0.03, -0.117], [0.018, -0.082], [-0.018, -0.082], [-0.03, -0.117]],
  [[-0.02, -0.068], [0.02, -0.068], [0.034, -0.03], [0, -0.012], [-0.034, -0.03]],
  [[0, 0.002], [0.026, 0.03], [0.016, 0.07], [-0.016, 0.07], [-0.026, 0.03]],
];
const PANES_SIDE: P2[][] = [
  [[0.032, -0.148], [0.064, -0.13], [0.07, -0.1], [0.042, -0.108]],
  [[0.043, -0.094], [0.078, -0.086], [0.088, -0.045], [0.052, -0.036], [0.033, -0.066]],
  [[0.048, -0.022], [0.09, -0.032], [0.1, 0.01], [0.068, 0.03], [0.038, 0]],
  [[0.04, 0.024], [0.064, 0.044], [0.056, 0.078], [0.03, 0.078], [0.036, 0.045]],
  [[0.079, 0.042], [0.104, 0.028], [0.107, 0.07], [0.07, 0.086]],
  [[0.02, 0.092], [0.056, 0.094], [0.048, 0.13], [0.014, 0.122]],
];
/** One window pane with cut corners, following the cabin; `grow` swells it about its middle. */
function pane(poly: P2[], grow: number, lift: number) {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  const cut = poly.flatMap((p, i) => [poly.at(i - 1)!, poly[(i + 1) % poly.length]].map((q): P2 => [p[0] + (q[0] - p[0]) * 0.2, p[1] + (q[1] - p[1]) * 0.2]));
  const at = (x: number, z: number) => [x, topAt(x, z) + lift, z];
  const edge = cut.map(([x, z]) => [cx + (x - cx) * grow, cz + (z - cz) * grow]);
  const turn = Math.sign(edge.reduce((a, p, i) => a + p[0] * edge[(i + 1) % edge.length][1] - edge[(i + 1) % edge.length][0] * p[1], 0));
  const pos = edge.flatMap((p, i) => {
    const q = edge[(i + 1) % edge.length];
    return [...at(cx, cz), ...(turn < 0 ? [...at(p[0], p[1]), ...at(q[0], q[1])] : [...at(q[0], q[1]), ...at(p[0], p[1])])];
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, (_, i) => [pos[i * 3], -pos[i * 3 + 2]]).flat(), 2));
  g.computeVertexNormals();
  return g;
}

/** Join the still parts that share a material, so all this detail costs a handful of draw calls. */
function weld(group: THREE.Object3D, keep: THREE.Object3D[]) {
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const o of [...group.children]) {
    if (!(o instanceof THREE.Mesh) || keep.includes(o)) continue;
    o.updateMatrix();
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry).applyMatrix4(o.matrix);
    by.set(o.material, [...(by.get(o.material) ?? []), g]);
    group.remove(o);
  }
  by.forEach((gs, mat) => group.add(new THREE.Mesh(mergeGeometries(gs), mat)));
}

/** Lander, modelled at length 1 with its nose (and docking ring) toward -Z, then scaled to L. A flat, pale wedge with a
 *  many-windowed cabin, held in a dark angular frame that carries two canted blocks of three engines. */
function buildLander(m: Mats) {
  const g = new THREE.Group(), body = new THREE.Group(), gear = new THREE.Group();
  body.scale.setScalar(L);
  g.add(body);
  const X = Math.PI / 2;
  // hull: pale plates above, heat tiles on every facet that faces down
  solid(body, WEDGE.map(([z, w, t, b]): P3[] => [[w * 0.74, t, z], [w, 0.004, z], [w * 0.72, -b, z], [-w * 0.72, -b, z], [-w, 0.004, z], [-w * 0.74, t, z]]),
    (n) => (n.y < -0.25 ? m.tiles : Math.abs(n.z) > 0.8 ? m.armour : m.skin));
  add(body, skin(steps(CABIN.z0, CABIN.z1, 40).map((z) => steps(-1, 1, 40).map((k) => new THREE.Vector3(k * cabinHalf(z), topAt(k * cabinHalf(z), z) - 0.0006, z)))), m.skin);
  // windows, set in dark seals; two of them are lit
  [...PANES_MID, ...PANES_SIDE, ...PANES_SIDE.map((p) => p.map(([x, z]): P2 => [-x, z]))].forEach((p, i) => {
    add(body, pane(p, 1.13, 0.0026), m.carbon);
    add(body, pane(p, 1, 0.0042), i === 8 || i === 13 ? m.approach : m.glass);
  });
  // deck: the joint ahead of the cabin, an airlock hatch, hull markings and a colour band
  add(body, onTop(-0.128, 0.128, -0.2385, -0.2335, 0.0012), m.carbon);
  for (const s of [1, -1]) add(body, onTop(s > 0 ? 0.0995 : -0.102, s > 0 ? 0.102 : -0.0995, -0.36, -0.2385, 0.0012), m.carbon);
  add(body, cyl(0.0225, 0.0235, 0.003, 6), m.carbon, 0, topAt(0, -0.39) + 0.0015, -0.39);
  add(body, cyl(0.019, 0.019, 0.004, 6), m.skin, 0, topAt(0, -0.39) + 0.0025, -0.39);
  add(body, onTop(-0.092, 0.092, -0.2525, -0.2465, 0.0012), m.accent);
  const name = onTop(-0.085, 0.085, -0.34, -0.272, 0.0012);
  name.setAttribute("uv", new THREE.Float32BufferAttribute(Array.from({ length: 81 }, (_, i) => [(i % 9) / 8, 1 - Math.floor(i / 9) / 8]).flat(), 2));
  add(body, name, m.decal);
  // a dark arch over the stern, ribbed as a radiator
  const ARCH: [number, number, number][] = [[-0.25, 0.004, 0.05], [-0.16, 0.06, 0.112], [0.16, 0.06, 0.112], [0.25, 0.004, 0.05]]; // x, underside, top
  solid(body, ARCH.map(([x, lo, hi]): P3[] => [[x, lo, 0.27], [x, hi - 0.014, 0.275], [x, hi, 0.3], [x, hi, 0.42], [x, hi - 0.022, 0.455], [x, lo, 0.455]]), m.armour);
  for (let i = 0; i < 8; i++) {
    const z = 0.308 + i * 0.0148;
    add(body, box(0.3, 0.005, 0.0085), m.steel, 0, 0.113, z);
    for (const s of [1, -1]) add(body, box(0.095, 0.005, 0.0085), m.steel, s * 0.2055, 0.0822, z, 0, 0, -s * 0.604);
  }
  const flames: THREE.Object3D[] = [], flares: THREE.Sprite[] = [];
  const fire = new THREE.PointLight(0x7db4ff, 0, 0.12, 2); // the engines' light on the stern and the arms
  fire.position.set(0, 0.03, 0.72);
  body.add(fire);
  for (const s of [1, -1]) {
    // the frame's arms: broad at the stern, running forward to a point beside the cabin
    const arm = (z: number, x0: number, x1: number, lo: number, hi: number): P3[] => [[s * x0, hi, z], [s * (x0 + (x1 - x0) * 0.62), hi, z], [s * x1, (lo + hi) / 2, z], [s * (x0 + (x1 - x0) * 0.62), lo, z], [s * x0, lo, z]];
    solid(body, [arm(-0.29, 0.196, 0.2, 0.002, 0.006), arm(-0.06, 0.196, 0.262, -0.018, 0.026), arm(0.2, 0.214, 0.334, -0.034, 0.044), arm(0.36, 0.214, 0.364, -0.042, 0.052), arm(0.46, 0.19, 0.32, -0.036, 0.044)], m.armour);
    solid(body, [arm(0.262, 0.262, 0.358, -0.0385, 0.0485), arm(0.276, 0.262, 0.36, -0.039, 0.049)], m.accent);
    // stub fins, canted out
    solid(body, [[[0.3, 0.03, 0.27], [0.3, 0.03, 0.45], [0.31, 0.03, 0.45], [0.31, 0.03, 0.27]], [[0.35, 0.115, 0.38], [0.35, 0.115, 0.46], [0.355, 0.115, 0.46], [0.355, 0.115, 0.38]]].map((r) => r.map(([x, y, z]): P3 => [s * x, y, z])), m.armour);
    add(body, ball(0.0085), s > 0 ? m.greenLight : m.red, s * 0.361, 0.005, 0.33); // navigation lights
    add(body, box(0.0015, 0.0045, 0.06), m.approach, s * 0.2, 0.012, -0.12);
    // thruster blocks on the nose corners and beside the cabin: dark housings with oval ports
    solid(body, [-0.473, -0.375].map((z): P3[] => {
      const [w, t, b] = wedgeAt(Math.max(z, -0.47));
      return [[s * (w * 0.74 - 0.045), t + 0.002, z], [s * (w * 0.74 + 0.001), t + 0.002, z], [s * (w + 0.003), 0.004, z], [s * (w * 0.72 + 0.002), -b - 0.002, z], [s * (w * 0.72 - 0.045), -b - 0.002, z]];
    }), m.armour);
    const port = (x: number, y: number, z: number, r: number, rz: number) => {
      const rim = new THREE.TorusGeometry(r, r * 0.16, 6, 20), hole = new THREE.CircleGeometry(r, 20);
      for (const o of [rim, hole]) (o.rotateX(-X), o.scale(1, 1, 1.6), o.rotateZ(s * rz));
      add(body, rim, m.steel, s * x, y, z);
      add(body, hole, m.hole, s * x, y + 0.0004, z);
    };
    for (const [x, z] of [[0.062, -0.448], [0.083, -0.432], [0.1, -0.412]]) port(x, topAt(0, z) + 0.0024, z, 0.0062, 0);
    solid(body, [[0.13, 0.1], [0.245, 0.1]].map(([z]): P3[] => {
      const t = wedgeAt(z)[1];
      return [[s * 0.134, t - 0.004, z], [s * 0.136, t + 0.012, z], [s * 0.162, t + 0.008, z], [s * 0.176, t - 0.006, z]];
    }), m.armour);
    for (const z of [0.15, 0.1875, 0.225]) port(0.149, wedgeAt(z)[1] + 0.0108, z, 0.0078, -0.152);
    add(body, cyl(0.0012, 0.0018, 0.05, 6), m.steel, s * 0.112, -0.02, -0.485, -X); // air-data probes
    // engines: a block canted outward, three round nozzles in a row down its face
    const cant = 0.66, cx = 0.128, cy = -0.004;
    const at = (u: number, v: number): P2 => [s * (cx + u * Math.cos(cant) - v * Math.sin(cant)), cy + u * Math.sin(cant) + v * Math.cos(cant)]; // u across the block, v up along the row
    const face = (z: number, hu: number, hv: number): P3[] => [[-hu, hv], [hu, hv], [hu, -hv], [-hu, -hv]].map(([u, v]) => [...at(u, v), z]);
    solid(body, [face(0.3, 0.036, 0.07), face(0.44, 0.046, 0.1), face(0.5, 0.043, 0.097)], m.armour);
    const fl = new THREE.Group();
    fl.position.z = 0.5;
    body.add(fl);
    const outer: THREE.BufferGeometry[] = [], inner: THREE.BufferGeometry[] = [];
    for (const v of [-0.06, 0, 0.06]) {
      const [x, y] = at(0, v);
      add(body, lathe([[0.0255, 0.004], [0.0262, -0.01], [0.0285, -0.022], [0.0305, -0.022], [0.0305, 0.004]], 32, true), m.bell, x, y, 0.5);
      add(body, new THREE.CircleGeometry(0.0258, 32), m.idle, x, y, 0.5035);
      fl.add(new THREE.Mesh(new THREE.CircleGeometry(0.0262, 32).translate(x, y, 0.02), m.jet));
      // a jet one length long, scaled by the throttle: a wide blue sheath that swells and fades, round a white-hot core
      const jet = (len: number, r: (t: number) => number) => lathe(steps(0, 1, 28).map((t): P2 => [Math.max(0.0004, r(t)), t * len]), 20, false).translate(x, y, 0.012);
      outer.push(jet(1, (t) => 0.026 * (1 + 0.9 * t ** 0.6) * (1 - t ** 4)));
      inner.push(jet(0.62, (t) => 0.021 * (1 - t) ** 0.7));
    }
    fl.add(new THREE.Mesh(mergeGeometries(outer), m.plume), new THREE.Mesh(mergeGeometries(inner), m.plumeCore));
    const flare = new THREE.Sprite(m.flare);
    flare.position.set(s * cx, cy, 0.57);
    body.add(flare);
    flares.push(flare);
    flames.push(fl);
  }
  // docking gear at the nose: collar, mating ring, alignment petals, hatch with a porthole
  add(body, cyl(0.046, 0.05, 0.03, 8), m.armour, 0, 0, -0.482, -X, 0, 0);
  add(body, new THREE.TorusGeometry(0.044, 0.006, 12, 48), m.carbon, 0, 0, -0.5); // mates with the station's capture ring
  add(body, new THREE.TorusGeometry(0.035, 0.0026, 8, 40), m.foil, 0, 0, -0.5);
  add(body, cyl(0.026, 0.028, 0.006, 32), m.skin, 0, 0, -0.498, X);
  add(body, cyl(0.009, 0.009, 0.002, 20), m.glass, 0, 0, -0.502, X);
  for (const a of [0.52, 2.62, 4.71]) add(body, box(0.013, 0.004, 0.01), m.steel, Math.cos(a) * 0.033, Math.sin(a) * 0.033, -0.501, 0, 0, a);
  add(body, ball(0.0085), m.window, 0, -0.064, -0.4); // landing light
  const strobe = add(body, ball(0.006), m.strobe, 0, 0.12, 0.44);
  weld(body, [strobe]);
  // landing gear: a nose leg and two splayed main legs, each folding back into a bay behind a pair of doors.
  // A leg: hinge at the belly, upper strut, shock piston (it compresses on touchdown), footpad.
  const legs: { pivot: THREE.Group; piston: THREE.Object3D }[] = [], doors: { door: THREE.Object3D; side: number }[] = [];
  for (const [x, z, splay] of [[0, -0.26, 0], [0.12, 0.14, 0.16], [-0.12, 0.14, -0.16]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.075, z);
    pivot.rotation.z = splay;
    gear.add(pivot);
    add(pivot, cyl(0.013, 0.011, 0.09, 10), m.hull, 0, -0.045, 0);
    add(pivot, cyl(0.016, 0.016, 0.02, 10), m.dark, 0, -0.005, 0); // hinge housing
    add(pivot, cyl(0.002, 0.002, 0.1, 6), m.dark, 0, -0.04, 0.025, 0.35); // drag brace
    const piston = new THREE.Group();
    pivot.add(piston);
    add(piston, cyl(0.007, 0.007, 0.07, 8), m.nozzle, 0, -0.115, 0);
    add(piston, cyl(0.036, 0.04, 0.008, 16), m.dark, 0, -0.152, 0); // footpad
    legs.push({ pivot, piston });
    for (const sd of x === 0 ? [1, -1] : [Math.sign(x)]) {
      const hinge = new THREE.Group();
      hinge.position.set(x + sd * 0.022, -wedgeAt(z)[2] - 0.0025, z);
      body.add(hinge);
      add(hinge, box(0.022, 0.003, 0.1), m.tiles, -sd * 0.011, 0, 0);
      doors.push({ door: hinge, side: sd });
    }
  }
  body.add(gear);
  return { g, flames, flares, fire, gear, legs, doors, strobe };
}

type State = "free" | "auto" | "docked" | "landed" | "launch" | "leave" | "scene";
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const dist = (u: number) => (u * M < 1000 ? `${Math.round(u * M)} m` : `${((u * M) / 1000).toFixed(u * M < 1e4 ? 2 : 1)} km`);

/** The same station for the title, turning slowly in the light of its sunrise. */
export function showStation(sky: THREE.Texture | null) {
  mats ??= makeMats();
  mirror(mats, sky);
  return buildStation(mats);
}
const mirror = (m: Mats, sky: THREE.Texture | null) => {
  for (const k of ["skin", "tiles", "carbon", "armour", "steel", "foil", "glass", "nozzle", "bell", "accent"] as const) (m[k].envMap = sky, (m[k].envMapIntensity = k === "tiles" ? 2 : 6)); // metal and glass mirror the Milky Way
};

export class Pilot {
  private group = new THREE.Group();
  private station: THREE.Group;
  private spin: THREE.Group;
  private lander: THREE.Group;
  private flames: THREE.Object3D[];
  private flares: THREE.Sprite[];
  private fire: THREE.PointLight;
  private dust = buildDust();
  private power = 0; // engine output, 0 to 1, easing after the throttle
  private kick = 0; // the same for boost
  private flash = 0; // the burst as boost lights
  private gear: THREE.Group;
  private legs: { pivot: THREE.Group; piston: THREE.Object3D }[];
  private doors: { door: THREE.Object3D; side: number }[];
  private gearK = 0; // 0 stowed, 1 down and locked
  private touch = { t: 1, q0: new THREE.Quaternion(), q1: new THREE.Quaternion(), alt0: 0, impact: 0 };
  private puffs: { m: THREE.Mesh; t: number; life: number; size: number }[] = [];
  private dustAt = 0;
  private smoke = new Particles(700, THREE.NormalBlending, 1.2); // ground smoke
  private sparks = new Particles(500, THREE.AdditiveBlending, 1.6); // metal on metal, as the nose strikes the collar
  private ignite = 0; // seconds of lift-off burn left
  private strobes: THREE.Object3D[];
  private run: (t: number, dt: number) => void; // the station's own traffic and guide lights
  private vel = new THREE.Vector3();
  private rate = new THREE.Vector3(); // pitch, yaw, roll in rad/s, lander frame
  private prev = new THREE.Vector3();
  private spinRate = 0; // still until the strike
  private spinTo = 0; // what it is settling to
  private strike: Strike;
  private fuel = tank.endless ? 1 : AFTER_JUMP; // a new Pilot is built at every star
  private struck = false; // the scene has been played (or skipped) at this star
  private lull = 0; // seconds spent near the still station
  private state: State = "docked";
  private active = false;
  private hud: HTMLElement | null = null;
  private sound: ReturnType<typeof engineSound> = null;
  private cockpit = false;
  private deck: Cockpit;
  /** Looking out from the pilot's seat right now (the dashboard fills the bottom of the screen). */
  get seated() {
    return this.active && this.seat > 0.6;
  }
  private seat = 0; // 0 behind the ship, 1 in the pilot's seat; the camera glides between them
  private chaseQ = new THREE.Quaternion();
  /** After docking: a slow shot of the whole system, station in the foreground. k blends the ship's view (0) into it (1). */
  private wide = { on: false, k: 0, t: 0, turned: 0, q: new THREE.Quaternion(), ship: new THREE.Quaternion() };
  /** The camera is on its way out to the wide shot, or back: no time for a change of sharpness. */
  get gliding() {
    if (this.shot > 0 || this.departing) return true;
    return this.wide.on ? this.wide.k < 1 : this.wide.k > 0;
  }
  /** After a touchdown the planet is shown in three shots. -1: not running. */
  private tour = -1;
  /** Which part of it is on: 0 the title over the ship, 1 the whole planet, 2 the star rising behind it, 3 its orbit and the zone. */
  get shot() {
    return this.active && this.state === "landed" && this.tour >= 0 ? TOUR.filter((t) => this.tour >= t).length : -1;
  }
  /** How fast planet i may turn, 0 to 1. It comes to rest as you close in, so the ground neither slides past the ship nor turns under it. */
  turning(i: number) {
    if (this.on === i) return 0;
    return this.active && this.near?.b.i === i ? THREE.MathUtils.smoothstep(this.near.alt, 0.6, 8) : 1;
  }
  /** The planet under the lander. */
  get on() {
    return this.ground?.i ?? -1;
  }
  /** A filmed departure: from the ground, or from the port. */
  private get departing() {
    return this.state === "launch" || this.state === "leave";
  }
  get cinematic() {
    return this.shot > 0 || this.departing || this.state === "scene" || (this.wide.on && this.wide.k > 0) || this.filming;
  }
  /** Docking is filmed: the auto-dock is cut like a scene, and any docking closes on the latches before the wide shot. C or a key goes back to the ship. */
  private reel = false;
  private get filming() {
    return this.reel && this.active && (this.state === "auto" || (this.state === "docked" && this.wide.on && this.wide.t < 0));
  }
  private lean3 = new THREE.Vector3(); // the pilot's head, pushed about by the flight: metres
  private turn3 = new THREE.Vector3(); // and turned: radians
  private head = new THREE.Vector3(); // the same this frame, with breath and tremble
  private gaze = new THREE.Quaternion();
  private dayC = new THREE.Color();
  private daylight = new THREE.Color(); // the star's light in the cabin
  private jolt = 0; // the latches closing, felt by the camera
  private sway = new THREE.Vector3(); // how far turning and thrust have pushed the camera off its mark, in its own frame
  /** Nobody at the stick for a while: only the picture stays. */
  get resting() {
    return this.active && this.hush > 6;
  }
  private flown = 0; // seconds spent steering with the key list up
  private hush = 0; // seconds with hands off the controls
  private orbit = 0; // how far the idle camera has wandered round the ship
  private closing = 0; // 0 to 1 as the port fills the view
  private going = new THREE.Vector3(); // the ship's real motion, also while the auto-dock moves it
  private assist = true;
  private assisting = false;
  private lined = false; // in range of the port and facing it, whether or not the assist is on
  private music = false;
  private pull = 0; // strongest planet pull felt now, system units/s^2
  private starPull = 0;
  private keys = new Set<string>();
  private drag: { id: number; x0: number; y0: number; x: number; y: number } | null = null;
  private thrustHeld = false;
  private auto = { t: 0, a: 4, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), cp: new THREE.Vector3(), cq: new THREE.Quaternion() }; // cp, cq: on the axis, without the wobble, for the camera
  private dockQ = new THREE.Quaternion();
  private ground: { i: number; n: THREE.Vector3 } | null = null;
  private bodyPrev = new Map<number, THREE.Vector3>();
  private bodyVel = new Map<number, THREE.Vector3>();
  private frame = new THREE.Vector3(); // the velocity "standing still" means here: the planet's near one, else zero
  private carry = { i: -1, k: 0, rest: new THREE.Vector3() }; // which planet carries the ship, how fully (0 to 1), and what is left of the one before
  private landing = false; // the ship is landing itself
  private near: { name: string; alt: number; b: Body } | null = null;
  private note = "";
  private noteUntil = 0;
  private hudAt = 0;
  private time = 0;
  private v = Array.from({ length: 12 }, () => new THREE.Vector3());
  private q = new THREE.Quaternion();
  private qd = new THREE.Quaternion();
  private qt = new THREE.Quaternion();
  private qs = new THREE.Quaternion();
  private m4 = new THREE.Matrix4();
  private comp = 0;
  private e = new THREE.Euler();
  private off: (() => void)[] = [];
  /** Called with a planet index on touchdown, -1 on lift-off. */
  onLand: (i: number, fresh?: boolean) => void = () => {};
  onShot: (i: number, n: number) => void = () => {}; // shot n (1 to 3) of the film of planet i is on
  /** Called as the wide shot after a docking opens. */
  onDock: () => void = () => {};
  onLeave: (title: string, sub: string) => void = () => {}; // empty: the film is over
  private docked = false; // a docking not yet announced

  constructor(parent: THREE.Object3D, private camera: THREE.PerspectiveCamera, starColor: THREE.Color, private canvas: HTMLElement,
    private label: HTMLElement, private bodies: Body[], private starR: number, private rocks: Rock[] = [], sky: THREE.Texture | null = null) {
    mats ??= makeMats();
    mirror(mats, sky);
    this.daylight.copy(starColor).lerp(new THREE.Color(1, 0.72, 0.42), 0.6).multiplyScalar(2.2);
    const light = new THREE.PointLight(starColor.clone().lerp(new THREE.Color(1, 1, 1), 0.5), 1.7, 0, 0); // the star, for the craft only
    this.group.add(light, new THREE.HemisphereLight(0x8a98aa, 0x14110e, 0.5));
    const st = buildStation(mats);
    this.station = st.root;
    this.spin = st.spin;
    this.strobes = st.strobes;
    this.run = st.run;
    this.station.position.copy(HOME);
    this.group.add(this.station);
    parent.add(this.group);
    this.group.updateMatrixWorld(true);
    // the port faces along the orbit: the star lights the approach from the side
    this.station.lookAt(HOME.clone().add(new THREE.Vector3(0, 1, 0).cross(HOME).normalize().add(new THREE.Vector3(0, 0.25, 0))));
    this.group.updateMatrixWorld(true);
    this.strike = new Strike(this.group, st.pods, HOME, new THREE.Vector3(0, 0, 1).applyQuaternion(this.station.quaternion), mats.dark, mats.flare.map);
    const ld = buildLander(mats);
    this.lander = ld.g;
    this.flames = ld.flames;
    this.flares = ld.flares;
    this.fire = ld.fire;
    this.gear = ld.gear;
    this.legs = ld.legs;
    this.doors = ld.doors;
    this.strobes.push(ld.strobe);
    this.flames.forEach((f) => (f.visible = false));
    this.deck = cabin ??= new Cockpit(sky); // built while the star loads, so taking the seat never stutters
    this.deck.root.visible = false;
    this.group.add(this.deck.root, this.lander, this.smoke.points, this.sparks.points, this.dust.lines, this.showLight, this.showLight.target);
    this.group.updateMatrixWorld(true);
    this.spin.getWorldQuaternion(this.lander.quaternion); // parked: docked at the hub
    this.dockQ.identity();
  }

  /** Ready on the Arrival screen: the lander waits in the foreground, bottom centre, for the first key.
   *  Off: back to its berth at the hub (unless someone is flying it). */
  private ready = false;
  private showLight = new THREE.DirectionalLight(0xdde8ff, 0); // lights the waiting lander from the viewer's side
  setReady(on: boolean) {
    if (on === this.ready) return;
    this.ready = on;
    if (this.active) return;
    if (on) {
      this.state = "free";
      if (this.ground) this.onLand(-1);
      this.ground = null;
    } else {
      this.state = "docked";
      this.dockQ.identity();
      this.capture.k = 1;
    }
    this.vel.set(0, 0, 0);
    this.rate.set(0, 0, 0);
  }
  /** A key that started the flight: count it as held from the first frame. */
  press(code: string) {
    if (PILOT_KEYS.has(code)) this.keys.add(code);
  }

  /** Take the controls: from the hub, the lander starts a short way off the port. */
  activate(hud: HTMLElement) {
    if (this.active) return;
    this.active = true;
    this.hud = hud;
    if (this.state === "docked") this.reset();
    initAudio(); // inside the click that started Pilot mode, so the browser allows sound
    readyDock();
    this.sound = engineSound();
    const on = <K extends keyof WindowEventMap>(t: EventTarget, type: K, fn: (e: WindowEventMap[K]) => void) => {
      t.addEventListener(type, fn as EventListener);
      this.off.push(() => t.removeEventListener(type, fn as EventListener));
    };
    const key = (e: KeyboardEvent, down: boolean) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return this.keys.clear(); // the browser's shortcut, and macOS never reports the key's release
      if (!PILOT_KEYS.has(e.code) || (e.target as HTMLElement).matches?.("input, textarea")) return;
      e.preventDefault();
      if (e.code === "KeyC") return void (down && !e.repeat && this.nextView()); // a look round doesn't take the stick from the auto-dock
      if (e.code === "KeyU") return void (down && this.undock()); // not a flight key: it must not cut its own film short
      if (e.code === "KeyH") return void (down && !e.repeat && this.setHelp(!this.help));
      if (down && e.code === "KeyL") return void (e.repeat || this.startLanding());
      if (down && e.repeat) return; // a key held through the film scene doesn't take the stick when it ends
      down ? this.keys.add(e.code) : this.keys.delete(e.code);
    };
    on(window, "keydown", (e) => key(e, true));
    on(window, "keyup", (e) => key(e, false));
    on(window, "blur", () => (this.keys.clear(), (this.thrustHeld = false)));
    on(this.canvas, "pointerdown", (e) => (this.drag ??= { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 }));
    on(window, "pointermove", (e) => {
      if (this.drag?.id !== e.pointerId) return; // the other thumb is on Thrust
      this.drag.x = Math.max(-1.2, Math.min(1.2, -(e.clientX - this.drag.x0) / 140));
      this.drag.y = Math.max(-1.2, Math.min(1.2, -(e.clientY - this.drag.y0) / 140));
    });
    for (const t of ["pointerup", "pointercancel"] as const) on(window, t, (e) => this.drag?.id === e.pointerId && (this.drag = null));
    const btn = (name: string) => hud.querySelector<HTMLButtonElement>(`[data-pilot="${name}"]`)!;
    on(btn("auto"), "click", () => this.startAuto());
    on(btn("undock"), "click", () => this.undock());
    on(btn("land"), "click", () => this.startLanding());
    on(btn("lift"), "click", () => this.liftOff());
    on(btn("view"), "click", () => this.nextView());
    on(btn("help"), "click", () => this.setHelp(!this.help));
    this.setHelp(!Pilot.taught); // the first flight opens with the controls on screen
    this.setCockpit(this.cockpit);
    btn("assist").setAttribute("aria-pressed", String(this.assist));
    on(btn("assist"), "click", () => {
      this.assist = !this.assist;
      btn("assist").setAttribute("aria-pressed", String(this.assist));
    });
    btn("spin").setAttribute("aria-pressed", String(this.spinTo === SPIN.fast));
    on(btn("spin"), "click", () => {
      this.spinTo = this.spinTo === SPIN.slow ? SPIN.fast : SPIN.slow;
    });
    on(btn("thrust"), "pointerdown", () => (this.thrustHeld = true));
    for (const t of ["pointerup", "pointerleave", "pointercancel"] as const) on(btn("thrust"), t, () => (this.thrustHeld = false));
    (document.activeElement as HTMLElement | null)?.blur?.(); // Space must brake, not press a focused button
    this.hush = this.orbit = this.closing = 0;
    this.sway.set(0, 0, 0);
    this.glide(0.75); // the opening shot swings out round the ship's flank
    this.seat = 0;
    if (this.intro.k >= 1) this.placeCamera(1);
    if (this.ground) this.onLand(this.ground.i);
  }

  private static taught = false; // the key list has been seen out once
  private help = false;
  private setHelp(on: boolean) {
    this.help = on;
    this.hud!.toggleAttribute("data-help", on);
    this.hud!.querySelector('[data-pilot="help"]')!.setAttribute("aria-pressed", String(on));
  }

  /** Carry the camera from wherever it is into the ship's own view, rather than cutting to it. bow: how far it swings round the side on the way. */
  private glide(bow = 0) {
    this.intro.p.copy(this.camera.position).sub(this.lander.position);
    this.intro.q.copy(this.camera.quaternion);
    this.intro.k = STILL ? 1 : 0;
    this.intro.bow = bow;
  }

  private setCockpit(on: boolean) {
    this.cockpit = on;
    this.hudAt = 0; // fill the screens on the next frame
  }

  /** Outside, cockpit and, while docked, the wide shot. */
  private nextView() {
    if (this.state === "scene") return this.endScene();
    if (this.shot >= 0) return this.endTour();
    if (this.departing) return this.endDeparture();
    if (this.filming && this.state === "auto") return (this.reel = false), this.glide();
    if (this.wide.on) (this.wide.on = false), this.setCockpit(false);
    else if (this.cockpit && this.state === "docked") this.startWide(1); // time to leave the seat first
    else this.setCockpit(!this.cockpit);
  }

  /** Back to the ship, or to the seat, with a cut. */
  private endTour() {
    if (this.shot > 0) (this.seat = +this.cockpit), this.placeCamera(1);
    this.tour = -1;
    this.hudAt = 0;
  }

  private startWide(wait: number) {
    this.wide.on = true;
    this.wide.t = -wait;
    this.hudAt = 0;
  }

  /** Hand the controls back; the craft stay where they are (docked, landed or adrift). */
  deactivate() {
    if (!this.active) return;
    if (this.state === "scene") this.endScene();
    if (this.departing) this.endDeparture();
    this.active = false;
    this.tour = -1;
    this.wide.on = false;
    this.wide.k = this.wide.turned = 0;
    this.seat = 0;
    this.showLight.intensity = 0;
    this.deck.root.visible = false;
    this.off.forEach((f) => f());
    this.off = [];
    this.keys.clear();
    this.drag = null;
    this.thrustHeld = false;
    this.sound?.stop();
    this.sound = null;
    dockMusic((this.music = false));
    if (this.state === "auto") this.state = "free";
    this.landing = false;
    this.vel.set(0, 0, 0);
    this.rate.set(0, 0, this.state === "docked" ? this.spinRate : 0);
    this.power = this.kick = this.flash = 0;
    this.dust.lines.visible = false;
    this.camera.fov = lens(this.camera.aspect);
    this.camera.updateProjectionMatrix();
  }

  /** Port position and outward axis, in system units. */
  private port() {
    const p = this.spin.localToWorld(this.v[0].set(0, 0, PORT_Z));
    const n = this.v[1].set(0, 0, 1).applyQuaternion(this.station.quaternion);
    return { p, n };
  }

  private reset() {
    const { p, n } = this.port();
    const side = this.v[2].set(0, 1, 0).cross(n).normalize();
    this.lander.position.copy(p).addScaledVector(n, 2.2).addScaledVector(side, 0.5).add(this.v[3].set(0, 0.2, 0));
    this.lander.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(this.lander.position, p, new THREE.Vector3(0, 1, 0)));
    this.vel.set(0, 0, 0);
    this.rate.set(0, 0, 0);
    this.prev.copy(this.lander.position);
    this.state = "free";
    if (this.ground) this.onLand(-1);
    this.ground = null;
  }

  /** Show a note and speak it; `said` is the recorded wording when the note has a name or a figure in it. */
  private say(text: string, sec = 3, said = text) {
    shipSay(said);
    this.note = KEYS ? text : text.replace("Any key takes", "Thrust takes");
    this.noteUntil = performance.now() + sec * 1000;
  }

  private drain(main: number, side: number, boost: boolean, dt: number) {
    if (tank.endless) return;
    const was = this.fuel;
    this.fuel = burnFuel(was, main, side, boost, dt);
    if (was > 0 && this.fuel <= 0) this.say("Tank empty: weak reserve thrusters only. Auto-dock still works.", 6);
    else if (was >= LOW && this.fuel < LOW) this.say("Fuel low: dock at the ring station to refuel.", 5);
  }

  private get canLand() {
    return this.state === "free" && !this.landing && (this.near?.alt ?? 99) < LAND_RANGE;
  }
  startLanding() {
    if (!this.canLand) return;
    this.landing = true;
    this.keys.clear(); // a key still held from the flight in doesn't count as taking over
    this.drag = null;
    this.say(`Landing on ${this.near!.name}. Any key takes the controls.`, 5, "Landing. Any key takes the controls.");
  }

  startAuto() {
    if (this.state !== "free") return;
    const { p } = this.port();
    this.state = "auto";
    this.landing = false;
    this.auto.t = 0;
    this.auto.a = Math.min(12, Math.max(3.5, this.lander.position.distanceTo(p) / 1.2)); // longer from further away
    this.auto.p0.copy(this.lander.position);
    this.auto.q0.copy(this.lander.quaternion);
    this.auto.cp.copy(this.lander.position);
    this.auto.cq.copy(this.lander.quaternion);
    this.vel.set(0, 0, 0);
    this.reel = !this.cockpit && !STILL; // from the pilot's seat you watch it through the glass
    if (this.reel) (this.intro.k = 1), (this.wide.k = this.wide.turned = 0);
  }

  private capture = { k: 1, p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private intro = { k: 1, p: new THREE.Vector3(), q: new THREE.Quaternion(), bow: 0 }; // camera glide into the chase view, measured from the ship
  private dock() {
    this.state = "docked";
    this.glanced = false; // every manual docking fights for it
    this.spin.getWorldQuaternion(this.q);
    // soft capture: keep only the roll, the ring pulls the nose onto the axis over half a second
    const phase = this.rollPhase(this.lander.quaternion);
    this.dockQ.setFromAxisAngle(this.v[3].set(0, 0, 1), phase);
    this.capture.k = 0;
    this.spin.worldToLocal(this.capture.p.copy(this.lander.position));
    this.capture.q.copy(this.q).invert().multiply(this.lander.quaternion);
    this.vel.set(0, 0, 0);
    this.rate.set(0, 0, this.spinRate);
    latchSound();
    this.say(this.spinTo > SPIN.slow ? "Docked. Latches closed. Slowing the spin." : "Docked. Latches closed.", 4);
    this.spinTo = SPIN.slow; // with the ship latched on, its thrusters bring the station back under control
    this.reel = !this.cockpit && !STILL;
    this.jolt = 1;
    this.docked = true;
    this.startWide(2.4); // a moment on the latches first
    this.vapour();
    award("dock");
  }

  /** A spray of sparks where the nose meets the collar, flung out across its face. */
  private strikeSparks(at: THREE.Vector3, q: THREE.Quaternion, n: THREE.Vector3, count: number) {
    const nose = this.v[10].set(0, 0, -NOSE).applyQuaternion(q).add(at);
    for (let i = Math.floor(count + Math.random()); i > 0; i--) {
      const v = this.v[11].randomDirection(), fast = 0.04 + 0.12 * Math.random() ** 2;
      v.addScaledVector(n, -v.dot(n) * 0.7 + 0.25).normalize().multiplyScalar(fast); // mostly across the collar's face, some back out
      this.sparks.emit({ pos: nose, vel: v, life: 0.25 + Math.random() * 0.9, size0: 0.0016 + Math.random() * 0.0018, size1: 0.0004, alpha: 1, c0: SPARK_HOT, c1: SPARK_COOL, drag: 1.2 });
    }
  }

  /** The breath of vapour as the collar seals, or opens. */
  private vapour() {
    const r = this.v[4], v = this.v[6];
    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2, sp = 0.01 + Math.random() * 0.03;
      r.set(Math.cos(a), Math.sin(a), 0).applyQuaternion(this.q);
      v.copy(r).multiplyScalar(sp).addScaledVector(this.v[7].set(0, 0, 1).applyQuaternion(this.q), (Math.random() - 0.3) * 0.02);
      this.smoke.emit({ pos: this.spin.localToWorld(this.v[5].set(0, 0, PORT_Z)).addScaledVector(r, 0.003), vel: v, life: 0.7 + Math.random() * 1.1, size0: 0.003, size1: 0.022 + Math.random() * 0.025, alpha: 0.1, c0: VAPOUR, c1: VAPOUR, drag: 1.6 });
    }
  }

  undock() {
    if (this.state !== "docked") return;
    this.music = this.wide.on = this.docked = false;
    this.state = "leave";
    this.depart.t = this.depart.roll = 0;
    this.depart.q.copy(this.lander.quaternion);
    if (STILL) return this.endLeave();
    this.intro.k = 1;
    this.wide.k = this.wide.turned = 0;
    this.hudAt = 0;
    this.keys.clear(); // a key pressed from now on cuts the film short
    this.drag = null;
    this.say("Releasing the latches.", FREE + 0.2);
  }

  /** Undocking is flown for you and filmed, like the lift-off: back off the collar, swing round, burn away. */
  private depart = { t: 0, roll: 0, q: new THREE.Quaternion() };

  /** You have the ship, at the end of the film or wherever it was cut short. */
  private endLeave() {
    const t = this.depart.t;
    this.vel.copy(this.port().n).multiplyScalar(Math.min(0.4, Math.max(0.02, (back(t) - back(t - 0.02)) / 0.02)));
    this.state = "free";
    if (t < AWAY[1]) this.say("Undocked.", 3);
    this.takeOver();
  }

  private endDeparture() {
    this.state === "launch" ? this.endLaunch() : this.endLeave();
  }

  /** A departure film is over: the title goes, and the view is the ship's own again. */
  private takeOver() {
    this.onLeave("", "");
    if (!this.active) return;
    this.seat = STILL ? this.seat : +this.cockpit;
    this.placeCamera(1);
    this.hudAt = 0;
  }

  private land(b: Body, n: THREE.Vector3) {
    // stand on the skids: up along the surface normal, nose kept along the way you were heading
    const fwd = this.v[2].set(0, 0, -1).applyQuaternion(this.lander.quaternion);
    fwd.addScaledVector(n, -fwd.dot(n));
    if (fwd.lengthSq() < 1e-6) fwd.set(1, 0, 0).addScaledVector(n, -n.x);
    fwd.normalize();
    const back = fwd.clone().negate(), right = new THREE.Vector3().crossVectors(n, back);
    const bv = this.bodyVel.get(b.i);
    const impact = this.v[3].copy(this.vel).sub(bv ?? this.v[4].set(0, 0, 0)).length() / LAND_SPEED;
    // settle onto the pads: ease upright over a moment while the shock pistons take the weight
    this.touch.t = 0;
    this.touch.q0.copy(this.lander.quaternion);
    this.touch.q1.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, n, back));
    this.touch.alt0 = this.lander.position.distanceTo(b.pos) - b.r;
    this.touch.impact = Math.min(1, Math.max(0.2, impact));
    this.state = "landed";
    this.landing = false;
    this.ground = { i: b.i, n: n.clone() };
    this.vel.set(0, 0, 0);
    this.puff(this.v[3].copy(b.pos).addScaledVector(n, b.r), n, b.color, 0.03 + 0.04 * this.touch.impact, 1.6);
    this.rate.set(0, 0, 0);
    bumpSound(impact * LAND_SPEED * M);
    this.say(`Touchdown on ${b.name}.`, 4, "Touchdown.");
    this.tour = STILL ? -1 : 0;
    this.onLand(b.i, true);
    if (STILL) for (const n of [1, 2, 3]) this.onShot(b.i, n); // no film: all of it at once
    award("touchdown");
    if (impact * LAND_SPEED * M < 5) award("feather");
    if (landedOn(b.name, this.bodies.map((x) => x.name))) award("tour");
  }

  liftOff() {
    if (this.state !== "landed" || !this.ground) return;
    const b = this.bodies.find((x) => x.i === this.ground!.i);
    if (b) this.puff(this.v[3].copy(b.pos).addScaledVector(this.ground.n, b.r), this.ground.n, b.color, 0.06, 1.4);
    this.onLand(-1);
    this.tour = -1;
    const g = this.launch;
    g.t = 0;
    g.q.copy(this.lander.quaternion);
    g.n.copy(this.ground.n);
    g.fwd.set(0, 0, -1).applyQuaternion(g.q);
    this.state = "launch";
    this.keys.clear(); // a key pressed from now on cuts the film short
    this.drag = null;
    this.say("Ignition.", 1.3);
    if (STILL) this.endLaunch();
  }

  /** The lift-off is flown for you and filmed. The path is worked out from the time alone, so the cameras can wait for the ship. */
  private launch = { t: 0, q: new THREE.Quaternion(), n: new THREE.Vector3(), fwd: new THREE.Vector3() };
  private pathAt(t: number, out: THREE.Vector3) {
    const b = this.bodies.find((x) => x.i === this.ground!.i)!, h = climb(t - UP);
    return out.copy(b.pos).addScaledVector(this.launch.n, b.r + GEAR + h).addScaledVector(this.launch.fwd, 1.1 * h);
  }

  /** You have the ship, climbing: at the end of the film, or wherever it was cut short. */
  private endLaunch() {
    const g = this.launch, bv = this.bodyVel.get(this.ground!.i), t = g.t - UP, v = Math.min(0.35, Math.max(0.12, (2.6 * climb(t)) / Math.max(t, 0.1)));
    this.vel.copy(g.n).multiplyScalar(v);
    if (t > 1) this.vel.addScaledVector(g.fwd, 1.1 * v);
    if (bv) this.vel.add(bv);
    this.ignite = t > 4 ? 0 : 1.4;
    this.state = "free";
    this.ground = null;
    if (g.t < RISE[1]) this.say("Lift-off.");
    this.takeOver();
  }

  update(dt: number) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    if (this.state === "scene") this.spinRate = SPIN.fast * this.strike.spun;
    else this.spinRate += (this.spinTo - this.spinRate) * (1 - Math.exp(-dt / 2.5));
    this.spin.rotation.z += this.spinRate * dt;
    this.spin.updateMatrixWorld(true);
    const blink = this.time % 1.4 < 0.08;
    this.strobes.forEach((s) => (s.visible = blink));
    this.run(this.time, dt);
    // planet velocities: a landed lander rides with its planet, and lift-off keeps that speed
    for (const b of this.bodies) {
      let prev = this.bodyPrev.get(b.i), bv = this.bodyVel.get(b.i);
      if (!prev) this.bodyPrev.set(b.i, (prev = b.pos.clone()));
      if (!bv) this.bodyVel.set(b.i, (bv = new THREE.Vector3()));
      if (dt > 0) bv.copy(b.pos).sub(prev).divideScalar(dt);
      prev.copy(b.pos);
    }
    const { p: portP, n: portN } = this.port();
    const Ld = this.lander, q = Ld.quaternion;
    if (this.active || !this.ready) this.showLight.intensity = 0;
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0);
    let thrust = 0, att = 0;

    // near the station for the first time: the strike. The auto-dock moves fast, so it waits less
    if (!this.struck && this.active && this.intro.k >= 1 && (this.state === "free" || this.state === "auto") && Ld.position.distanceTo(portP) < STRIKE_RANGE
      && (this.lull += dt) > (this.state === "auto" ? 0 : 1.5)) this.startScene();

    if (this.state === "auto" && (this.keys.size || this.thrustHeld)) {
      if (this.filming) this.glide();
      this.state = "free"; // any control input takes the stick back
      this.vel.copy(Ld.position).sub(this.prev).divideScalar(Math.max(dt, 1e-3));
      this.say("Manual control.");
    }
    if (this.landing && (this.keys.size || this.drag || this.thrustHeld)) (this.landing = false), this.say("Manual control.");
    const carrier = this.ground ? this.bodyVel.get(this.ground.i) : null;
    if (this.state !== "free") {
      carrier ? this.frame.copy(carrier) : this.frame.set(0, 0, 0);
      this.carry.i = this.ground?.i ?? -1;
      this.carry.k = carrier ? 1 : 0;
      this.carry.rest.set(0, 0, 0);
    }
    if (this.state === "landed" && this.active && (k("KeyW", "KeyR") || this.thrustHeld)) this.liftOff();
    else if (this.departing && ((this.state === "launch" ? this.launch.t > RISE[2] : this.depart.t > AWAY[2]) || this.keys.size || this.drag)) this.endDeparture();

    if (this.state === "scene") {
      this.vel.multiplyScalar(Math.exp(-0.9 * dt)); // coasting to a stop, engines off
      Ld.position.addScaledVector(this.vel, dt);
      this.rate.set(0, 0, 0);
    } else if (this.state === "launch") {
      const g = this.launch, was = g.t, t = (g.t += dt) - UP;
      this.pathAt(g.t, Ld.position);
      if (t < 0 && g.t > 0.4) Ld.position.addScaledVector(g.n, 0.00025 * Math.sin(this.time * 61) * Math.sin(this.time * 23)); // straining at the skids
      q.copy(g.q).multiply(this.qd.setFromAxisAngle(this.v[2].set(1, 0, 0), 0.8 * ease(Math.min(1, Math.max(0, t - 0.4) / 3.4)))); // nose up into the climb
      thrust = g.t < 0.4 ? 0 : t < 1.2 ? 0.4 : t < 3.4 ? 1 : 1.6;
      if (t > PASS && was - UP <= PASS) this.jolt = 0.6; // the ship goes by
      if (g.t > RISE[1] + 0.6 && was <= RISE[1] + 0.6) this.onLeave("Lift-off", `Leaving ${this.bodies.find((x) => x.i === this.ground!.i)!.name}`);
      for (const s of RISE) if (g.t >= s && was < s) this.hudAt = 0;
    } else if (this.state === "leave") {
      const g = this.depart, was = g.t, t = (g.t += dt), past = (s: number) => t >= s && was < s;
      if (past(FREE)) latchSound(), (this.jolt = 0.8), this.vapour(), this.say("Clear of the port.", 2.6);
      this.rate.z = this.spinRate * (1 - ease(Math.min(1, Math.max(0, t - 2) / 2))); // it leaves turning with the station, then steadies
      g.roll += this.rate.z * dt;
      const swing = Math.min(1, Math.max(0, t - 2.9) / 1.9);
      q.copy(g.q).multiply(this.qd.setFromAxisAngle(this.v[2].set(0, 0, 1), g.roll)).multiply(this.qd.setFromAxisAngle(this.v[2].set(0, 1, 0), Math.PI * ease(swing)));
      Ld.position.copy(portP).addScaledVector(portN, NOSE + back(t));
      thrust = t < FREE + 4.1 ? 0 : t < FREE + 4.8 ? 1 : 1.6;
      const jets = t > FREE && t < FREE + 1 ? 2 : swing > 0.02 && swing < 0.3 ? 1 : swing > 0.7 && swing < 0.98 ? -1 : 0; // both sides to back off, one to start the turn, the other to stop it
      att = jets ? 0.6 : 0;
      for (const s of [1, -1]) if (jets === 2 || jets === s) for (let i = Math.floor(90 * dt + Math.random()); i > 0; i--) {
        const v = this.v[2].set(s * (jets === 2 ? 0.05 : 0.09), (Math.random() - 0.5) * 0.02, jets === 2 ? -0.08 : 0).applyQuaternion(q);
        this.smoke.emit({ pos: this.v[3].set(s * 0.006, 0, -0.42 * L).applyQuaternion(q).add(Ld.position), vel: v, life: 0.35 + Math.random() * 0.3, size0: 0.002, size1: 0.014, alpha: 0.16, c0: VAPOUR, c1: VAPOUR, drag: 2 });
      }
      if (past(AWAY[1] + 0.6)) this.onLeave("Undocked", "Leaving the ring station");
      for (const s of AWAY) if (past(s)) this.hudAt = 0;
    } else if (this.state === "docked") {
      this.rate.z = this.spinRate;
      this.spin.getWorldQuaternion(this.q);
      q.copy(this.q).multiply(this.dockQ);
      Ld.position.copy(portP).addScaledVector(this.v[2].set(0, 0, -1).applyQuaternion(q), -NOSE);
      if (this.capture.k < 1) {
        this.capture.k = Math.min(1, this.capture.k + dt / 0.5);
        const c = ease(this.capture.k);
        Ld.position.lerpVectors(this.spin.localToWorld(this.v[3].copy(this.capture.p)), Ld.position, c);
        const docked = this.qt.copy(q);
        q.slerpQuaternions(this.qd.copy(this.q).multiply(this.capture.q), docked, c);
      }
    } else if (this.state === "landed" && this.ground) {
      const b = this.bodies.find((x) => x.i === this.ground!.i);
      let alt = GEAR;
      if (this.touch.t < 1) {
        const t = (this.touch.t = Math.min(1, this.touch.t + dt / 0.9));
        q.slerpQuaternions(this.touch.q0, this.touch.q1, ease(t));
        alt = this.touch.alt0 + (GEAR - this.touch.alt0) * Math.min(1, t * 3) - GEAR * 0.25 * this.touch.impact * Math.sin(Math.PI * t);
      }
      this.comp = Math.max(0, GEAR - alt) / L; // how far the pistons are pushed in, in model units
      if (b) Ld.position.copy(b.pos).addScaledVector(this.ground.n, b.r + alt);
    } else if (!this.active && this.ready) {
      // waiting in the foreground of the Arrival view: low in the middle of the screen, nose into the system
      const cam = this.camera;
      cam.updateMatrixWorld();
      Ld.position.set(0, -0.4, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(0.1).add(cam.position);
      Ld.position.addScaledVector(this.v[3].set(0, 1, 0).applyQuaternion(cam.quaternion), Math.sin(this.time * 1.3) * 0.0005); // a slow bob
      // straight, wings flat, nose tilted up toward the system as if about to climb away
      q.copy(cam.quaternion).multiply(this.qd.setFromEuler(this.e.set(0.28, 0, 0)));
      this.prev.copy(Ld.position);
      this.showLight.position.copy(cam.position).addScaledVector(this.v[3].set(0.6, -0.4, 0.3).applyQuaternion(cam.quaternion), 0.15); // from the front-below, where the belly now faces
      this.showLight.target.position.copy(Ld.position);
      this.showLight.intensity = 1.6;
    } else if (!this.active) {
      this.showLight.intensity = 0;
      // adrift while nobody flies: it stays where it was left
    } else if (this.state === "auto") {
      const a = this.auto;
      a.t += dt;
      this.spin.getWorldQuaternion(this.q); // nose in, turning with the station
      const A = a.a, stand = 0.35;
      if (a.t < A) {
        const s = ease(a.t / A);
        Ld.position.lerpVectors(a.p0, this.v[2].copy(portP).addScaledVector(portN, stand + NOSE), s);
        if (A > 10) {
          // a long run is flown nose first; it turns in to dock once the view has cut to the station
          const k = a.t / A;
          this.qd.setFromRotationMatrix(this.m4.lookAt(a.p0, this.v[2], this.v[3].set(0, 1, 0).applyQuaternion(a.q0)));
          q.slerpQuaternions(a.q0, this.qd, ease(Math.min(1, k / 0.18)));
          if (k > 0.64) q.slerp(this.q, ease((k - 0.64) / 0.36));
        } else q.slerpQuaternions(a.q0, this.q, s);
        this.rate.z = this.spinRate * s;
        if (a.t < 0.1 && performance.now() > this.noteUntil) this.say("Auto-dock: lining up and matching spin. Any key takes the controls.", Math.min(6, A));
        thrust = a.a > 10 && a.t > A * 0.12 && a.t < A * 0.5 ? 1.6 : 0.6; // a long way off it burns hard for the first half
        att = 0.5 * Math.sin(Math.PI * Math.min(1, a.t / A));
      } else {
        // the last stretch is a fight: the spinning ring throws the ship off the axis, the first try glances off the collar, the second holds
        const u = a.t - A, was = u - dt, past = (s: number) => u >= s && was < s, e = sway(u);
        const side = this.v[3].set(0, 1, 0).cross(portN).normalize(), lift = this.v[4].crossVectors(portN, side);
        const kick = u > DOCK[0] && !STILL ? (1 - Math.exp(-(u - DOCK[0]) * 25)) * Math.exp(-(u - DOCK[0]) * 2.5) : 0; // knocked sideways by the collar, dying away
        a.cp.copy(portP).addScaledVector(portN, NOSE + reach(u));
        a.cq.copy(this.q);
        Ld.position.copy(a.cp)
          .addScaledVector(side, e * (0.012 + 0.008 * Math.sin(u * 1.9) + 0.002 * Math.sin(u * 11)) + 0.02 * kick)
          .addScaledVector(lift, e * (0.007 * Math.sin(u * 2.6 + 1) + 0.0015 * Math.sin(u * 13 + 2)) - 0.01 * kick);
        q.copy(this.q).multiply(this.qd.setFromEuler(this.e.set(e * 0.1 * Math.sin(u * 2.2) - 0.25 * kick, e * 0.12 * Math.sin(u * 1.7 + 0.5) + 0.5 * kick, e * 0.35 * Math.sin(u * 1.3 + 2) + 0.7 * kick)));
        if (past(0)) this.say("Spin matched. Closing in.", DOCK[0]);
        if (!STILL && past(DOCK[0])) (this.jolt = 3), bumpSound(250), this.vapour(), this.strikeSparks(Ld.position, q, portN, 260), this.say("Off the axis. Backing off.", DOCK[1] - DOCK[0]);
        else if (!STILL && u > DOCK[0] && u < DOCK[0] + 0.4) this.strikeSparks(Ld.position, q, portN, dt * 500); // still scraping as it tears away
        if (past(DOCK[1])) this.say("Second approach. Holding the axis.", DOCK[2] - DOCK[1]);
        if (u >= DOCK[2]) this.dock();
        thrust = u > DOCK[0] && u < DOCK[1] ? 0.6 : 0.15;
        att = e * (0.4 + 0.4 * Math.abs(Math.sin(u * 3))); // the attitude jets working against it
        if (Math.random() < dt * 10 * e) { // a burst from one side to push back onto the axis, felt in the frame
          const s = Math.random() < 0.5 ? 1 : -1;
          this.jolt = Math.max(this.jolt, 0.15);
          for (let i = 0; i < 6; i++) this.smoke.emit({ pos: this.v[8].set(s * 0.006, 0, -0.42 * L).applyQuaternion(q).add(Ld.position), vel: this.v[9].set(s * 0.09, (Math.random() - 0.5) * 0.02, 0).applyQuaternion(q), life: 0.3 + Math.random() * 0.25, size0: 0.002, size1: 0.012, alpha: 0.16, c0: VAPOUR, c1: VAPOUR, drag: 2 });
        }
      }
    } else {
      // fine control near the port or the ground, full power in open space
      const toPort = Ld.position.distanceTo(portP);
      const fine = toPort < 0.8 || (this.near?.alt ?? 9) < 0.25 ? 0.25 : 1;
      const facing = -this.v[3].set(0, 0, -1).applyQuaternion(q).dot(portN); // 1 when the nose points into the port
      this.lined = toPort < ASSIST_RANGE && facing > 0.6;
      this.assisting = this.assist && this.lined;
      // open space: Shift cruises (the system is wide); near a planet, the star or the station it is an ordinary boost
      const clear = 3 + this.v[8].copy(this.vel).sub(this.frame).length() * 1.2; // the faster you go, the earlier the computer starts slowing you
      const open = (this.near?.alt ?? 99) > clear && toPort > clear && Ld.position.length() - this.starR > clear + this.starR * 2;
      const push = this.fuel > 0 ? fine : RESERVE; // the reserve has no fine setting: it must still lift you off the biggest planet
      const boost = (k("ShiftLeft", "ShiftRight") || (open && this.thrustHeld)) && this.fuel > 0 ? (open ? BOOST * 6 : BOOST) : 1; // the Thrust button cruises by itself: a phone has no Shift
      const fwd = k("KeyW") + (this.thrustHeld ? 1 : 0) - k("KeyS");
      const th = this.v[2].set(k("KeyD") - k("KeyA"), k("KeyR") - k("KeyF"), -fwd).applyQuaternion(q);
      this.vel.addScaledVector(th, ACC * push * boost * dt);
      this.drain(Math.abs(fwd) * fine, (k("KeyA", "KeyD") + k("KeyR", "KeyF")) * fine, boost > 1, dt);
      // gravity: every planet pulls, the near ones hard enough to matter
      this.pull = 0;
      for (const b of this.bodies) {
        const d = this.v[3].copy(b.pos).sub(Ld.position), d2 = d.lengthSq();
        const a = (GRAV * b.r ** 3) / d2;
        this.vel.addScaledVector(d.divideScalar(Math.sqrt(d2)), a * dt);
        this.pull = Math.max(this.pull, a);
      }
      // the star: much denser than a planet. The docking assist fires thrusters to cancel it, so the
      // port holds still relative to you while you line up.
      const sd2 = Ld.position.lengthSq();
      this.starPull = (STAR_GRAV * this.starR ** 3) / sd2;
      if (!this.assisting) this.vel.addScaledVector(this.v[3].copy(Ld.position).divideScalar(-Math.sqrt(sd2)), this.starPull * dt);
      if (this.starPull > ACC * push && performance.now() > this.noteUntil) this.say(`The star's pull is stronger than your thrust: ${this.fuel > 0 && KEYS ? "boost out with Shift" : "use Auto-dock"}.`, 2);
      // near a planet "standing still" means still above its ground: the ship is carried along on the planet's orbit
      const nb = this.near, bv = nb && this.bodyVel.get(nb.b.i);
      const was = this.v[8].copy(this.frame), c = this.carry;
      if (nb && nb.b.i !== c.i) (c.i = nb.b.i), (c.k = 0), c.rest.copy(this.frame);
      const hold = !nb ? 0 : this.landing ? 1 : 1 - THREE.MathUtils.smoothstep(nb.alt, LAND_RANGE * 0.4, LAND_RANGE);
      c.k += (hold - c.k) * (1 - Math.exp(-2 * dt)); // only the share is eased: the planet's own velocity must not lag, the inner ones turn fast
      this.frame.copy(c.rest.multiplyScalar(Math.exp(-2 * dt)));
      if (bv) this.frame.addScaledVector(bv, c.k);
      this.vel.sub(was); // what is left is your own flying, over the ground
      // flight assist; Space brakes hard; coming in fast from a cruise, the computer bleeds speed off on approach
      const approach = !open && this.vel.length() > 1.5 ? 1.5 : 0;
      this.vel.multiplyScalar(Math.exp(-(k("Space") ? 3 : 0.35 + approach) * dt));
      if (nb && !this.assisting && (this.landing || (this.assist && nb.alt < LAND_RANGE))) {
        // landing assist: however hard you dive, the last metres are slow; close to the ground it also stops the slide
        const up = this.v[8].copy(Ld.position).sub(nb.b.pos).normalize(), max = sink(nb.alt);
        if (this.landing) this.vel.lerp(this.v[9].copy(up).multiplyScalar(-Math.min(6, max)), 1 - Math.exp(-3 * dt));
        else {
          const rise = this.vel.dot(up);
          if (rise < -max) this.vel.addScaledVector(up, (-max - rise) * (1 - Math.exp(-12 * dt)));
          // hands off near the ground: straight down, gently, even where the planet's own pull is faint
          if (nb.alt < 0.6 && this.ignite <= 0 && !fwd && !k("KeyA", "KeyD", "KeyR", "KeyF", "Space")) this.vel.lerp(this.v[9].copy(up).multiplyScalar(-max), 1 - Math.exp(-2.5 * dt));
        }
      }
      this.vel.add(this.frame);
      const turn = TURN * (fine < 1 ? 0.5 : 1);
      const tp = (k("ArrowUp") - k("ArrowDown")) * turn + (this.drag?.y ?? 0) * turn;
      const ty = (k("ArrowLeft") - k("ArrowRight")) * turn + (this.drag?.x ?? 0) * turn;
      const f = 1 - Math.exp(-5 * dt);
      this.rate.x += (tp - this.rate.x) * f;
      this.rate.y += (ty - this.rate.y) * f;
      // roll follows the keys and settles back when they are released: to zero in open space,
      // to the station's spin on a docking approach
      const rollRef = this.assisting ? this.spinRate : 0;
      this.rate.z += (rollRef + (k("KeyQ") - k("KeyE")) * ROLL * (fine < 1 ? 0.5 : 1) - this.rate.z) * (1 - Math.exp(-3 * dt));
      q.multiply(this.qd.setFromEuler(this.e.set(this.rate.x * dt, this.rate.y * dt, this.rate.z * dt))).normalize();
      if (this.assisting && !tp && !ty) {
        // hold the nose on the port's axis, turning with the station; you fly the line-up and the closing speed
        const phase = this.rollPhase(q); // also leaves the station's turning frame in this.q
        this.qd.setFromAxisAngle(this.v[3].set(0, 0, 1), phase).premultiply(this.q);
        q.slerp(this.qd, 1 - Math.exp(-1.5 * dt));
      }
      if (!this.assisting && !tp && !ty && this.near && this.near.alt < (this.landing ? 4 : this.assist ? 0.6 : 0.15)) {
        // landing computer: near the ground, ease the belly toward the surface, keeping the heading
        const n = this.v[3].copy(Ld.position).sub(this.near.b.pos).normalize();
        const up = this.v[4].set(0, 1, 0).applyQuaternion(q);
        q.premultiply(this.qd.setFromUnitVectors(up, n).slerp(this.qt.identity(), Math.exp(-2 * dt))).normalize();
      }
      if (this.assisting) {
        // line-up help: unless you are sliding yourself, drift back onto the port's axis; and keep the closing
        // speed docking-safe however hard you thrust (fast far out, ~4 m/s at the collar)
        const nose = this.v[8].set(0, 0, -1).applyQuaternion(q).multiplyScalar(NOSE).add(Ld.position).sub(portP);
        const ahead = nose.dot(portN), off = nose.addScaledVector(portN, -ahead);
        let vIn = this.vel.dot(portN);
        const vSide = this.v[9].copy(this.vel).addScaledVector(portN, -vIn);
        if (!k("KeyA", "KeyD", "KeyR", "KeyF")) vSide.lerp(off.multiplyScalar(-0.9), 1 - Math.exp(-2.5 * dt));
        const cap = 0.008 + Math.max(0, ahead) * 0.06;
        if (-vIn > cap) vIn += (-cap - vIn) * (1 - Math.exp(-4 * dt));
        this.vel.copy(vSide).addScaledVector(portN, vIn);
      }
      Ld.position.addScaledVector(this.vel, dt);
      thrust = Math.abs(fwd) * boost * push;
      // engine wash raises dust when hovering low
      if (thrust && this.near && this.near.alt < 0.07 && this.time - this.dustAt > 0.12) {
        this.dustAt = this.time;
        const n = this.v[3].copy(Ld.position).sub(this.near.b.pos).normalize();
        this.puff(this.v[4].copy(this.near.b.pos).addScaledVector(n, this.near.b.r), n, this.near.b.color, 0.025, 0.9);
      }
      att = Math.min(1, k("KeyA", "KeyD", "KeyR", "KeyF") + k("KeyQ", "KeyE") + Math.min(1, Math.abs(tp) + Math.abs(ty)) * 0.6);
      this.contact(portP, portN);
      if (this.state === "free") this.collide();
      if (this.state === "free") this.hitRocks();
    }

    if (this.state === "auto") this.drain(Math.min(1, thrust), 0, false, dt); // on an empty tank it still flies, on the reserve
    if (this.state === "docked" && this.active && this.fuel < 1) {
      this.fuel = refuel(this.fuel, dt);
      if (this.fuel >= 1) (tank.endless = true), this.say("Tank full. No fuel limits from here on.", 5);
    }
    this.nearest();
    const speed = this.going.copy(Ld.position).sub(this.prev).divideScalar(Math.max(dt, 1e-3)).sub(this.frame).length(); // over the ground, when near a planet
    this.prev.copy(Ld.position);
    this.burn(dt, thrust);
    this.animateGear(dt);
    this.animatePuffs(dt);
    if (this.ignite > 0) {
      this.ignite -= dt;
      this.vel.addScaledVector(this.v[3].set(0, 1, 0).applyQuaternion(q), ACC * 0.6 * dt); // the burn carries you clear
    }
    const lift = this.state === "launch" ? (this.launch.t > 0.4 ? 3.5 : 0) : this.state === "free" ? Math.max(k("KeyR"), this.landing ? 0.7 : 0, this.ignite > 0 ? 1.5 : 0) : 0;
    this.exhaust(dt, this.state === "docked" ? 0 : thrust, lift);
    this.strike.update(dt, this.state === "scene", this.pxPerUnit());
    if (!this.active) return this.placeLabel();
    this.sound?.set(Math.min(1, thrust / 2), att);
    // the docking music starts once you close in on the port (not while backing out of it) and holds until you undock, leave, or fly off
    const flyingOff = this.state !== "auto" && this.state !== "scene" && this.state !== "docked" && Ld.position.distanceTo(portP) > ASSIST_RANGE * 2 && (this.state === "landed" || this.vel.dot(this.v[3].copy(Ld.position).sub(portP)) > 0);
    this.music = this.active && !flyingOff && (this.music || this.strike.hit && !this.struck || this.state === "auto" || (this.state === "free" && this.lined && this.vel.dot(portN) < -0.002));
    dockMusic(this.music);
    if (this.state === "scene") return this.film(dt, portP, portN, speed);
    // into the seat once the camera is back at the ship; out of it just before the wide shot sets off
    const sit = this.cockpit && this.intro.k >= 1 && !(this.wide.on && this.wide.t > -1) && this.wide.k < 0.15;
    const was = this.shot;
    if (was >= 0) this.tour += dt;
    if (this.tour >= TOUR[3] || (was > 0 && (this.keys.size || this.drag))) this.endTour(); // any key: you have the ship again
    if (this.shot !== was) {
      this.hudAt = 0;
      if (this.shot > 0) this.onShot(this.on, this.shot);
    }
    this.seat = this.shot > 0 || this.departing ? 0 : STILL ? +sit : Math.max(0, Math.min(1, this.seat + (sit ? dt : -dt) / 1.1));
    this.lean(dt, thrust);
    const follow = 1 - Math.exp(-(this.lined ? 7 : 3.6) * dt); // the camera trails a turn, so the ship is seen to bank into it; steady at the port
    let lensTo = lens(this.camera.aspect) - 11 * ease(this.closing); // the view tightens as the port comes up
    if (this.filming) {
      this.placeCamera(follow); // keeps running underneath, ready for the cut back
      lensTo = this.shoot(dt, portP, portN);
    } else if (this.shot > 0) {
      this.placeCamera(follow);
      lensTo = this.survey();
    } else if (this.state === "launch") {
      this.placeCamera(follow);
      lensTo = this.riseShot();
    } else if (this.state === "leave") {
      this.placeCamera(follow);
      lensTo = this.leaveShot(portP, portN);
    } else if (this.intro.k < 1) {
      const g = this.intro, cam = this.camera;
      g.k = Math.min(1, g.k + dt / (1.6 + 1.4 * g.bow));
      this.placeCamera(1); // the chase pose for this frame, blended from where the glide began by going round the ship
      const e = ease(g.k), end = this.v[5].copy(cam.position).sub(Ld.position), from = this.v[6].copy(g.p);
      const d = from.length() ** (1 - e) * end.length() ** e * (1 + 0.5 * g.bow * Math.sin(Math.PI * e));
      from.normalize().lerp(end.normalize(), e).addScaledVector(this.v[7].set(0, 1, 0).applyQuaternion(Ld.quaternion), 0.25 * Math.sin(Math.PI * e));
      from.applyAxisAngle(this.v[7], g.bow * 1.5 * Math.sin(Math.PI * e)).setLength(d);
      this.qt.copy(cam.quaternion);
      cam.position.copy(from).add(Ld.position);
      this.qs.setFromRotationMatrix(this.m4.lookAt(cam.position, Ld.position, this.v[7])); // eyes on the ship in between
      cam.quaternion.copy(g.q).slerp(this.qs, ease(Math.min(1, g.k * 2))).slerp(this.qt, ease(Math.max(0, g.k * 2 - 1)));
    } else if (this.wide.on || this.wide.k) this.wideShot(dt, portP, portN);
    else this.placeCamera(follow);
    if (this.docked && this.wide.t > 1) (this.docked = false), this.onDock();
    this.rush(dt, lensTo);
    if (!this.wide.k) { // a soft fill from over the viewer's shoulder, or flying sunward shows only a silhouette
      this.showLight.position.copy(this.camera.position).addScaledVector(this.v[3].set(-0.5, 1, 0.4).applyQuaternion(this.camera.quaternion), 0.15);
      this.showLight.target.position.copy(this.state === "leave" && this.depart.t > AWAY[1] ? portP : Ld.position);
      this.showLight.intensity = 1.3 * (1 - this.seat);
    }
    this.deck.root.visible = this.seated;
    const free = this.state === "free"; // otherwise the station or the ground is moving you, not the stick
    const drift = this.v[10].copy(this.vel).multiplyScalar(free ? M : 0).applyQuaternion(this.qt.copy(q).invert());
    this.deck.fade(Math.max(0, (this.seat - 0.6) / 0.4));
    if (this.seated) this.deck.pose(this.camera, lens(this.camera.aspect), thrust, free ? this.rate : this.v[11].set(0, 0, 0), drift, this.head, this.gaze, this.v[9].copy(Ld.position).normalize().negate(), this.dayC.copy(this.daylight).multiplyScalar(this.inSun()));
    this.drawHud(portP, portN, speed, thrust);
  }

  /** The asteroid strike, as a film scene. The ship coasts; keys do nothing but C (or the button) to skip. */
  private startScene() {
    if (STILL) { // reduced motion: no scene, only what it leaves behind
      this.strike.finish();
      this.struck = true;
      this.spinTo = SPIN.fast;
      strikeSound();
      return this.say("An asteroid has struck the station. It is spinning.", 5);
    }
    if (this.state === "auto") this.vel.copy(this.lander.position).sub(this.prev).multiplyScalar(60);
    this.vel.clampLength(0, 1.5);
    this.state = "scene";
    this.keys.clear();
    this.drag = null;
    this.thrustHeld = this.assisting = this.lined = false;
    // the first shot starts from where the camera is, measured from the ship so it doesn't lag behind
    if (this.seat || this.reel) this.placeCamera(1);
    this.reel = false;
    this.intro.p.copy(this.camera.position).sub(this.lander.position);
    this.intro.q.copy(this.camera.quaternion);
    this.seat = 0;
    this.hudAt = 0;
  }
  /** On the port's axis, a little low, nose to the hub: where the scene leaves you. */
  private toMark(portP: THREE.Vector3, portN: THREE.Vector3) {
    const Ld = this.lander;
    Ld.position.copy(portP).addScaledVector(portN, 6.5).addScaledVector(this.v[3].set(0, 1, 0).cross(portN).normalize(), 0.5).addScaledVector(this.v[4].set(0, 1, 0), -0.35);
    Ld.quaternion.setFromRotationMatrix(this.m4.lookAt(Ld.position, portP, this.v[4]));
    this.prev.copy(Ld.position);
    this.vel.set(0, 0, 0);
  }
  private endScene() {
    const { p, n } = this.port();
    this.strike.finish();
    this.toMark(p, n);
    this.struck = true;
    this.spinRate = this.spinTo = SPIN.fast;
    this.state = "free";
    this.chaseQ.copy(this.lander.quaternion).multiply(TILT);
    this.lander.add(this.fire);
    this.fire.position.copy(this.firePos);
    this.fire.distance = 0.12;
    this.fire.color.set(0x7db4ff);
    if (this.opening) this.lander.position.copy(this.opening.real), this.lander.quaternion.copy(this.opening.q);
    this.opening = null;
    this.camera.fov = lens(this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.hudAt = 0;
    this.keys.clear(); // a key pressed during the scene doesn't take the stick from the auto-dock
    this.startAuto(); // any control takes the stick
    this.say("The station is spinning. Auto-dock: matching it. Any key takes the controls.", 7);
  }
  private firePos = new THREE.Vector3();
  private film(dt: number, portP: THREE.Vector3, portN: THREE.Vector3, speed: number) {
    const s = this.strike, cam = this.camera, Ld = this.lander, t = s.t;
    if (s.t >= SCENE) return this.endScene();
    if (s.hit && !this.boomed) (this.boomed = true), strikeSound();
    if (s.away) {
      if (this.fire.parent !== this.group) {
        this.firePos.copy(this.fire.position);
        this.group.add(this.fire); // lent to the blast: a new light would make every surface compile again
        this.fire.distance = 9;
        this.toMark(portP, portN); // unseen, between shots
      }
      s.shot(cam);
    } else if (t < OPEN) {
      // the opening: far enough out to hold the ship, the whole station and the rock coming in, all in one frame
      const o = (this.opening ??= this.stageOpening()), up = this.v[7].set(0, 1, 0);
      Ld.position.copy(o.s).addScaledVector(this.v[6].copy(HOME).sub(o.s).normalize(), 0.12 * t); // easing in towards the port
      Ld.quaternion.setFromRotationMatrix(this.m4.lookAt(Ld.position, HOME, up));
      cam.position.copy(Ld.position).addScaledVector(o.w, 0.2 - 0.02 * (t / OPEN)).addScaledVector(up, 0.05).addScaledVector(o.side, 0.06);
      cam.fov = 55;
      cam.up.copy(up);
      cam.lookAt(this.v[5].copy(cam.position).add(o.look));
      cam.updateProjectionMatrix();
    } else if (t < 5) {
      // calm: from the ship's own view, drift round until it has the still station ahead of it
      if (this.opening) { // back to where the ship really is
        Ld.position.copy(this.opening.real);
        Ld.quaternion.copy(this.opening.q);
        this.opening = null;
        cam.fov = lens(cam.aspect);
        cam.updateProjectionMatrix();
      }
      const e = ease(Math.min(1, (t - OPEN) / (5 - OPEN))), to = this.v[5].copy(portP).sub(Ld.position).normalize();
      const at = this.v[6].copy(to).multiplyScalar(-0.2 + 0.012 * t).addScaledVector(this.v[7].set(0, 1, 0), 0.045);
      cam.position.copy(this.intro.p).lerp(at, e).add(Ld.position);
      this.qt.setFromRotationMatrix(this.m4.lookAt(cam.position, this.v[7].copy(HOME), this.v[8].set(0, 1, 0)));
      cam.quaternion.copy(this.intro.q).slerp(this.qt, e);
    } else {
      // back with the ship, settling into the ordinary view
      const k = 1 - ease(s.home);
      this.chaseQ.copy(Ld.quaternion).multiply(TILT);
      this.placeCamera(1);
      cam.position.addScaledVector(this.v[5].set(-1, 0.1, 0.6).applyQuaternion(Ld.quaternion), 0.06 * k);
      this.qt.setFromRotationMatrix(this.m4.lookAt(cam.position, this.v[7].copy(HOME), this.v[8].set(0, 1, 0)));
      cam.quaternion.slerp(this.qt, k * 0.4);
      cam.fov = lens(cam.aspect) - 8 * k;
      cam.updateProjectionMatrix();
    }
    const b = s.blast(this.fire.position), sh = 0.001 * cam.fov * s.shake, w = this.time; // by the lens: the same on screen in every shot
    if (s.away) (this.fire.color.set(0xffb070), (this.fire.intensity = 26 * b));
    else if (this.fire.parent === this.group) this.fire.intensity = 0;
    if (sh > 1e-4) cam.quaternion.multiply(this.qd.setFromEuler(this.e.set(sh * Math.sin(w * 51) * Math.sin(w * 13), sh * Math.sin(w * 43 + 1), sh * 0.7 * Math.sin(w * 37 + 2))));
    // a soft light from beside the camera, or the shaded side is lost against the sky; low from the side for the rock, so its craters throw shade
    const rocky = s.falling;
    this.showLight.position.copy(cam.position).addScaledVector((rocky ? this.v[3].set(1.5, 1.6, 0.5) : this.v[3].set(-0.5, 1, 0.4)).applyQuaternion(cam.quaternion), 3);
    this.showLight.target.position.copy(rocky ? cam.position : s.away ? HOME : Ld.position);
    this.showLight.intensity = s.away ? s.fill : 0.6;
    this.dust.lines.visible = false;
    this.deck.root.visible = false;
    this.drawHud(portP, portN, speed, 0);
  }
  private boomed = false;
  private glanced = false; // the manual approach's first good contact glances off; the next one latches
  private scrape = 0; // seconds of sparks left as the nose tears off the collar
  private opening: { s: THREE.Vector3; w: THREE.Vector3; side: THREE.Vector3; look: THREE.Vector3; real: THREE.Vector3; q: THREE.Quaternion } | null = null;

  /** Stages the opening shot: the ship on the far side of the station from the rock, nose to the hub, so that from just
   * behind its shoulder the station and the rock coming in are both ahead of it. From where the ship really is they can lie
   * on opposite sides, and a camera far enough out to hold all three makes the ship a speck. */
  private stageOpening() {
    const Ld = this.lander, up = this.v[7].set(0, 1, 0), rock = this.strike.rockAt(0.8, new THREE.Vector3());
    const w = HOME.clone().sub(rock).normalize(), side = w.clone().cross(up).normalize();
    const s = HOME.clone().addScaledVector(w, 9).addScaledVector(side, 5).addScaledVector(up, 0.8);
    const cam = s.clone().addScaledVector(w, 0.2).addScaledVector(up, 0.05).addScaledVector(side, 0.06);
    const toS = HOME.clone().sub(cam).normalize(), toR = this.strike.rockAt(OPEN * 0.6, new THREE.Vector3()).sub(cam).normalize();
    return { s, w, side, look: toS.multiplyScalar(0.55).addScaledVector(toR, 0.45).normalize(), real: Ld.position.clone(), q: Ld.quaternion.clone() };
  }

  /** Engine fire: the plumes, the flare and the light they throw on the hull, all following the throttle. */
  private burn(dt: number, thrust: number) {
    const to = (from: number, want: number, up: number, down: number) => from + (want - from) * (1 - Math.exp(-dt / (want > from ? up : down)));
    const boost = thrust > 1;
    if (boost && this.kick < 0.05) this.flash = 1;
    this.flash *= Math.exp(-dt / 0.16);
    this.power = to(this.power, Math.min(1, thrust), 0.08, 0.2);
    this.kick = to(this.kick, boost ? 1 : 0, 0.25, 0.45);
    const p = this.power, b = this.kick, flick = STILL ? 1 : 0.96 + 0.04 * Math.sin(this.time * 71) * Math.sin(this.time * 43);
    FIRE.uTime.value = STILL ? 0 : this.time;
    FIRE.uPower.value = p * flick + this.flash * 0.35;
    FIRE.uBoost.value = b;
    this.flames.forEach((f) => {
      f.visible = p > 0.02;
      f.scale.z = (0.16 + 0.2 * p + 0.75 * b + 0.25 * this.flash) * flick;
    });
    mats!.jet.color.setRGB(0.7, 0.76, 0.82).multiplyScalar(0.5 + 0.4 * p + 0.3 * b);
    mats!.flare.opacity = Math.min(1, (0.08 * p + 0.14 * b) * flick + this.flash * 0.25);
    this.flares.forEach((f) => f.scale.setScalar(0.3 + 0.35 * b + 0.5 * this.flash));
    this.fire.intensity = (0.0004 * p + 0.0016 * b) * flick + this.flash * 0.001;
  }

  /** What boost does to the view: the lens widens, the frame trembles and dust streaks past. Off for reduced motion. */
  private rush(dt: number, base: number) {
    if (STILL) return;
    const cam = this.camera, b = this.kick * (1 - this.wide.k), fov = base - 5 * this.seat + b * (this.cinematic ? 4 : 18 - 10 * this.seat); // a longer lens from the seat
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    this.jolt *= Math.exp(-dt / 0.28);
    const t = this.time, a = 0.0022 * b + 0.004 * this.flash + 0.02 * this.jolt;
    if (a > 1e-5) cam.quaternion.multiply(this.qd.setFromEuler(this.e.set(a * Math.sin(t * 47) * Math.sin(t * 13), a * Math.sin(t * 39 + 1) * Math.sin(t * 17), a * 0.6 * Math.sin(t * 31 + 2))));
    const v = this.v[3].copy(this.state === "auto" ? this.going : this.vel), speed = v.length(), d = this.dust;
    if (speed > 5) v.multiplyScalar(5 / speed); // faster than this the specks would jump about rather than stream
    d.uAt.value.addScaledVector(v, dt / DUST);
    for (const c of ["x", "y", "z"] as const) d.uAt.value[c] -= Math.floor(d.uAt.value[c]);
    d.uTail.value.copy(v).multiplyScalar(0.05);
    // only while the camera flies with the ship, and the streaks lie along its hull
    const along = Math.abs(this.v[4].set(0, 0, -1).applyQuaternion(this.lander.quaternion).dot(v)) / Math.max(v.length(), 1e-6);
    const show = (this.state === "free" || this.state === "auto") && cam.position.distanceTo(this.lander.position) < 0.5;
    d.uShow.value = show ? Math.min(1, Math.max(0, speed - 0.5) / 4) * 0.4 * THREE.MathUtils.smoothstep(along, 0.9, 0.99) * (1 - this.wide.k) : 0;
    d.lines.visible = d.uShow.value > 0.01;
  }

  /** Gear comes down below 350 m (doors first, then the legs swing out and lock) and stows above it. */
  private animateGear(dt: number) {
    const want = this.state === "landed" || (this.state !== "docked" && (this.near?.alt ?? 9) < 0.35) ? 1 : 0;
    this.gearK += Math.max(-dt / 1.4, Math.min(dt / 1.4, want - this.gearK));
    const doorK = ease(Math.min(1, this.gearK / 0.3)), legK = ease(Math.max(0, (this.gearK - 0.25) / 0.75));
    this.doors.forEach(({ door, side }) => (door.rotation.z = side * doorK * 1.4));
    this.legs.forEach(({ pivot, piston }) => {
      pivot.rotation.x = -(1 - legK) * 1.5;
      piston.position.y = this.state === "landed" ? Math.min(0.035, this.comp) : 0;
    });
    this.gear.visible = this.gearK > 0.2;
    if (this.state !== "landed") this.comp = 0;
  }

  /** Smoke where the lift jets or the engine wash reach the ground. (The engines themselves show only their flames.) */
  private exhaust(dt: number, thrust: number, lift: number) {
    const Ld = this.lander;
    const count = (rate: number) => Math.floor(rate * dt + Math.random());
    const at = new THREE.Vector3(), v = new THREE.Vector3();
    // smoke: where the jets or the engine wash reach the ground, it billows and rolls out along the surface
    const nb = this.near;
    const wash = Math.max(lift, thrust * 0.6);
    if (wash && nb && nb.alt < 0.12) {
      const n = this.v[8].copy(Ld.position).sub(nb.b.pos).normalize();
      const ground = at.copy(nb.b.pos).addScaledVector(n, nb.b.r + 0.002);
      const near = 1 - nb.alt / 0.12;
      const tint = new THREE.Color(nb.b.color).lerp(SMOKE, 0.55);
      const carry = this.bodyVel.get(nb.b.i);
      const big = this.state === "launch" ? 2 : 1; // the lift-off is filmed from close by: thicker, softer dust
      const t1 = this.v[9].set(1, 0, 0);
      if (Math.abs(t1.dot(n)) > 0.9) t1.set(0, 0, 1);
      t1.addScaledVector(n, -t1.dot(n)).normalize();
      const t2 = this.v[10].crossVectors(n, t1);
      for (let i = count(45 * wash * near * big); i > 0; i--) {
        const a = Math.random() * Math.PI * 2, sp = (0.03 + Math.random() * 0.05) * (0.6 + near);
        v.copy(t1).multiplyScalar(Math.cos(a) * sp).addScaledVector(t2, Math.sin(a) * sp).addScaledVector(n, 0.004 + Math.random() * 0.012);
        this.smoke.emit({ pos: this.v[11].copy(ground).addScaledVector(v, 0.1), vel: v, carry, life: 2.5 + Math.random() * 2, size0: 0.008, size1: (0.05 + Math.random() * 0.03) * big, alpha: (0.35 * near) / big, c0: tint, c1: SMOKE_END, drag: 1.1 });
      }
    }
    this.smoke.update(dt, this.pxPerUnit());
    if (this.scrape > 0) (this.scrape -= dt), this.strikeSparks(this.lander.position, this.lander.quaternion, this.port().n, dt * 500);
    this.sparks.update(dt, this.pxPerUnit());
  }
  private pxPerUnit() {
    return ((this.canvas as HTMLCanvasElement).height || this.canvas.clientHeight) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private static puffGeo: THREE.RingGeometry | null = null;
  /** A ring of dust thrown out along the ground, tinted by the planet's colour. */
  private puff(at: THREE.Vector3, n: THREE.Vector3, color: string, size: number, life: number) {
    Pilot.puffGeo ??= new THREE.RingGeometry(0.3, 1, 48);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35), transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(Pilot.puffGeo, mat);
    m.position.copy(at).addScaledVector(n, 0.001);
    m.lookAt(this.v[4].copy(at).add(n));
    m.scale.setScalar(size * 0.15);
    this.group.add(m);
    this.puffs.push({ m, t: 0, life, size });
  }
  private animatePuffs(dt: number) {
    this.puffs = this.puffs.filter((p) => {
      p.t += dt;
      const k = Math.min(1, p.t / p.life);
      p.m.scale.setScalar(p.size * (0.15 + 0.85 * (1 - (1 - k) ** 3)));
      (p.m.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - k) ** 1.5;
      if (k < 1) return true;
      this.group.remove(p.m);
      (p.m.material as THREE.Material).dispose();
      return false;
    });
  }

  /** At the collar: latch if everything is within tolerance, otherwise bounce off. */
  private contact(portP: THREE.Vector3, portN: THREE.Vector3) {
    const m = this.measure(portP, portN);
    if (m.ahead < 0.004 && m.ahead > -0.03 && m.lateral < 0.04 && this.vel.dot(portN) < 0) { // only while closing, so backing off is free
      const s = this.vel.length();
      if (s < OK.speed && m.align < OK.align && Math.abs(m.spinDiff) < OK.spin && m.lateral < OK.lateral) {
        if (this.glanced || STILL) return this.dock();
        // the first good contact still glances off: the spinning collar catches the nose and throws it aside
        const way = Math.random() < 0.5 ? 1 : -1, side = this.v[3].set(0, 1, 0).cross(portN).normalize();
        this.glanced = true;
        this.vel.copy(portN).multiplyScalar(0.02).addScaledVector(side, 0.012 * way); // about 10 m/s back and 6 m/s aside
        this.rate.x += 0.5 * way, this.rate.y -= 0.7 * way, this.rate.z += 0.8 * way;
        this.jolt = 3;
        this.scrape = 0.4;
        bumpSound(250);
        this.vapour();
        this.strikeSparks(this.lander.position, this.lander.quaternion, portN, 260);
        return this.say("Off the axis. Backing off.", 3);
      }
      this.vel.copy(portN).multiplyScalar(0.03);
      this.jolt = Math.max(this.jolt, 1.5);
      this.strikeSparks(this.lander.position, this.lander.quaternion, portN, 100);
      bumpSound(s * M);
      return this.say(s >= OK.speed ? "Too fast: bounced off the collar." : Math.abs(m.spinDiff) >= OK.spin ? "Spin not matched: bounced off the collar." : "Not lined up: bounced off the collar.");
    }
  }

  /** The station's hull, the planets and the star. */
  private collide() {
    const P = this.lander.position;
    // station parts, tested in its turning frame (station units)
    const s = this.spin.worldToLocal(this.v[3].copy(P)), rad = Math.hypot(s.x, s.y);
    const hit =
      (Math.abs(s.z) < 0.065 && Math.abs(rad - 0.42) < 0.07) || // ring and modules
      (s.z > -0.1 && s.z < 0.1 && rad < 0.085) || // hub
      (s.z > 0.09 && s.z < 0.14 && rad < 0.042) || // docking adapter
      (s.z > 0.14 && s.z < PORT_Z - 0.006 && rad < 0.004) || // docking tunnel
      (s.z > -0.64 && s.z < -0.08 && rad < 0.1) || // spine, tanks, engines
      (s.z > -0.42 && s.z < -0.3 && rad < 0.58 && (Math.abs(s.x) < 0.065 || Math.abs(s.y) < 0.065)) || // solar wings
      (Math.abs(s.z + 0.22) < 0.045 && rad < 0.28 && Math.abs(Math.abs(s.x) - Math.abs(s.y)) < 0.06); // radiators
    if (hit) {
      const out = this.v[4].copy(P).sub(this.station.position).normalize();
      bumpSound(this.vel.length() * M);
      this.vel.copy(out).multiplyScalar(0.05);
      P.addScaledVector(out, 0.02);
      this.say("Hull contact. Keep clear of the station.");
    }
    for (const b of this.bodies) {
      if (P.distanceTo(b.pos) >= b.r + GEAR) continue;
      const n = this.v[4].copy(P).sub(b.pos).normalize();
      const bv = this.bodyVel.get(b.i) ?? this.v[3].set(0, 0, 0);
      const rel = this.v[2].copy(this.vel).sub(bv);
      if (-rel.dot(n) < LAND_SPEED && rel.length() < LAND_SPEED * 3) return this.land(b, n.clone());
      bumpSound(rel.length() * M);
      // too fast: bounce off, losing most of the speed
      rel.addScaledVector(n, -2 * Math.min(0, rel.dot(n))).multiplyScalar(0.35);
      this.vel.copy(bv).add(rel).addScaledVector(n, 0.02);
      P.copy(b.pos).addScaledVector(n, b.r + GEAR + 0.002);
      return this.say(`Hard impact on ${b.name}. Come in slower than ${Math.round(LAND_SPEED * M)} m/s to land.`, 4, "Hard impact. Come in slower to land.");
    }
    if (P.length() < this.starR * 1.5) {
      bumpSound(this.vel.length() * M);
      this.vel.copy(P).normalize().multiplyScalar(0.4);
      this.say("Hull temperature critical. Pulled back from the star.", 4);
    }
  }

  /** Asteroids: tested along the whole step just flown, so even a fast pass can't skip through one. */
  private hitRocks() {
    const P = this.lander.position, way = this.v[2].copy(P).sub(this.prev), len = way.length();
    if (len) way.divideScalar(len);
    for (const r of this.rocks) {
      const reach = r.size * 1.25 + HULL;
      const to = this.v[3].copy(r.pos).sub(this.prev), mid = to.dot(way), off2 = to.lengthSq() - mid * mid;
      if (off2 > reach * reach) continue;
      const half = Math.sqrt(reach * reach - off2); // the stretch of the step that is near this rock
      if (mid + half < 0 || mid - half > len) continue;
      // walk it from the near side, so the ship stops at the face it flew into
      const end = Math.min(len, mid + half), d = this.v[3];
      let skin = 0;
      for (let at = Math.max(0, mid - half); ; at = Math.min(end, at + HULL / 2)) {
        d.copy(this.prev).addScaledVector(way, at).sub(r.pos).applyQuaternion(r.inv); // in the rock's own frame, unsquashed back to a lumpy ball
        d.y /= ROCK_FLAT;
        const far = d.length();
        if (far < 1e-6) d.set(0, 1, 0);
        else d.divideScalar(far);
        skin = rockShape(d) * r.size + HULL;
        if (far <= skin) break;
        skin = 0;
        if (at >= end) break;
      }
      if (!skin) continue;
      const turn = this.qt.copy(r.inv).invert();
      const n = this.v[4].set(d.x, d.y / ROCK_FLAT, d.z).normalize().applyQuaternion(turn);
      P.copy(d.multiplyScalar(skin + 0.001)).setY(P.y * ROCK_FLAT).applyQuaternion(turn).add(r.pos);
      const into = -this.vel.dot(n);
      if (into <= 0) return;
      const hard = into > 0.01; // below 5 m/s you just rest against it
      this.vel.addScaledVector(n, into * (hard ? 1.4 : 1));
      if (!hard) return;
      this.vel.multiplyScalar(0.6);
      bumpSound(into * M);
      return this.say("Asteroid strike. Slow down in the belt.");
    }
  }

  private nearest() {
    let best: { name: string; alt: number; b: Body } | null = null;
    for (const b of this.bodies) {
      if (this.landing && this.near && b !== this.near.b) continue; // another planet passing by doesn't change where it lands
      const alt = this.lander.position.distanceTo(b.pos) - b.r;
      if (!best || alt < best.alt) best = { name: b.name, alt, b };
    }
    this.near = best;
  }

  /** The lander's roll about the port axis relative to the station, so the assist never yanks it round. */
  private rollPhase(q: THREE.Quaternion) {
    this.spin.getWorldQuaternion(this.q);
    const rel = this.q.clone().invert().multiply(q);
    const up = this.v[4].set(0, 1, 0).applyQuaternion(rel);
    return Math.atan2(-up.x, up.y);
  }

  private measure(portP: THREE.Vector3, portN: THREE.Vector3) {
    const fwd = this.v[2].set(0, 0, -1).applyQuaternion(this.lander.quaternion);
    const nose = this.v[3].copy(this.lander.position).addScaledVector(fwd, NOSE);
    const rel = nose.sub(portP);
    const ahead = rel.dot(portN);
    const lateral = rel.addScaledVector(portN, -ahead).length();
    const align = (Math.acos(Math.max(-1, Math.min(1, -fwd.dot(portN)))) * 180) / Math.PI;
    // which way to slide to get on the axis, in the lander's own right/up (what A/D and R/F move)
    const right = this.v[4].set(1, 0, 0).applyQuaternion(this.lander.quaternion), sx = -rel.dot(right);
    const sy = -rel.dot(this.v[4].set(0, 1, 0).applyQuaternion(this.lander.quaternion));
    return { ahead, lateral, align, sx, sy, dist: Math.hypot(ahead, lateral), spinDiff: this.rate.z - this.spinRate };
  }

  /** What flying does to the camera: it slides out of a turn, drops back under thrust, and wanders round the ship when you let go. */
  private lean(dt: number, thrust: number) {
    if (!Pilot.taught && this.help && (this.flown += this.keys.size || this.drag || this.thrustHeld ? dt : 0) > 7) (Pilot.taught = true), this.setHelp(false); // seven seconds at the stick: you have it
    if (STILL) return;
    const soft = 1 - Math.exp(-2.6 * dt), free = this.state === "free", hold = free && this.lined ? 0 : 1;
    this.sway.lerp(this.v[5].set(this.rate.y * -0.022, this.rate.x * 0.014, 0.02 * Math.min(1, thrust) + 0.05 * this.kick).multiplyScalar(free ? hold : 0), soft);
    this.closing += ((free && this.lined ? 1 - THREE.MathUtils.smoothstep(this.lander.position.distanceTo(this.port().p), 0.1, 1.6) : 0) - this.closing) * soft;
    // in the seat the head gives way: back under thrust, out of a turn while the eyes lead into it, down as the gear takes the weight
    const idle = Math.min(1, Math.max(0, this.hush - 6) / 4), k = free ? (hold ? 1 : 0.3) : 0, look = Math.sin(this.hush * 0.16 - 0.96);
    this.lean3.lerp(this.v[5].set(this.rate.y * 0.03 * k, (this.rate.x * -0.02 - 0.004 * this.kick) * k - this.comp * 1.2, (0.025 * Math.min(1, thrust) + 0.04 * this.kick) * k), soft);
    this.turn3.lerp(this.v[5].set(this.rate.x * 0.03 * k + 0.012 * idle * look, this.rate.y * 0.06 * k + 0.09 * idle * look, this.rate.y * 0.03 * k), soft);
    const busy = this.keys.size || this.drag || this.thrustHeld || this.lined || !(free || this.state === "landed") || (free && !this.landing && (this.near?.alt ?? 99) < LAND_RANGE);
    this.hush = busy ? 0 : this.landing ? 9 : this.hush + dt;
    if (this.hush > 6) this.orbit += 0.13 * dt * Math.min(1, (this.hush - 6) / 3);
    else if (this.orbit) {
      this.orbit = THREE.MathUtils.euclideanModulo(this.orbit + Math.PI, 2 * Math.PI) - Math.PI; // home by the shorter way
      this.orbit *= Math.exp(-3.5 * dt);
      if (Math.abs(this.orbit) < 1e-4) this.orbit = 0;
    }
  }

  /** The docking, shot by shot. Places the camera and returns the lens. */
  private shoot(dt: number, portP: THREE.Vector3, portN: THREE.Vector3) {
    const cam = this.camera, Ld = this.lander, a = this.auto, t = a.t, A = a.a, docked = this.state === "docked";
    const far = A > 10, cut = docked || t > A + DOCK_CLOSE ? 3 : t > A ? 2 : t > A * (far ? 0.64 : 0.45) ? 1 : 0;
    const from = cam.position, look = this.v[5], up = this.v[6], r = this.v[7];
    this.spin.getWorldQuaternion(this.q);
    up.set(0, 1, 0).applyQuaternion(this.q); // aboard the station the stars wheel and it stands still
    let fov = 40;
    if (cut === 0) {
      // alongside, coming round the flank; on a long run then a cut to ahead of the nose, the burn lighting the ship from behind
      const k = t / A, ahead = far && k > 0.33, w = ahead ? -2.75 + 0.9 * (k - 0.33) : 0.5 + 2.4 * k;
      up.set(0, 1, 0).applyQuaternion(Ld.quaternion);
      from.set(Math.sin(w), ahead ? -0.1 + 0.7 * (k - 0.33) : 0.16, Math.cos(w)).multiplyScalar(0.11).applyQuaternion(Ld.quaternion).add(Ld.position);
      look.copy(Ld.position);
    } else if (cut === 1 && far) {
      // the station fills the frame, and beyond it a light that becomes the ship
      const k = (t / A - 0.64) / 0.36;
      up.set(0, 1, 0);
      const way = this.v[8].copy(a.p0).sub(HOME).normalize();
      from.copy(HOME).addScaledVector(way, -6.4 + 0.7 * k).addScaledVector(r.copy(up).cross(way).normalize(), 2.6 - 0.6 * k).addScaledVector(up, 1.1);
      look.copy(HOME).addScaledVector(way, 2);
      fov = 44;
    } else if (cut === 1) {
      // from the hub, along the docking arm: the ship comes in out of the stars
      const k = Math.min(1, (t - A * 0.45) / (A * 0.55));
      r.set(0.8, 0.6, 0).applyQuaternion(this.q);
      from.copy(portP).addScaledVector(portN, -0.2 + 0.06 * k).addScaledVector(r, 0.05 - 0.008 * k);
      look.copy(Ld.position).lerp(this.v[8].copy(portP).addScaledVector(portN, 0.5), 0.35);
      fov = 34 - 10 * k;
    } else if (cut === 2) {
      // over the shoulder, held steady on the docking axis, so the ship is seen fighting to stay on it: the port dead ahead
      up.set(0, 1, 0).applyQuaternion(a.cq);
      const k = (t - A) / DOCK_CLOSE;
      from.set(0.035 - 0.02 * k, 0.036, 0.13 - 0.02 * k).applyQuaternion(a.cq).add(a.cp);
      look.copy(portP).lerp(a.cp, 0.5);
      fov = 46;
    } else {
      // close on the collar as the nose slides home
      const k = docked ? 1 + (this.wide.t + 2.4) * 0.12 : (t - A - DOCK_CLOSE) / (DOCK[2] - DOCK_CLOSE);
      if (docked) this.wide.t += dt * PACE;
      r.set(0.92, 0.38, 0).applyQuaternion(this.q);
      from.copy(portP).addScaledVector(portN, 0.034 - 0.012 * k).addScaledVector(r, 0.062 - 0.012 * k);
      look.copy(portP).addScaledVector(portN, 0.012);
      fov = 36;
    }
    cam.quaternion.setFromRotationMatrix(this.m4.lookAt(from, look, up));
    return fov;
  }

  /** The planet you stand on, shot by shot, always held right of the middle: the figures are on the left. Returns the lens. */
  private survey() {
    const cam = this.camera, Ld = this.lander, g = this.ground!, b = this.bodies.find((x) => x.i === g.i)!, r = b.r, n = this.shot;
    const k = (this.tour - TOUR[n - 1]) / (TOUR[n] - TOUR[n - 1]), e = ease(Math.min(1, k / 0.85)), from = cam.position, look = this.v[5], up = this.v[6].set(0, 1, 0), side = this.v[7], u = this.v[8];
    u.copy(b.pos).normalize(); // out from the star
    let fov = 40;
    if (n === 1) {
      // straight up off the ship and round to the day side, until the whole planet is in frame
      const toStar = this.v[9].copy(u).negate(), far = g.n.angleTo(toStar);
      side.crossVectors(g.n, toStar);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0).cross(g.n);
      this.qt.setFromAxisAngle(side.normalize(), Math.max(0.35, far - 0.9) * ease(Math.min(1, k / 0.6)));
      const dir = this.v[10].copy(g.n).applyQuaternion(this.qt), back = this.v[11].set(0, 0, 1).applyQuaternion(Ld.quaternion).applyQuaternion(this.qt);
      const h = 0.13 * ((3.2 * r) / 0.13) ** e;
      from.copy(b.pos).addScaledVector(dir, r + h).addScaledVector(back, Math.min(h, 0.5) * (1 - e));
      up.copy(dir).multiplyScalar(1 - e).addScaledVector(back, -e).normalize();
      look.copy(Ld.position).lerp(b.pos, THREE.MathUtils.smoothstep(h, 0, 1.2 * r));
      side.copy(look).sub(from).normalize().cross(up);
      look.addScaledVector(side, -1.15 * r * e);
    } else if (n === 2) {
      // from its night side: the star comes up over the edge
      const a = Math.tan(0.2 + 0.2 * k) * 3.8 * r;
      side.crossVectors(u, up).normalize(); // to the left, looking back at the star
      from.copy(b.pos).addScaledVector(u, 3.8 * r).addScaledVector(side, 0.5 * a).addScaledVector(up, 0.86 * a);
      look.copy(b.pos).addScaledVector(side, 1.35 * r).addScaledVector(up, 0.3 * r);
    } else {
      // above the system: its path, and the band where water stays liquid
      const d = b.pos.length(), w = 1.4 - 0.2 * e;
      side.crossVectors(u, up).normalize().applyAxisAngle(up, -0.25 + 0.15 * k);
      from.copy(side).multiplyScalar(1.25 * d * w).addScaledVector(u, 0.2 * d).addScaledVector(up, 0.8 * d * w);
      look.copy(b.pos).multiplyScalar(0.02);
      fov = 45;
    }
    cam.quaternion.setFromRotationMatrix(this.m4.lookAt(from, look, up));
    return fov;
  }

  /** The undocking, shot by shot. Returns the lens. */
  private leaveShot(portP: THREE.Vector3, portN: THREE.Vector3) {
    const cam = this.camera, Ld = this.lander, t = this.depart.t;
    const from = cam.position, look = this.v[5], up = this.v[6], r = this.v[7];
    let fov: number;
    if (t < AWAY[0]) {
      // on the collar, aboard the station, as the latches let go and the nose slides out
      const k = t / AWAY[0];
      this.spin.getWorldQuaternion(this.q);
      up.set(0, 1, 0).applyQuaternion(this.q);
      r.set(0.92, 0.38, 0).applyQuaternion(this.q);
      from.copy(portP).addScaledVector(portN, 0.018 + 0.02 * k).addScaledVector(r, 0.05 + 0.035 * k);
      look.copy(portP).addScaledVector(portN, 0.012 + 0.3 * back(t));
      fov = 36;
    } else if (t < AWAY[1]) {
      // out in front: it backs away from the ring and swings round to face you
      const k = (t - AWAY[0]) / (AWAY[1] - AWAY[0]);
      up.set(0, 1, 0);
      r.crossVectors(up, portN).normalize();
      from.copy(portP).addScaledVector(portN, 0.22 + 0.06 * k).addScaledVector(r, 0.075 - 0.03 * k).addScaledVector(up, 0.035 - 0.01 * k);
      look.copy(Ld.position);
      fov = 46;
    } else {
      // farther out, waiting: it burns past, and leaves the station to the title
      const k = (t - AWAY[1]) / (AWAY[2] - AWAY[1]);
      up.set(0, 1, 0);
      r.crossVectors(up, portN).normalize();
      from.copy(portP).addScaledVector(portN, NOSE + back(6.9) + 0.04 * k).addScaledVector(r, -0.035).addScaledVector(up, 0.03);
      look.copy(portP);
      fov = 52;
    }
    cam.quaternion.setFromRotationMatrix(this.m4.lookAt(from, look, up));
    return fov;
  }

  /** The lift-off, shot by shot. Returns the lens. */
  private riseShot() {
    const cam = this.camera, Ld = this.lander, { t, n, fwd } = this.launch, b = this.bodies.find((x) => x.i === this.ground!.i)!;
    const from = cam.position, look = this.v[5].copy(Ld.position), side = this.v[6].crossVectors(fwd, n);
    let fov: number;
    if (t < RISE[0]) {
      // on the ground at the stern, among the dust
      const k = t / RISE[0];
      from.copy(b.pos).addScaledVector(n, b.r + 0.007).addScaledVector(side, 0.08 - 0.012 * k).addScaledVector(fwd, -0.07 + 0.012 * k);
      fov = 42;
    } else if (t < RISE[1]) {
      // farther back, following it up
      const k = (t - RISE[0]) / (RISE[1] - RISE[0]);
      from.copy(b.pos).addScaledVector(n, b.r + 0.012).addScaledVector(side, -0.1).addScaledVector(fwd, -0.17);
      fov = 50 - 24 * ease(k);
    } else {
      // high above, waiting: it comes up from the ground, goes by, and leaves the planet to the title
      const k = (t - RISE[1]) / (RISE[2] - RISE[1]);
      this.pathAt(UP + PASS, from).addScaledVector(side, 0.03).addScaledVector(n, 0.012);
      this.pathAt(UP + 3.2, look).addScaledVector(n, 0.16 + 0.1 * ease(k));
      fov = 50;
    }
    cam.quaternion.setFromRotationMatrix(this.m4.lookAt(from, look, n));
    return fov;
  }

  /** Chase view: only the turn is smoothed. The position is worked out from the camera's own rotation,
   *  so the lander sits on the same spot of the screen however fast it flies, slides or falls. */
  private placeCamera(sq: number) {
    const Ld = this.lander, cam = this.camera;
    this.chaseQ.slerp(this.qd.copy(Ld.quaternion).multiply(TILT), sq);
    cam.quaternion.copy(this.chaseQ).multiply(this.qd.setFromAxisAngle(this.v[6].set(0, 0, 1), this.sway.x * 9)); // leaning into the turn
    if (this.orbit) cam.quaternion.premultiply(this.qd.setFromAxisAngle(this.v[6].set(0, 1, 0).applyQuaternion(Ld.quaternion), this.orbit));
    cam.position.copy(CHASE).add(this.sway).applyQuaternion(cam.quaternion).add(Ld.position);
    if (!this.seat) return;
    const s = ease(this.seat), t = this.time, live = STILL ? 0 : 1, tremble = live * (0.0014 * this.kick + 0.02 * this.jolt);
    this.head.copy(this.lean3);
    this.head.x += live * 0.0022 * Math.sin(t * 0.47) + tremble * Math.sin(t * 43);
    this.head.y += live * 0.0028 * Math.sin(t * 1.3) + tremble * Math.sin(t * 57 + 1); // breathing
    this.head.multiplyScalar(s);
    this.gaze.setFromEuler(this.e.set((this.turn3.x + live * 0.0014 * Math.sin(t * 1.3 + 0.7)) * s, this.turn3.y * s, this.turn3.z * s));
    const eye = this.v[5].copy(this.head).multiplyScalar(SCALE).add(COCKPIT).applyQuaternion(Ld.quaternion).add(Ld.position);
    const over = this.v[6].set(0, 0.014 * Math.sin(Math.PI * s), 0).applyQuaternion(Ld.quaternion); // up and over the hull, not through it
    cam.position.lerp(eye, s).add(over);
    cam.quaternion.slerp(Ld.quaternion, s).multiply(this.gaze);
  }

  /** How much of the star the ship sees: 0 in a planet's shadow. */
  private inSun() {
    const way = this.v[9], at = this.v[8], far = this.lander.position.length(); // way: to the star, set by the caller
    return this.bodies.reduce((k, b) => {
      const t = at.copy(b.pos).sub(this.lander.position).dot(way);
      return t < 0 || t > far ? k : k * THREE.MathUtils.smoothstep(at.addScaledVector(way, -t).length() / b.r, 0.96, 1.02);
    }, 1);
  }

  private wideShot(dt: number, portP: THREE.Vector3, portN: THREE.Vector3) {
    const w = this.wide, cam = this.camera;
    this.placeCamera(1 - Math.exp(-7 * dt)); // the ship's own view keeps running underneath, so either end of the move is already in step with it
    dt *= PACE;
    w.t += dt;
    if (w.t > 0 || !w.on) w.k = STILL ? +w.on : Math.max(0, Math.min(1, w.k + (w.on ? dt / 10 : -dt / 3.5)));
    if (!w.k) return void (w.turned = 0);
    const e = ease(w.k), narrow = Math.min(1, cam.aspect);
    // opens with the station large in front of the star, then breathes out to every orbit in frame and back, about once a minute
    const m = STILL || w.t < 14 ? 0 : 0.5 - 0.5 * Math.cos((w.t - 14) * 0.09);
    const a = (0.45 + (STILL ? 0 : 0.08 * Math.sin(w.t * 0.1))) * narrow;
    const out = this.bodies.reduce((r, b) => Math.max(r, b.pos.length()), 60);
    const dir = this.v[5].set(HOME.x, 0, HOME.z).normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, a);
    const whole = this.v[6].copy(dir).multiplyScalar((out * 1.35) / narrow).setY((out * 1.2) / narrow).sub(HOME);
    const shot = dir.multiplyScalar(9 / narrow).setY(3.5 / narrow); // from here on, the camera's offset from the station
    const len = shot.length() ** (1 - m) * whole.length() ** m; // even zoom, near or far
    shot.normalize().lerp(whole.normalize(), m).setLength(len).add(HOME);
    // straight back from the port first, clear of the ring, then up and round
    const back = this.v[6].copy(portP).addScaledVector(portN, 10);
    cam.position.multiplyScalar((1 - e) ** 2).addScaledVector(back, 2 * e * (1 - e)).addScaledVector(shot, e * e);
    const look = this.v[7].copy(HOME).multiplyScalar(1 - e + 0.1 * e * (1 - m)); // from the station toward the star
    this.qt.setFromRotationMatrix(this.m4.lookAt(cam.position, look, THREE.Object3D.DEFAULT_UP));
    // The ship's view turns with the station, so blending straight to the wide view would flip sides whenever the two are
    // half a turn apart. Instead carry last frame's view: along with part of the ship's turn, then a share of the way still to go.
    const view = cam.quaternion, turn = ease(Math.min(1, w.k * 1.25));
    if (!w.turned) w.q.copy(view), w.ship.copy(view);
    this.qd.copy(view).multiply(w.ship.invert()); // how far the ship turned since the last frame
    w.ship.copy(view);
    w.q.premultiply(this.qd.slerp(this.qs.identity(), turn));
    if (turn >= w.turned) w.q.slerp(this.qt, w.turned < 1 ? (turn - w.turned) / (1 - w.turned) : 1);
    else w.q.slerp(view, (w.turned - turn) / w.turned);
    w.turned = turn;
    view.copy(w.q);
    // the star is behind the station here: a soft light from the camera's side so it isn't a silhouette
    this.showLight.position.copy(cam.position).y += 30;
    this.showLight.target.position.copy(HOME);
    this.showLight.intensity = 1.3 * e;
  }

  /** The station's name tag in the system view: click it to fly. */
  private placeLabel() {
    const sp = this.v[4].copy(HOME).project(this.camera);
    const vis = sp.z < 1 && Math.abs(sp.x) < 1.05 && Math.abs(sp.y) < 1.05;
    this.label.style.display = vis ? "" : "none";
    const text = this.fuel < 1 ? "Ring station · refuel here" : "Ring station · fly";
    if (this.label.textContent !== text) this.label.textContent = text;
    this.label.classList.toggle("plabel--refuel", this.fuel < 1);
    if (vis) this.label.style.transform = `translate(${((sp.x + 1) / 2) * innerWidth}px, ${((1 - sp.y) / 2) * innerHeight}px)`;
  }

  private drawHud(portP: THREE.Vector3, portN: THREE.Vector3, speed: number, thrust: number) {
    if (!this.hud) return;
    const hud = this.hud;
    // light up the keycaps you are holding
    hud.querySelectorAll<HTMLElement>("kbd[data-key]").forEach((el) => el.classList.toggle("on", el.dataset.key!.split(" ").some((c) => this.keys.has(c))));
    const mark = hud.querySelector<HTMLElement>("[data-mark]")!;
    const sp = this.v[4].copy(portP).project(this.camera);
    const seen = sp.z < 1 && Math.abs(sp.x) < 1 && sp.y < 1 && sp.y > (this.seated ? -0.4 : -1); // in the cockpit the dashboard covers the rest
    const ahead = this.seated && Math.hypot(sp.x, sp.y) < 0.15; // the words would cover the port
    mark.style.display = this.state !== "docked" && this.state !== "scene" && (seen || this.fuel < 1) ? "" : "none"; // the arrow to the station only until the tank is full
    mark.toggleAttribute("data-refuel", this.fuel < 1);
    mark.toggleAttribute("data-away", !seen);
    if (seen) mark.style.transform = `translate(${((sp.x + 1) / 2) * innerWidth}px, ${((1 - sp.y) / 2) * innerHeight}px)`;
    else {
      // out of view: an arrow on an oval around the middle, clear of the panels at the edges, turned toward the port (valid behind you too)
      const c = this.v[4].copy(portP).applyMatrix4(this.camera.matrixWorldInverse), a = Math.atan2(-c.y, c.x);
      mark.style.setProperty("--a", `${a}rad`);
      mark.style.transform = `translate(${innerWidth * (0.5 + 0.24 * Math.cos(a))}px, ${this.seated ? innerHeight * (0.38 + 0.18 * Math.sin(a)) : Math.min(innerHeight * (0.47 + 0.24 * Math.sin(a)), innerHeight - Math.min(275, innerHeight * 0.4))}px)`;
    }

    const now = performance.now();
    if (now - this.hudAt < 100) return;
    this.hudAt = now;
    const m = this.measure(portP, portN);
    const call = this.fuel < 1 ? "Refuel here" : "Ring station";
    mark.querySelector("span")!.textContent = !seen ? `${call} · ${dist(m.dist)}` : ahead ? "" : call;
    const rpm = (r: number) => ((r * 60) / (2 * Math.PI)).toFixed(1);
    const set = (key: string, text: string, ok: boolean, show = true) => {
      const row = hud.querySelector<HTMLElement>(`[data-r="${key}"]`)!;
      row.hidden = !show;
      row.querySelector("dd")!.textContent = text;
      row.classList.toggle("ok", ok);
    };
    const landed = this.state === "landed", lining = !landed && m.dist < 3 && this.state !== "docked"; // only what matters now is on screen
    set("dist", dist(m.dist), m.dist < 0.5);
    set("speed", `${(speed * M).toFixed(speed * M < 100 ? 1 : 0)} m/s`, speed < OK.speed);
    set("align", `${m.align.toFixed(1)}°`, m.align < OK.align, lining);
    set("spin", `${rpm(this.rate.z)} / ${rpm(this.spinRate)} rpm`, Math.abs(m.spinDiff) < OK.spin, lining);
    const line = (v: number, pos: string, neg: string) => (Math.abs(v * M) < 1 ? "" : `${v > 0 ? pos : neg} ${Math.round(Math.abs(v * M))} m`);
    const lineUp = [line(m.sx, "right", "left"), line(m.sy, "up", "down")].filter(Boolean).join(" · ");
    set("line", m.dist > 3 ? "—" : lineUp || "on axis", m.lateral < OK.lateral, lining);
    const sd = this.lander.position.length() - this.starR;
    set("star", `${dist(Math.max(0, sd))} · pull ${(this.starPull * M).toFixed(1)} m/s²`, this.starPull < ACC * 0.25, this.starPull >= ACC * 0.25);
    set("near", this.near ? (landed ? `on ${this.near.name}` : `${this.near.name} · ${dist(Math.max(0, this.near.alt - GEAR))} · pull ${(this.pull * M).toFixed(1)} m/s²`) : "—", landed, landed || (this.near?.alt ?? 999) < LAND_RANGE * 1.5);
    const st = hud.querySelector<HTMLElement>("[data-state]")!;
    st.textContent = now < this.noteUntil ? this.note
      : this.state === "docked" ? (this.fuel < 1 ? "Docked: refuelling" : "") : this.state === "auto" ? "Auto-dock" : landed ? "Landed"
      : this.state === "launch" ? this.launch.t > RISE[1] ? "" : `Altitude ${dist(Math.max(0, (this.near?.alt ?? 0) - GEAR))} · ${Math.round(speed * M)} m/s`
      : this.state === "leave" ? ""
      : this.landing ? `Landing on ${this.near!.name}`
      : (this.near?.alt ?? 9) < 0.6 ? (this.assist ? `Landing assist: let go to settle down${KEYS ? ", hold R to hover" : ""}` : "Surface approach: fine thrust") : this.assisting ? "Docking assist: holding the axis and the spin" : m.dist < 0.8 ? "Docking approach: fine thrust" : "";
    hud.querySelector<HTMLElement>('[data-pilot="undock"]')!.hidden = this.state !== "docked";
    hud.querySelector<HTMLElement>('[data-pilot="lift"]')!.hidden = !landed;
    const down = hud.querySelector<HTMLElement>('[data-pilot="land"]')!;
    down.hidden = !this.canLand;
    if (this.canLand) down.querySelector("[data-near]")!.textContent = this.near!.name;
    hud.querySelector<HTMLElement>('[data-pilot="auto"]')!.hidden = this.state !== "free";
    const spinBtn = hud.querySelector<HTMLElement>('[data-pilot="spin"]')!;
    spinBtn.hidden = !this.struck;
    spinBtn.setAttribute("aria-pressed", String(this.spinTo === SPIN.fast));
    const gauge = hud.querySelector<HTMLElement>("[data-fuel]")!, pct = this.fuel > 0 ? Math.max(1, Math.floor(this.fuel * 100)) : 0, filling = this.state === "docked" && this.fuel < 1;
    gauge.style.setProperty("--fuel", `${this.fuel * 100}%`);
    gauge.dataset.fuel = filling ? "filling" : this.fuel < LOW ? "low" : "ok";
    gauge.setAttribute("aria-valuenow", String(pct));
    gauge.querySelector("span")!.textContent = filling ? "Refuelling" : pct ? "Fuel" : "Reserve";
    gauge.querySelector("b")!.textContent = tank.endless ? "No limit" : `${pct}%`; // the wide shot after docking hides the message line
    hud.toggleAttribute("data-quiet", this.resting); // hands off: the instruments make way for the picture
    hud.dataset.mode = this.state;
    hud.dataset.shot = this.shot < 0 ? "" : String(this.shot);
    hud.toggleAttribute("data-endless", tank.endless);
    hud.dataset.view = this.cinematic ? "wide" : this.cockpit ? "cockpit" : "chase";
    hud.querySelector('[data-pilot="view"]')!.textContent = this.state === "scene" || this.departing || this.shot >= 0 ? "Skip scene" : this.wide.on || this.filming ? "Ship view" : !this.cockpit ? "Cockpit" : this.state === "docked" ? "Wide view" : "Outside view";
    if (this.seated) this.deck.draw({
      speed: speed * M, thrust, boost: thrust > 1, fuel: this.fuel, fuelLow: this.fuel < LOW, state: this.state, gear: this.gearK, assisting: this.assisting && this.state === "free",
      starClose: this.state === "free" && this.starPull > ACC, landSpeed: Math.max(LAND_SPEED, this.landing || this.assist ? sink(this.near?.alt ?? 0) * 1.5 : 0) * M, // the assist's own pace is no cause for alarm
      near: this.near?.b ?? null, alt: Math.max(0, (this.near?.alt ?? 0) - GEAR) * M, pull: this.pull * M,
      port: { dist: m.dist * M, align: m.align, sx: m.sx * M, sy: m.sy * M },
      pos: this.lander.position, q: this.lander.quaternion, home: portP, bodies: this.bodies, metres: M,
    });
  }

  /** Called before the system is cleared (which frees the meshes). */
  dispose() {
    this.deactivate();
    this.deck.dispose();
    this.label.remove();
  }
}
