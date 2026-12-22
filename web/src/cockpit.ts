// The lander's cockpit from the pilot's seat: canopy frame, dashboard, throttle, side-stick, three screens and four dials.
// Every reading on the screens and dials comes from the flight itself (ship.ts). The switches are scenery: they show no state.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { grime, Kit, PLATES, SCALE, sun, surfaces } from "./cabin.ts";
import type { Body } from "./ship.ts";

/** One reading of the flight. Distances in metres, speeds in m/s, angles in degrees. */
export interface Flight {
  speed: number;
  thrust: number; // engine power now, 1 = full without boost
  boost: boolean;
  fuel: number; // 0 empty, 1 full
  fuelLow: boolean;
  state: string;
  gear: number; // 0 stowed, 1 down
  assisting: boolean;
  starClose: boolean; // the star pulls harder than the engines
  landSpeed: number;
  near: Body | null;
  alt: number; // above the nearest planet
  pull: number; // m/s²
  port: { dist: number; align: number; sx: number; sy: number }; // sx, sy: slide right / up to reach the axis
  pos: THREE.Vector3; // system units
  q: THREE.Quaternion;
  home: THREE.Vector3; // the station's docking port
  bodies: Body[];
  metres: number; // per system unit
}

const W = 1240, H = 240, RES = 1.5; // the dashboard canvas, in its own units
const ROWS = H + 180; // the sheet: the dashboard, and under it the dials at its sides
const SCREENS = [[14, 420], [452, 336], [806, 420]] as const; // left edge and width of each, on the canvas
/** Show this part of the sheet on a panel. The camera's near plane cuts anything closer than 0.5. */
const cut = (geo: THREE.BufferGeometry, x: number, y: number, w: number, h: number) => {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / W, 1 - (y + (1 - uv.getY(i)) * h) / ROWS);
};
const ORDER = 100; // drawn after the whole scene
const INK = "#f6ead6", DIM = "rgba(246,234,214,0.5)", GOOD = "#a9f5cf", WARN = "#ffb86b", BAD = "#ff7a66";
const STAR = new THREE.Vector3(); // the star sits at the system's origin
const RAISE = 0.05; // metres: lifts the cabin so the film bar clears the screens
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 2 : 1)} km`);
const letter = (b: Body) => b.name.split(" ").at(-1)!;

export class Cockpit {
  readonly root = new THREE.Group();
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private throttle: THREE.Group;
  private stick: THREE.Group;
  private gear: THREE.Group;
  private mats = new Map<THREE.Material, number>(); // each with its full opacity
  private shown = 1;
  private dust: THREE.ShaderMaterial;
  private marks = new THREE.Group(); // directions, so always centred on the eye
  private path: THREE.Object3D; // where the craft is really going, on the glass
  private last = { t: 0, alt: 0, i: -1, closing: 0 };
  private inv = new THREE.Quaternion();
  private a = new THREE.Vector3();

  constructor(sky: THREE.Texture | null) {
    const c = document.createElement("canvas");
    c.width = W * RES;
    c.height = ROWS * RES;
    this.g = c.getContext("2d")!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    const mats = surfaces(sky), kit = new Kit(), hand = new Kit(), UP = Math.PI / 2;
    const lit = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity });
    const glass = lit(0xffdfae, 0.75);
    const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, 0);
      parent.add(o);
      return o;
    };
    const box = (x: number, y: number, z: number, round = 0.006) => new RoundedBoxGeometry(x, y, z, 2, Math.min(round, x / 2.1, y / 2.1, z / 2.1));
    const rod = (a: number, b: number, l: number, sides = 14) => new THREE.CylinderGeometry(a, b, l, sides);
    const PAINT = 0x7d858b, DARK = 0x3a3f44, PAD = 0x34373b, BLACK = 0x17191c, STEEL = 0xb9c0c5;
    const r = this.root;

    // wipe the depth left by the scene, so ground or hull closer than the dashboard never cuts through it
    const wipe = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true }));
    wipe.position.z = -1;
    wipe.onBeforeRender = (gl) => {
      gl.state.buffers.depth.setMask(true); // clearing obeys the mask, and the glow before us turned it off
      gl.clearDepth();
    };
    r.add(wipe);

    // dashboard: a painted body under a padded, stitched hood that falls away toward the sides
    const brow = (drop: number) => {
      const s = new THREE.Shape();
      s.moveTo(-2.6, -0.36 - drop);
      s.lineTo(-1.02, -0.3 - drop);
      s.quadraticCurveTo(-0.84, -0.24 - drop, -0.66, -0.24 - drop);
      s.lineTo(0.66, -0.24 - drop);
      s.quadraticCurveTo(0.84, -0.24 - drop, 1.02, -0.3 - drop);
      s.lineTo(2.6, -0.36 - drop);
      return s;
    };
    const body = brow(0.004);
    body.lineTo(2.6, -1.4);
    body.lineTo(-2.6, -1.4);
    kit.on().add("paint", new THREE.ExtrudeGeometry(body, { depth: 0.25, bevelEnabled: false, curveSegments: 10 }), DARK, 0, 0, -1.5);
    const hoodLine = (x: number) => (Math.abs(x) < 0.66 ? -0.24 : -0.24 - 0.06 * clamp((Math.abs(x) - 0.66) / 0.36, 0, 1) ** 1.5);
    for (let n = 0; n < 34; n++) { // the roll along its edge, then a double row of thread just behind
      const x0 = -1.02 + n * 0.06, x = x0 + 0.03, a = Math.atan2(hoodLine(x0 + 0.06) - hoodLine(x0), 0.06);
      kit.add("leather", new THREE.CapsuleGeometry(0.0155, 0.06, 4, 10), PAD, x, hoodLine(x) + 0.006, -1.228, 0, 0, UP + a);
      kit.add("leather", box(0.064, 0.012, 0.27, 0.003), PAD, x, hoodLine(x) + 0.008, -1.36, 0, 0, a);
      for (const z of [-1.262, -1.272]) for (const k of [-0.021, -0.007, 0.007, 0.021]) kit.add("plastic", new THREE.CapsuleGeometry(0.0013, 0.008, 2, 5), 0xc0a37c, x + k, hoodLine(x + k) + 0.0155, z, 0, 0, UP + a);
    }
    for (const side of [-1, 1]) for (let n = 0; n < 11; n++) kit.add("plastic", box(0.2, 0.004, 0.006, 0.001), 0x0b0c0d, side * 0.45, -0.2235, -1.31 - n * 0.013); // warm-air vents against the glass
    kit.add("lit", box(1.3, 0.004, 0.004, 0.001), 0x8a6433, 0, -0.2515, -1.225); // the strip that lights the screens

    // the three screens in their frames, with keys along the bottom and a screw in every corner
    const panel = put(r, new THREE.PlaneGeometry(W / 1000, H / 1000), new THREE.MeshBasicMaterial({ map: this.tex, color: 0xd0d0d0, transparent: true }), 0, -0.378, -1.245);
    cut(panel.geometry, 0, 0, W, H);
    for (const [x, w] of SCREENS) {
      const cx = (x + w / 2 - W / 2) / 1000, half = w / 2000;
      for (const side of [-1, 1]) kit.add("plastic", box(0.009, 0.224, 0.014, 0.003), BLACK, cx + side * (half + 0.0045), -0.402, -1.238);
      kit.add("plastic", box(half * 2 + 0.018, 0.008, 0.014, 0.003), BLACK, cx, -0.2895, -1.238);
      kit.add("plastic", box(half * 2 + 0.018, 0.026, 0.016, 0.004), BLACK, cx, -0.5035, -1.238);
      for (let n = 0; n < 7; n++) {
        kit.add("plastic", box(0.03, 0.013, 0.008, 0.003), 0x43494e, cx + (n - 3) * (half / 4), -0.503, -1.228);
        kit.add("lit", box(0.012, 0.0016, 0.001, 0.0004), 0x5d7d88, cx + (n - 3) * (half / 4), -0.503, -1.2236);
      }
      for (const side of [-1, 1]) kit.screw(cx + side * (half - 0.004), -0.503, -1.2295);
    }

    // standby dials to either side, angled toward the seat
    for (const side of [-1, 1]) {
      const [x, z, turn] = [side * 0.79, -1.2, -side * 0.3];
      kit.on(x, -0.383, z, 0, turn, 0).add("paint", box(0.33, 0.185, 0.02), PAINT, 0, 0, -0.012);
      const dials = put(r, new THREE.PlaneGeometry(0.3, 0.16), panel.material, x, -0.383, z, 0, turn);
      dials.translateZ(0.001);
      cut(dials.geometry, side < 0 ? 0 : 320, H + 10, 300, 160);
      for (const k of [-1, 1]) {
        kit.add("steel", new THREE.TorusGeometry(0.067, 0.0055, 8, 40), STEEL, k * 0.075, 0, 0.003);
        for (const q of [-1, 1]) kit.screw(k * 0.153, q * 0.08, 0.001);
      }
    }

    // canopy frame: ribbed pillars with padding, bolts, a wiring run and a grab handle
    for (const side of [-1, 1]) {
      const from = new THREE.Vector3(side * 0.86, -0.34, -1.38), to = new THREE.Vector3(side * 0.68, 0.72, -0.98), len = from.distanceTo(to);
      const aim = new THREE.Object3D();
      aim.position.copy(from).lerp(to, 0.5);
      aim.up.set(side, 0, 0);
      aim.rotation.order = "YXZ";
      aim.lookAt(to);
      const e = aim.rotation; // along z: up the pillar; y: outward; x: across its face, toward or away from the seat
      const face = Math.sign(new THREE.Vector3(1, 0, 0).applyEuler(e).dot(aim.position)) * -1; // which way along x the seat is
      kit.on(aim.position.x, aim.position.y, aim.position.z, e.x, e.y, e.z);
      kit.add("paint", box(0.05, 0.085, len), PAINT);
      kit.add("paint", box(0.016, 0.03, len), 0x656c72, face * 0.03, 0.02, 0); // raised rib
      kit.add("leather", box(0.02, 0.034, len * 0.96, 0.009), PAD, face * 0.028, -0.02, 0);
      kit.add("plastic", box(0.06, 0.013, len), 0x0d0e10, 0, -0.048, 0); // rubber against the glass
      for (let n = 0; n < 15; n++) kit.add("steel", rod(0.0055, 0.0055, 0.005, 6), STEEL, face * 0.0395, 0.02, ((n + 0.5) / 15 - 0.5) * len, 0, 0, UP);
      for (const [off, c] of [[0.052, 0x1a1c1f], [0.066, 0x2b2f33], [0.078, 0x7a3a22]] as const) kit.add("plastic", rod(0.0058, 0.0058, len, 8), c, face * 0.012, off, 0, UP);
      for (let n = 0; n < 6; n++) kit.add("steel", box(0.022, 0.046, 0.012, 0.003), 0x8a9196, face * 0.014, 0.065, ((n + 0.5) / 6 - 0.5) * len);
      const grip = 0.13; // how far up the pillar the handle sits
      kit.add("plastic", new THREE.CapsuleGeometry(0.0115, 0.13, 4, 12), 0x1b1d20, face * 0.068, 0.0, grip, UP);
      for (const k of [-1, 1]) kit.add("steel", rod(0.007, 0.01, 0.045, 10), STEEL, face * 0.046, 0, grip + k * 0.078, 0, 0, UP);
      // side rail running back from the foot of the pillar
      kit.on(side * 1.02, -0.315, -1.12, 0, side * 0.55, 0).add("paint", box(0.07, 0.05, 0.7), PAINT).add("leather", box(0.075, 0.02, 0.68, 0.009), PAD, 0, 0.03, 0);
    }

    // overhead: the beam between the pillars and the switch panel hung under it
    kit.on().add("paint", box(2.3, 0.1, 0.16, 0.02), PAINT, 0, 0.6, -1.14);
    kit.add("paint", box(2.3, 0.022, 0.03, 0.006), 0x656c72, 0, 0.552, -1.2);
    kit.on(0, 0.5, -0.98, 0.62).add("paint", box(1.08, 0.23, 0.05, 0.012), DARK, 0, 0, -0.027);
    for (const side of [-1, 1]) kit.add("steel", box(0.012, 0.215, 0.028, 0.004), STEEL, side * 0.529, 0, 0.004);
    kit.plate(PLATES.over);
    for (const side of [-1, 1]) { // a reading lamp each side
      kit.on(side * 0.6, 0.47, -1.0, 0.5, side * -0.2).add("plastic", rod(0.018, 0.026, 0.04), BLACK, 0, 0, 0, UP).add("lit", rod(0.016, 0.016, 0.002), 0x6d675a, 0, 0, 0.0205, UP);
    }

    // side consoles, tipped toward the seat and running along its line of sight, so they never cover a screen. Each hand
    // control stands in the outer frame of its panel
    const stand = [-1, 1].map((side) => {
      const turn = -side * 0.655, foot = new THREE.Group();
      kit.on(side * Math.sin(0.655) * 1.2, -0.555, -Math.cos(0.655) * 1.2, -UP + 0.42, turn, 0);
      kit.add("paint", box(0.45, 0.47, 0.09, 0.012), PAINT, 0, 0, -0.048).plate(side < 0 ? PLATES.left : PLATES.right);
      const x = side * 0.022;
      for (const k of [-1, 1]) kit.add("plastic", box(0.005, 0.15, 0.002, 0.001), 0x08090a, x + k * 0.02, 0.07, 0.001);
      foot.position.copy(kit.spot(x, 0.075, 0));
      foot.rotation.y = turn;
      return foot;
    });

    // throttle: two levers joined under one grip, in their slots
    hand.on().add("steel", box(0.008, 0.13, 0.014, 0.003), STEEL, -0.02, 0.065, 0).add("steel", box(0.008, 0.13, 0.014, 0.003), STEEL, 0.02, 0.065, 0);
    for (const k of [-1, 1]) {
      hand.add("plastic", new THREE.CapsuleGeometry(0.0165, 0.026, 5, 14), BLACK, k * 0.0225, 0.143, 0, 0, 0, UP);
      for (let n = 0; n < 5; n++) hand.add("plastic", new THREE.TorusGeometry(0.0168, 0.0011, 5, 18), 0x2c3034, k * 0.0225 + (n - 2) * 0.006, 0.143, 0, 0, UP);
    }
    hand.add("plastic", box(0.012, 0.01, 0.008, 0.003), 0xa3271c, 0.032, 0.152, 0.0155).add("steel", rod(0.0035, 0.0035, 0.052, 8), STEEL, 0, 0.1, 0, 0, 0, UP);
    this.throttle = hand.build(mats);
    stand[0].add(this.throttle);
    // side-stick: bellows, a moulded grip with finger ridges, trigger, thumb hat and a red button
    for (let n = 0; n < 5; n++) hand.on().add("plastic", new THREE.TorusGeometry(0.034 - n * 0.0045, 0.0055, 8, 22), 0x1c1e21, 0, 0.004 + n * 0.0085, 0, UP);
    hand.add("steel", rod(0.009, 0.011, 0.04), STEEL, 0, 0.056, 0);
    hand.add("plastic", new THREE.CapsuleGeometry(0.0195, 0.075, 6, 16), BLACK, 0, 0.118, 0, 0.14);
    for (let n = 0; n < 4; n++) hand.add("plastic", new THREE.TorusGeometry(0.0192, 0.0022, 6, 20), 0x25282b, 0, 0.09 + n * 0.014, -0.004 + n * 0.002, UP + 0.14);
    hand.add("plastic", box(0.034, 0.012, 0.05, 0.005), BLACK, 0, 0.076, 0.004, 0.14);
    hand.add("plastic", box(0.044, 0.03, 0.04, 0.011), 0x1f2225, 0, 0.168, 0.008, 0.14);
    hand.add("steel", rod(0.006, 0.0075, 0.007, 12), 0x8b9297, -0.009, 0.1865, 0.01, 0.14).add("plastic", rod(0.0058, 0.0058, 0.006, 12), 0xb02a1e, 0.011, 0.1865, 0.013, 0.14);
    hand.add("plastic", box(0.008, 0.026, 0.01, 0.003), 0xb88a2a, 0, 0.148, -0.023, 0.3);
    this.stick = hand.build(mats);
    stand[1].add(this.stick);
    // gear lever: a wheel on an arm, so you know it by touch; it follows the landing gear
    hand.on().add("steel", box(0.008, 0.075, 0.008, 0.002), STEEL, 0, 0.04, 0).add("plastic", rod(0.017, 0.017, 0.013, 20), 0x0e0f11, 0, 0.085, 0, 0, 0, UP).add("steel", rod(0.008, 0.008, 0.0145, 14), STEEL, 0, 0.085, 0, 0, 0, UP);
    this.gear = hand.build(mats);
    this.gear.position.set(-0.645, -0.43, -1.2);
    kit.on(-0.645, -0.425, -1.215).add("paint", box(0.034, 0.12, 0.02), PAINT).add("plastic", box(0.011, 0.1, 0.002, 0.001), 0x08090a, 0, 0, 0.0105);
    r.add(kit.build(mats), ...stand, this.gear);

    // head-up glass on its two arms
    kit.on(0, -0.085, -1.37, -0.2);
    for (const side of [-1, 1]) kit.add("steel", box(0.009, 0.2, 0.012, 0.003), 0x8a9196, side * 0.232, -0.075, 0).screw(side * 0.232, 0.005, 0.0075).screw(side * 0.232, -0.1, 0.0075);
    kit.add("plastic", box(0.2, 0.03, 0.05, 0.008), BLACK, 0, -0.163, 0.03);
    r.add(kit.build(mats));
    const pane = put(r, new THREE.PlaneGeometry(0.46, 0.3), lit(0xffdfb8, 0.0015), 0, -0.085, -1.37, -0.2);
    const rim = put(r, new THREE.PlaneGeometry(0.46, 0.0018), lit(0xffe9cc, 0.22), 0, 0.062, -1.3995, -0.2);

    // the windscreen: dust that catches the star, and the screens' faint reflection
    this.dust = grime();
    put(r, new THREE.PlaneGeometry(5, 2.5), this.dust, 0, 0.3, -1.52);
    const ghost = new THREE.PlaneGeometry(1.5, 0.29);
    cut(ghost, 0, 0, W, H);
    put(r, ghost.scale(1, -1, 1), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, opacity: 0.012, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0, -0.09, -1.5);

    // on the glass: a fixed mark for the nose, and a ring for the way you are actually drifting
    const nose = new THREE.Group();
    const bar = (x: number, y: number) => new THREE.PlaneGeometry(x, y);
    for (const side of [-1, 1]) put(nose, bar(0.05, 0.003), glass, side * 0.055, 0, 0);
    put(nose, bar(0.005, 0.005), glass, 0, 0, 0);
    nose.position.z = -2;
    this.path = new THREE.Group();
    put(this.path, new THREE.RingGeometry(0.018, 0.0215, 24), glass, 0, 0, 0);
    for (const side of [-1, 1]) put(this.path, bar(0.022, 0.003), glass, side * 0.031, 0, 0);
    put(this.path, bar(0.003, 0.016), glass, 0, 0.028, 0);
    this.marks.add(nose, this.path);
    r.add(this.marks);

    r.traverse((o) => {
      o.renderOrder = ORDER;
      o.frustumCulled = false;
      if (o instanceof THREE.Mesh) this.mats.set(o.material, o.material.opacity);
    });
    wipe.renderOrder = ORDER - 1;
    pane.renderOrder = rim.renderOrder = ORDER + 1; // glass last, over everything behind it
    r.scale.setScalar(SCALE);
  }

  /** Every frame: hold the cabin round the pilot and move the hand controls. `head` and `gaze` are how far the pilot has leaned (metres)
   *  and turned from dead ahead. `drift` is the velocity in the craft's frame, m/s. `to` points at the star, whose light is `light`.
   *  Boost widens the lens past its usual `fov`: the cabin is stretched to match, so only the view outside changes. */
  pose(cam: THREE.PerspectiveCamera, fov: number, thrust: number, rate: THREE.Vector3, drift: THREE.Vector3, head: THREE.Vector3, gaze: THREE.Quaternion, to: THREE.Vector3, light: THREE.Color) {
    this.root.quaternion.copy(cam.quaternion).multiply(this.inv.copy(gaze).invert());
    sun.uSun.value.copy(to).applyQuaternion(this.inv.copy(cam.quaternion).invert());
    sun.uSunColor.value.copy(light);
    const tan = (deg: number) => Math.tan((deg * Math.PI) / 360), wide = tan(cam.fov) / tan(fov);
    this.root.scale.set(SCALE * wide, SCALE * wide, SCALE);
    this.root.position.set(-head.x, RAISE * wide - head.y, -head.z).multiplyScalar(SCALE).applyQuaternion(this.root.quaternion).add(cam.position);
    this.marks.position.set(head.x / wide, head.y / wide - RAISE, head.z); // the marks are at infinity: they stay true however the head moves
    this.throttle.rotation.x += (0.45 - clamp(thrust, 0, 2) * 0.45 - this.throttle.rotation.x) * 0.15;
    this.stick.rotation.set(rate.x * 0.4, rate.y * 0.5, rate.z * 0.35);
    const v = drift.length();
    this.path.visible = v > 0.5 && drift.z < -0.3 * v; // only when you are moving roughly forward
    if (this.path.visible) this.path.position.set(drift.x / wide, drift.y / wide, drift.z).multiplyScalar(2 / v);
  }

  /** Ten times a second: redraw the screens. */
  draw(f: Flight) {
    const g = this.g, now = performance.now() / 1000, L = this.last;
    // closing speed on the nearest planet, from how its altitude changes
    const dt = now - L.t;
    if (f.near?.i !== L.i || dt > 1) L.closing = 0;
    else if (dt > 0) L.closing += ((L.alt - f.alt) / dt - L.closing) * 0.4;
    L.t = now;
    L.alt = f.alt;
    L.i = f.near?.i ?? -1;
    const tooFast = f.alt < 500 && L.closing > f.landSpeed;

    g.setTransform(RES, 0, 0, RES, 0, 0);
    g.fillStyle = "#0d0f12";
    g.fillRect(0, 0, W, ROWS);
    this.lights(f, tooFast);
    this.gear.rotation.x = 1.1 + f.gear * 0.85; // up while stowed, down with the wheels
    this.dials(f);
    this.screen(...SCREENS[0], "Flight", () => this.flight(f, L.closing, tooFast));
    this.screen(...SCREENS[1], f.port.dist < 1500 && f.state !== "landed" ? "Docking" : "Attitude", () => this.attitude(f));
    this.screen(...SCREENS[2], "Navigation", () => this.scope(f));
    this.tex.needsUpdate = true;
  }

  /** 0 gone, 1 solid: the cabin melts away as the camera leaves the seat. */
  fade(k: number) {
    if (k === this.shown) return;
    this.shown = k;
    this.mats.forEach((base, m) => (m.opacity = base * k));
    this.dust.uniforms.uShow.value = k;
  }

  dispose() {
    this.tex.dispose();
  }

  private text(s: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = "left") {
    const g = this.g;
    g.font = `500 ${size}px Jost, sans-serif`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(s, x, y);
  }

  /** A framed glass screen; `draw` works in its own 0,0 → w,196 space and cannot spill out. */
  private screen(x: number, w: number, title: string, draw: () => void) {
    const g = this.g, y = 36, h = 196;
    g.save();
    g.translate(x, y);
    g.fillStyle = "#2a2e33";
    g.fillRect(-5, -5, w + 10, h + 10);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = "#04090d";
    g.fillRect(0, 0, w, h);
    draw();
    this.text(title.toUpperCase(), 10, 18, 12, DIM);
    g.restore();
  }

  /** Standby dials: the same flight on four plain needles. Speed, height and pull run from fine to coarse, ten times a mark. */
  private dials(f: Flight) {
    const g = this.g, tens = (v: number, from: number, marks: number) => clamp(Math.log10(Math.max(v, from) / from) / marks, 0, 1);
    const dial = (x: number, title: string, unit: string, k: number, marks: string[], color = INK) => {
      const cx = x + 75, cy = H + 90, R = 62, at = (q: number) => (-225 + q * 270) * (Math.PI / 180);
      const face = g.createRadialGradient(cx, cy - 20, 8, cx, cy, R);
      face.addColorStop(0, "#14191d");
      face.addColorStop(1, "#05070a");
      g.fillStyle = face;
      g.beginPath();
      g.arc(cx, cy, R + 3, 0, Math.PI * 2);
      g.fill();
      const n = (marks.length - 1) * 5;
      g.strokeStyle = "#dfeaee";
      for (let i = 0; i <= n; i++) {
        const a = at(i / n), big = i % 5 === 0;
        g.lineWidth = big ? 2 : 1;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (R - 2), cy + Math.sin(a) * (R - 2));
        g.lineTo(cx + Math.cos(a) * (R - (big ? 11 : 7)), cy + Math.sin(a) * (R - (big ? 11 : 7)));
        g.stroke();
        if (big) this.text(marks[i / 5], cx + Math.cos(a) * (R - 21), cy + Math.sin(a) * (R - 21) + 4, 11, "#dfeaee", "center");
      }
      this.text(title.toUpperCase(), cx, cy + 34, 10, "#dfeaee", "center");
      this.text(unit, cx, cy + 46, 9, DIM, "center");
      const a = at(k);
      g.strokeStyle = color;
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(cx - Math.cos(a) * 12, cy - Math.sin(a) * 12);
      g.lineTo(cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14));
      g.stroke();
      g.fillStyle = "#23282c";
      g.beginPath();
      g.arc(cx, cy, 7, 0, Math.PI * 2);
      g.fill();
    };
    g.fillStyle = "#2b3035";
    g.fillRect(0, H, W, ROWS - H);
    dial(0, "Speed", "m/s", tens(f.speed, 1, 4), ["1", "10", "100", "1k", "10k"]);
    dial(150, "Fuel", "%", f.fuel, ["0", "25", "50", "75", "100"], f.fuelLow ? BAD : INK);
    dial(320, "Height", "km", f.near && f.state !== "landed" ? tens(f.alt, 10, 4) : 0, ["0", ".1", "1", "10", "100"]);
    dial(470, "Pull", "m/s²", tens(f.pull, 0.01, 4), [".01", ".1", "1", "10", "100"], f.starClose ? BAD : INK);
  }

  /** Annunciators: lit only while the thing they name is true. */
  private lights(f: Flight, tooFast: boolean) {
    const g = this.g;
    const rows: [string, boolean, string][] = [
      [f.gear > 0 && f.gear < 1 ? "Gear moving" : "Gear down", f.gear > 0, f.gear < 1 ? WARN : GOOD],
      ["Landed", f.state === "landed", GOOD],
      ["Docked", f.state === "docked", GOOD],
      ["Dock assist", f.assisting || f.state === "auto", GOOD],
      ["Boost", f.boost, WARN],
      [f.state === "docked" && f.fuel < 1 ? "Refuelling" : "Fuel low", f.fuelLow || (f.state === "docked" && f.fuel < 1), f.state === "docked" ? GOOD : BAD],
      ["Too fast", tooFast, BAD],
      ["Star pull", f.starClose, BAD],
    ];
    const w = (W - 28) / rows.length;
    rows.forEach(([name, on, color], i) => {
      const x = 14 + i * w;
      g.fillStyle = on ? color : "#1a1f24";
      g.fillRect(x + 2, 5, w - 4, 20);
      this.text(name.toUpperCase(), x + w / 2, 20, 13, on ? "#0b0a10" : "rgba(198,245,255,0.45)", "center");
    });
  }

  private flight(f: Flight, closing: number, tooFast: boolean) {
    const g = this.g;
    this.text(f.speed < 100 ? f.speed.toFixed(1) : Math.round(f.speed).toLocaleString("en"), 10, 70, 46);
    this.text("m/s", 12, 90, 14, DIM);
    // engine power, with the part past full thrust (boost) in amber
    const bar = (y: number, name: string, full: number, shown: string, color: string) => {
      this.text(name, 10, y, 12, DIM);
      this.text(shown, 152, y, 15, INK, "right");
      for (let i = 0, seg = 16; i < seg; i++) {
        g.fillStyle = full > i / seg ? color : "#15222a";
        g.fillRect(10 + i * 9, y + 7, 7, 14);
      }
    };
    bar(116, "POWER", clamp(f.thrust, 0, 1), `${Math.round(f.thrust * 100)}%`, f.boost ? WARN : GOOD);
    bar(158, "FUEL", f.fuel, `${f.fuel > 0 ? Math.max(1, Math.floor(f.fuel * 100)) : 0}%`, f.fuelLow ? BAD : GOOD);
    const row = (y: number, k: string, v: string, color = INK) => (this.text(k, 178, y, 13, DIM), this.text(v, 410, y, 17, color, "right"));
    const landed = f.state === "landed", secs = closing > 0.5 ? f.alt / closing : Infinity;
    row(48, "Nearest", f.near?.name ?? "—");
    row(80, "Altitude", f.near ? (landed ? "on the ground" : km(f.alt)) : "—");
    row(112, "Closing", landed || !f.near ? "—" : `${closing > 0 ? "+" : "−"}${Math.abs(closing).toFixed(Math.abs(closing) < 100 ? 1 : 0)} m/s`, tooFast ? BAD : INK);
    row(144, "Contact in", landed || secs > 5940 ? "—" : secs < 90 ? `${Math.round(secs)} s` : `${Math.round(secs / 60)} min`, secs < 20 && !landed ? WARN : INK);
    row(176, "Its pull", `${f.pull.toFixed(f.pull < 0.1 ? 3 : 1)} m/s²`);
  }

  /** Horizon of the nearest planet when you are near it, of the orbits' plane otherwise; docking guide over it at the port. */
  private attitude(f: Flight) {
    const g = this.g, cx = 168, cy = 98, ground = f.near && f.alt / f.metres < f.near.r * 2;
    const up = ground ? this.a.copy(f.pos).sub(f.near!.pos).normalize() : this.a.set(0, 1, 0);
    up.applyQuaternion(this.inv.copy(f.q).invert()); // "up" as the pilot sees it
    const pitch = (Math.asin(clamp(-up.z, -1, 1)) * 180) / Math.PI, roll = Math.atan2(up.x, up.y), px = 2.4; // px per degree
    g.save();
    g.translate(cx, cy);
    g.rotate(roll);
    g.translate(0, pitch * px);
    g.fillStyle = "#0d2c44";
    g.fillRect(-400, -800, 800, 800);
    g.fillStyle = ground ? "#3a2b1c" : "#101a20";
    g.fillRect(-400, 0, 800, 800);
    g.fillStyle = INK;
    g.fillRect(-400, -1, 800, 2);
    for (let d = -90; d <= 90; d += 10) {
      if (!d || Math.abs(d - pitch) > 38) continue;
      const w = d % 30 ? 18 : 36;
      g.fillStyle = DIM;
      g.fillRect(-w, -d * px - 0.5, w * 2, 1.5);
      if (w > 18) this.text(String(Math.abs(d)), w + 6, -d * px + 4, 11, DIM);
    }
    g.restore();
    g.strokeStyle = WARN; // the craft
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx - 48, cy), g.lineTo(cx - 18, cy), g.lineTo(cx - 10, cy + 8);
    g.moveTo(cx + 48, cy), g.lineTo(cx + 18, cy), g.lineTo(cx + 10, cy + 8);
    g.stroke();
    if (f.port.dist < 1500 && f.state !== "landed") {
      // fly toward the cross: it sits where the port's axis is, full scale 100 m
      const on = Math.hypot(f.port.sx, f.port.sy) < 15 && f.port.align < 15, c = on ? GOOD : INK;
      const x = cx + clamp(f.port.sx / 100, -1, 1) * 80, y = cy - clamp(f.port.sy / 100, -1, 1) * 80;
      g.strokeStyle = c;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, 26, 0, Math.PI * 2);
      g.moveTo(x - 14, y), g.lineTo(x + 14, y), g.moveTo(x, y - 14), g.lineTo(x, y + 14);
      g.stroke();
      this.text(`Port ${km(f.port.dist)}`, 326, 18, 14, c, "right");
      this.text(`${f.port.align.toFixed(1)}° off`, 326, 187, 13, c, "right");
    } else this.text(`Pitch ${Math.round(pitch)}°`, 326, 18, 14, INK, "right");
    this.text(ground ? `Horizon: ${f.near!.name}` : "Horizon: orbit plane", 10, 187, 12, DIM);
  }

  /** The system from above, your nose up, log range so the nearest and the farthest both fit. */
  private scope(f: Flight) {
    const g = this.g, cx = 118, cy = 102, R = 84, far = 400_000;
    const rr = (m: number) => (Math.log10(1 + m / 500) / Math.log10(1 + far / 500)) * R;
    g.strokeStyle = "rgba(198,245,255,0.2)";
    g.lineWidth = 1;
    for (const [m, label] of [[1e3, "1"], [1e4, "10"], [1e5, "100 km"]] as const) {
      g.beginPath();
      g.arc(cx, cy, rr(m), 0, Math.PI * 2);
      g.stroke();
      this.text(label, cx + rr(m) * 0.71 + 2, cy + rr(m) * 0.71 + 9, 9, DIM);
    }
    this.inv.copy(f.q).invert();
    const plot = (pos: THREE.Vector3, color: string, size: number, name: string) => {
      const d = this.a.copy(pos).sub(f.pos), m = d.length() * f.metres;
      d.applyQuaternion(this.inv);
      const flat = Math.hypot(d.x, d.z) || 1, r = Math.min(R + 4, rr(m)), x = cx + (d.x / flat) * r, y = cy + (d.z / flat) * r;
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, size, 0, Math.PI * 2);
      g.fill();
      this.text(name, x + size + 3, y + 4, 12, INK);
      return m;
    };
    const list: [string, string, number][] = f.bodies.map((b) => [letter(b), b.color, plot(b.pos, b.color, 4, letter(b)) - b.r * f.metres]);
    list.push(["Station", GOOD, plot(f.home, GOOD, 3, "Stn")]);
    plot(STAR, "#fff2c4", 6, "");
    g.fillStyle = INK; // you, nose up
    g.beginPath();
    g.moveTo(cx, cy - 8), g.lineTo(cx + 5, cy + 6), g.lineTo(cx - 5, cy + 6);
    g.fill();
    // the closest places to go, nearest first
    list.sort((a, b) => a[2] - b[2]);
    list.slice(0, 6).forEach(([name, color, m], i) => {
      const y = 44 + i * 27;
      g.fillStyle = color;
      g.fillRect(240, y - 10, 8, 10);
      this.text(name === "Station" ? name : `Planet ${name}`, 256, y, 15);
      this.text(km(Math.max(0, m)), 410, y, 15, i ? DIM : INK, "right");
    });
  }
}
