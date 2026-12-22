// The ring station, in station units: hub and docking arm forward (+Z), a ring of twelve modules on four spokes, a truss
// spine aft with cargo, radiators, four solar wings, tanks and engines. Hundreds of small parts, merged to one mesh per surface.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { add, ball, box, canvasTex, cyl, lathe, type Mats, PORT_Z, SS } from "./ship.ts";

const R = 0.42, PODS = 12, X = Math.PI / 2, TAU = Math.PI * 2;
let seed = 41;
const rnd = (a = 0, b = 1) => a + ((((seed = (seed * 16807) % 2147483647) - 1) / 2147483646) * (b - a));
const torus = (r: number, tube: number, sides = 6, seg = 48) => new THREE.TorusGeometry(r, tube, sides, seg);

// ---------- surfaces only the station has ----------
type Own = ReturnType<typeof surfaces>;
let own: Own | null = null;
function surfaces(m: Mats) {
  // decks of windows: some lit, some dim, some dark. One layout drawn twice, as paint and as light
  const COLS = 64, ROWS = 8, lit = Array.from({ length: COLS * ROWS }, () => rnd());
  for (let i = 1; i < lit.length; i++) if (rnd() < 0.45) lit[i] = lit[i - 1]; // a room has several windows
  const decks = (light: boolean) => canvasTex(1024, (g, s) => {
    g.fillStyle = light ? "#000" : "#5d6165";
    g.fillRect(0, 0, s, s);
    const w = s / COLS, h = s / ROWS;
    for (let y = 0; y < ROWS; y++) {
      if (!light) (g.fillStyle = "rgba(20,21,23,0.7)"), g.fillRect(0, y * h, s, 3);
      for (let x = 0; x < COLS; x++) {
        const k = lit[y * COLS + x];
        g.fillStyle = !light ? "#15181b" : k < 0.3 ? "#05070a" : k < 0.5 ? "#4a3a24" : k < 0.93 ? `hsl(${34 + k * 8}, 82%, ${48 + k * 24}%)` : "#b9d4ef";
        g.fillRect(x * w + w * 0.22, y * h + h * 0.3, w * 0.56, h * 0.4);
      }
    }
  });
  // glasshouse: rows of planting seen through panes, under grow lights
  const garden = canvasTex(512, (g, s) => {
    g.fillStyle = "#070d08";
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < 4; y++) {
      const top = (y * s) / 4;
      for (let i = 0; i < 420; i++) {
        g.fillStyle = `hsl(${88 + rnd(-22, 34)}, ${rnd(28, 58)}%, ${rnd(8, 30)}%)`;
        g.beginPath();
        g.ellipse(rnd(0, s), top + rnd(44, 122), rnd(2, 9), rnd(2, 6), rnd(0, 3), 0, TAU);
        g.fill();
      }
      const glow = g.createLinearGradient(0, top + 8, 0, top + 70);
      glow.addColorStop(0, "rgba(255,236,214,0.5)");
      glow.addColorStop(1, "rgba(255,200,170,0)");
      g.fillStyle = glow;
      g.fillRect(0, top + 8, s, 62);
      g.fillStyle = "#ffeedd";
      for (let x = 10; x < s; x += 64) g.fillRect(x, top + 8, 44, 4);
    }
    g.strokeStyle = "#8f9692";
    g.lineWidth = 3;
    g.beginPath();
    for (let p = 0; p <= s; p += 64) (g.moveTo(p, 0), g.lineTo(p, s));
    for (let p = 0; p <= s; p += 128) (g.moveTo(0, p), g.lineTo(s, p));
    g.stroke();
  });
  const plates = (o: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial({ map: m.skin.map, bumpMap: m.skin.bumpMap, bumpScale: 0.5, roughnessMap: m.skin.roughnessMap, roughness: 1, ...o });
  return {
    shell: plates({ color: 0xe4e4df, metalness: 0.35 }),
    shade: plates({ color: 0x6a6f76, metalness: 0.5 }),
    deck: new THREE.MeshStandardMaterial({ map: decks(false), emissiveMap: decks(true), emissive: 0xffffff, emissiveIntensity: 1.15, metalness: 0.3, roughness: 0.5, side: THREE.DoubleSide }),
    garden: new THREE.MeshStandardMaterial({ color: 0x666666, map: garden, emissiveMap: garden, emissive: 0xffffff, emissiveIntensity: 0.75, metalness: 0.2, roughness: 0.25 }),
    bowl: new THREE.MeshStandardMaterial({ color: 0xd6d7d2, metalness: 0.15, roughness: 0.6, side: THREE.DoubleSide }),
    pool: new THREE.MeshBasicMaterial({ color: 0xffc98a, map: m.flare.map, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }), // lamplight lying on the hull
    chase: new THREE.MeshBasicMaterial({ color: 0xffe2b0 }),
  };
}

/** Merge everything under `g` into one mesh per material. Plated surfaces get their plates at one size on every part. */
function fuse(g: THREE.Group, plated: THREE.Material[]) {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert(), bins = new Map<THREE.Material, THREE.BufferGeometry[]>();
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo: THREE.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, mat = o.material as THREE.Material;
    geo.applyMatrix4(inv.clone().multiply(o.matrixWorld));
    if (plated.includes(mat)) {
      const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv, k = 3.2;
      for (let i = 0; i < p.count; i += 3) { // one projection per triangle, or plates smear where a curve turns a corner
        const a = [0, 1, 2].map((c) => Math.abs(n.getComponent(i, c) + n.getComponent(i + 1, c) + n.getComponent(i + 2, c)));
        const [u, v] = a[0] >= a[1] && a[0] >= a[2] ? [2, 1] : a[1] >= a[2] ? [0, 2] : [0, 1];
        for (let j = i; j < i + 3; j++) uv.setXY(j, p.getComponent(j, u) * k, p.getComponent(j, v) * k);
      }
    }
    const bin = bins.get(mat);
    bin ? bin.push(geo) : bins.set(mat, [geo]);
  });
  g.clear();
  for (const [mat, list] of bins) {
    g.add(new THREE.Mesh(mergeGeometries(list), mat));
    list.forEach((x) => x.dispose());
  }
  return g;
}

/** Windows round a drum (axis Y): `rows` decks high, `cols` windows about. */
function band(r: number, h: number, rows: number, cols: number) {
  const g = cyl(r, r, h, 48, true), uv = g.attributes.uv, from = Math.floor(rnd(0, 8)) / 8, turn = Math.floor(rnd(0, 64)) / 64;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, turn + (uv.getX(i) * cols) / 64, from + (uv.getY(i) * rows) / 8);
  return g;
}
/** Windows on a flat ring facing along Z, or round a short barrel: from radius a at z = za to radius b at z = zb. */
function deckRing(a: number, za: number, b: number, zb: number, cols: number) {
  const g = new THREE.LatheGeometry([new THREE.Vector2(a, za), new THREE.Vector2(b, zb)], 144), uv = g.attributes.uv;
  g.rotateX(X);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * cols) / 64, 0.25 + uv.getY(i) / 8);
  return g;
}

/** Open girder along Z: four rods, square frames and a diagonal on every face of every bay. */
function girder(parent: THREE.Object3D, rods: THREE.Material, braces: THREE.Material, z0: number, z1: number, w: number, t: number) {
  const n = Math.max(1, Math.round((z1 - z0) / w)), bay = (z1 - z0) / n, h = w / 2;
  for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(parent, cyl(t, t, z1 - z0, 6), rods, x * h, y * h, (z0 + z1) / 2, X);
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) {
    const z = z0 + i * bay;
    add(parent, box(w, t, t), braces, 0, s * h, z);
    add(parent, box(t, w, t), braces, s * h, 0, z);
    if (i === n) continue;
    const d = Math.hypot(w, bay), a = Math.atan2(w, bay) * (i % 2 ? 1 : -1);
    add(parent, box(t * 0.8, t * 0.8, d), braces, 0, s * h, z + bay / 2, 0, a, 0);
    add(parent, box(t * 0.8, t * 0.8, d), braces, s * h, 0, z + bay / 2, a, 0, 0);
  }
}

// ---------- the ring's modules: local x points out from the hub, y along the ring, z along the spin axis ----------
function habitat(m: Mats, o: Own) {
  const g = new THREE.Group();
  add(g, cyl(0.049, 0.049, 0.118, 40), o.shell);
  for (const s of [-1, 1]) {
    add(g, band(0.0498, 0.03, 3, 58), o.deck, 0, s * 0.027, 0);
    add(g, cyl(s > 0 ? 0.03 : 0.052, s > 0 ? 0.052 : 0.03, 0.016, 40), o.shade, 0, s * 0.066, 0); // shouldered ends
    add(g, torus(0.0508, 0.0016), o.shade, 0, s * 0.0435, 0, X);
    add(g, torus(0.0508, 0.0016), o.shade, 0, s * 0.0105, 0, X);
    add(g, cyl(0.02, 0.026, 0.012, 24), m.steel, 0, s * 0.078, 0, s > 0 ? 0 : Math.PI);
  }
  add(g, cyl(0.0496, 0.0496, 0.006, 40, true), m.accent, 0, 0.0, 0); // a painted band
  for (let i = 0; i < 5; i++) { // service pipes and boxes between the decks
    const a = rnd(0, TAU);
    add(g, cyl(0.0012, 0.0012, 0.11, 6), m.steel, Math.cos(a) * 0.0512, 0, Math.sin(a) * 0.0512);
    add(g, box(0.006, 0.012, 0.012), o.shade, Math.cos(a + 0.2) * 0.051, rnd(-0.04, 0.04), Math.sin(a + 0.2) * 0.051, 0, -a - 0.2, 0);
  }
  // roof: hatch, antenna farm and a lamp
  add(g, cyl(0.014, 0.017, 0.008, 20), o.shade, 0.052, 0, 0, 0, 0, -X);
  add(g, cyl(0.0011, 0.0016, 0.062, 6), m.steel, 0.085, 0, 0, 0, 0, -X);
  for (const [y, z, l] of [[0.012, 0.014, 0.03], [-0.016, 0.01, 0.022], [0.006, -0.018, 0.026]]) add(g, cyl(0.0006, 0.0006, l, 5), m.steel, 0.05 + l / 2, y, z, 0, 0, -X);
  add(g, ball(0.0026), m.red, 0.117, 0, 0);
  for (const s of [-1, 1]) { // a lamp over each end, and its light down the wall
    add(g, box(0.004, 0.005, 0.005), m.window, 0, s * 0.054, 0.0515);
    add(g, new THREE.PlaneGeometry(0.034, 0.026), o.pool, 0, s * 0.05, 0.0522);
  }
  return fuse(g, [o.shell, o.shade]);
}

function lab(m: Mats, o: Own) {
  const g = new THREE.Group();
  add(g, cyl(0.041, 0.041, 0.112, 8), o.shell, 0, 0, 0, 0, Math.PI / 8);
  add(g, cyl(0.0425, 0.0425, 0.034, 8), m.foil, 0, -0.028, 0, 0, Math.PI / 8);
  for (const y of [-0.0585, 0.0585]) add(g, cyl(0.045, 0.045, 0.007, 8), o.shade, 0, y, 0, 0, Math.PI / 8);
  for (const y of [-0.0455, -0.01, 0.034]) add(g, cyl(0.0435, 0.0435, 0.0028, 8), o.shade, 0, y, 0, 0, Math.PI / 8);
  const strip = band(0.0418, 0.011, 1, 40);
  add(g, strip, o.deck, 0, 0.0225, 0);
  // cupola: a dome of glass with its ribs, looking forward
  add(g, cyl(0.017, 0.02, 0.008, 24), o.shade, 0, 0.012, 0.041, X);
  add(g, new THREE.SphereGeometry(0.0155, 20, 10, 0, TAU, 0, X), m.glass, 0, 0.012, 0.044, X);
  for (let i = 0; i < 3; i++) add(g, new THREE.TorusGeometry(0.0157, 0.0006, 5, 20, Math.PI).rotateX(X).rotateZ((i * Math.PI) / 3), m.steel, 0, 0.012, 0.044);
  add(g, torus(0.0158, 0.0011, 6, 28), m.window, 0, 0.012, 0.0452);
  // experiment racks on the outside, each on its own pallet
  for (const [y, z] of [[0.036, 0.018], [0.0, -0.016], [-0.044, 0.016]]) {
    add(g, box(0.004, 0.024, 0.03), m.steel, 0.041, y, z);
    for (let i = 0; i < 4; i++) add(g, box(rnd(0.005, 0.013), 0.009, 0.011), [m.white, m.foil, o.shade, m.accent][Math.floor(rnd(0, 4))], 0.046, y + (i % 2 ? 0.006 : -0.006), z + (i < 2 ? 0.007 : -0.007));
  }
  // radiator on a stub mast, with its two feed pipes
  add(g, cyl(0.0022, 0.0022, 0.05, 8), m.steel, 0.063, 0.018, 0, 0, 0, X);
  for (let i = 0; i < 4; i++) add(g, box(0.011, 0.0012, 0.062), m.white, 0.061 + i * 0.0125, 0.0195, 0);
  for (const z of [-0.029, 0.029]) add(g, cyl(0.0011, 0.0011, 0.052, 6), m.steel, 0.079, 0.021, z, 0, 0, X);
  // a small dish on the far side
  add(g, cyl(0.001, 0.001, 0.02, 6), m.steel, 0.048, -0.02, -0.02, 0, 0, X);
  add(g, lathe([[0.001, 0], [0.008, 0.0015], [0.0125, 0.005]], 20, true), o.bowl, 0.058, -0.02, -0.02, 0, 0.6, 0);
  return fuse(g, [o.shell, o.shade, m.foil]);
}

function greenhouse(m: Mats, o: Own) {
  const g = new THREE.Group(), glass = cyl(0.045, 0.045, 0.104, 6, true), uv = glass.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3);
  add(g, glass, o.garden);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    add(g, cyl(0.0017, 0.0017, 0.108, 6), m.white, Math.sin(a) * 0.0455, 0, Math.cos(a) * 0.0455);
  }
  for (const y of [-0.026, 0, 0.026]) add(g, new THREE.TorusGeometry(0.0455, 0.0011, 5, 6), m.white, 0, y, 0, X, 0, X);
  for (const s of [-1, 1]) {
    add(g, cyl(0.048, 0.048, 0.007, 6), o.shade, 0, s * 0.0545, 0);
    add(g, cyl(s > 0 ? 0.026 : 0.046, s > 0 ? 0.046 : 0.026, 0.014, 6), o.shell, 0, s * 0.065, 0);
    for (let i = 0; i < 6; i++) { // shutters folded back at the ends
      const a = (i / 6) * TAU + Math.PI / 6;
      add(g, box(0.03, 0.013, 0.0016), m.white, Math.sin(a) * 0.0415, s * 0.045, Math.cos(a) * 0.0415, 0, a, 0);
    }
  }
  for (const z of [-0.022, 0.022]) add(g, cyl(0.005, 0.005, 0.06, 12), m.foil, -0.044, 0, z); // water
  return fuse(g, [o.shell, o.shade, m.foil]);
}

// ---------- the whole station ----------
export function buildStation(m: Mats) {
  const o = (own ??= surfaces(m));
  seed = 41; // the same station at every star
  const root = new THREE.Group(), spin = new THREE.Group(), strobes: THREE.Object3D[] = [], pods: THREE.Object3D[] = [];
  const out = (a: number, r: number, z = 0) => new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
  const k = new THREE.Group(); // everything that turns and never comes loose, merged at the end

  // hub drum: two decks of windows, frames, handrails, and the clutter of years
  add(k, cyl(0.074, 0.074, 0.13, 72), o.shell, 0, 0, 0, X);
  for (const z of [-0.04, 0.04]) add(k, band(0.0748, 0.024, 2, 96), o.deck, 0, 0, z, X);
  for (const z of [-0.062, -0.0255, 0.0255, 0.062]) add(k, torus(0.0752, 0.0022, 8, 72), o.shade, 0, 0, z);
  for (const z of [-0.0545, 0.0545]) add(k, torus(0.0768, 0.0006, 5, 72), m.steel, 0, 0, z);
  for (let i = 0; i < 46; i++) {
    const a = rnd(0, TAU), z = rnd(-0.02, 0.02), t = rnd(0.002, 0.006);
    if (Math.abs(Math.sin(2 * (a - Math.PI / 12))) < 0.5) continue; // clear of the spokes
    const b = add(k, box(t, rnd(0.004, 0.016), rnd(0.004, 0.014)), rnd() < 0.5 ? o.shade : rnd() < 0.6 ? o.shell : m.steel, 0, 0, 0, 0, 0, a);
    b.position.copy(out(a, 0.074 + t / 2, z));
  }
  for (const a of [Math.PI / 3, Math.PI * 1.33]) { // its name, painted across the plates
    add(k, new THREE.CylinderGeometry(0.0757, 0.0757, 0.03, 24, 1, true, a, 1.15), m.decal, 0, 0, 0, X);
  }
  add(k, cyl(0.045, 0.074, 0.03, 72), o.shell, 0, 0, 0.08, X);
  add(k, cyl(0.074, 0.05, 0.03, 72), o.shade, 0, 0, -0.08, X);
  for (let i = 0; i < 12; i++) { // floodlights on the front rim, shining down the cone
    const a = (i / 12) * TAU, n = out(a, 1, 1).normalize();
    add(k, box(0.004, 0.004, 0.0035), m.steel, 0, 0, 0, 0, 0, a).position.copy(out(a, 0.0745, 0.0665));
    add(k, ball(0.0011), m.window).position.copy(out(a, 0.0728, 0.0685));
    const p = add(k, new THREE.PlaneGeometry(0.03, 0.03), o.pool);
    p.position.copy(out(a, 0.063, 0.0765)).addScaledVector(n, 0.0006);
    p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const rib = add(k, box(0.043, 0.0012, 0.002), o.shade);
    rib.position.copy(out(a + TAU / 24, 0.0597, 0.0803));
    rib.rotation.set(0, Math.PI / 4, a + TAU / 24, "ZYX");
  }
  // docking adapter: gussets and the arm
  add(k, cyl(0.007, 0.04, 0.045, 48), o.shell, 0, 0, 0.1175, X);
  for (const [r, z] of [[0.0405, 0.0955], [0.0262, 0.1135], [0.0152, 0.1275]]) add(k, torus(r, 0.0011, 8, 48), o.shade, 0, 0, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const fin = add(k, box(0.034, 0.0014, 0.003), o.shade);
    fin.position.copy(out(a, 0.0245, 0.1172));
    fin.rotation.set(0, Math.atan2(0.045, 0.033), a, "ZYX");
  }

  // spine: girder, cable trays, cargo, the arm that moves it
  girder(k, o.shell, o.shade, -0.6, -0.09, 0.035, 0.0019);
  for (const [x, y, t] of [[0.012, 0.0185, 0.0016], [0.0075, 0.0185, 0.001], [-0.0185, 0.006, 0.0013], [0.0185, -0.009, 0.0011]]) add(k, cyl(t, t, 0.5, 6), m.steel, x, y, -0.345, X);
  for (let i = 0; i < 9; i++) add(k, box(0.012, 0.007, 0.012), o.shade, 0.009, 0.021, -0.12 - i * 0.052);
  for (const s of [0, 1, 2, 3]) {
    const bay = new THREE.Group();
    bay.rotation.z = s * X;
    k.add(bay);
    add(bay, box(0.052, 0.002, 0.07), m.steel, 0, 0.0215, -0.137);
    for (let i = 0; i < 8; i++) {
      if (rnd() < 0.18) continue; // a gap where one has been delivered
      const [x, y, z] = [(i % 2 ? 1 : -1) * 0.0125, 0.0325 + (i % 4 > 1 ? 0.0205 : 0), i < 4 ? -0.119 : -0.154];
      add(bay, box(0.0225, 0.0185, 0.031), [m.accent, m.white, o.shade, o.shell, m.armour][Math.floor(rnd(0, 5))], x, y, z);
      for (const q of [-0.0158, 0.0158]) add(bay, box(0.0232, 0.0192, 0.0012), m.steel, x, y, z + q);
    }
  }
  const arm = new THREE.Group();
  arm.position.set(0.0215, 0.0215, -0.292);
  arm.rotation.set(0.3, 0.2, -0.75);
  k.add(arm);
  add(arm, cyl(0.006, 0.0075, 0.008, 16), o.shade);
  add(arm, cyl(0.0027, 0.0027, 0.05, 10), m.white, 0, 0.028, 0);
  add(arm, cyl(0.0046, 0.0046, 0.009, 14), m.accent, 0, 0.054, 0, 0, 0, X);
  add(arm, cyl(0.0023, 0.0023, 0.056, 10), m.white, 0, 0.066, 0.0245, 1.1);
  add(arm, cyl(0.0038, 0.0038, 0.008, 14), m.accent, 0, 0.0785, 0.05, 0, 0, X);
  for (const x of [-0.0022, 0.0022]) add(arm, box(0.0009, 0.009, 0.002), m.steel, x, 0.083, 0.054, 0.5);

  // radiators: slats between two pipes
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4, rad = new THREE.Group();
    rad.rotation.z = a;
    rad.position.z = -0.22;
    k.add(rad);
    for (let n = 0; n < 11; n++) add(rad, box(0.0185, 0.0018, 0.072), m.white, 0.04 + n * 0.0215, 0, 0);
    for (const z of [-0.038, 0.038]) add(rad, cyl(0.0022, 0.0022, 0.255, 8), m.steel, 0.1475, 0, z, 0, 0, X);
    for (const x of [0.085, 0.171, 0.262]) add(rad, box(0.0025, 0.0055, 0.082), o.shade, x, 0, 0);
    add(rad, box(0.012, 0.012, 0.05), o.shade, 0.0265, 0, 0);
    // tanks in their straps, with plumbing down to the engines
    const at = out(a, 0.05, -0.47);
    add(k, new THREE.SphereGeometry(0.0325, 28, 18), m.foil).position.copy(at);
    for (const y of [0, X]) add(k, torus(0.0331, 0.0011, 6, 36), m.steel, 0, 0, 0, 0, y, a).position.copy(at);
    add(k, cyl(0.003, 0.003, 0.05, 8), m.steel, 0, 0, 0, X).position.copy(out(a, 0.05, -0.515));
    add(k, new THREE.SphereGeometry(0.0115, 16, 10), m.white).position.copy(out(a + Math.PI / 4, 0.047, -0.428));
    add(k, new THREE.SphereGeometry(0.0115, 16, 10), m.white).position.copy(out(a + Math.PI / 4, 0.047, -0.51));
  }
  // engines: thrust frame, heat shield, three bells with their hoops and feed lines
  add(k, cyl(0.07, 0.058, 0.05, 48), o.shade, 0, 0, -0.556, X);
  for (const z of [-0.536, -0.556, -0.576]) add(k, torus(0.0655 - (z + 0.556) * -0.2, 0.0022, 8, 48), o.shell, 0, 0, z);
  add(k, cyl(0.072, 0.072, 0.004, 48), m.steel, 0, 0, -0.584, X);
  for (let i = 0; i < 14; i++) add(k, box(0.008, 0.005, rnd(0.012, 0.034)), rnd() < 0.5 ? o.shell : m.steel, 0, 0, 0, 0, 0, (i / 14) * TAU).position.copy(out((i / 14) * TAU, 0.067, -0.556));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU, { x, y } = out(a, 0.034);
    add(k, lathe([[0.011, 0], [0.0135, -0.006], [0.019, -0.022], [0.0245, -0.039], [0.0275, -0.052]], 32, false), m.bell, x, y, -0.595);
    for (const [r, z] of [[0.0175, 0.016], [0.0222, 0.0305], [0.0278, 0.052]]) add(k, torus(r, 0.0009, 6, 32), m.steel, x, y, -0.595 - z);
    add(k, cyl(0.013, 0.015, 0.014, 20), o.shade, x, y, -0.591, X);
    add(k, new THREE.CircleGeometry(0.0108, 20), m.glowIn, x, y, -0.5985, 0, Math.PI, 0);
  }
  // four solar wings: a mast, two framed blankets and their stays, on a drum that turns to the light
  for (let i = 0; i < 4; i++) {
    const wing = new THREE.Group();
    wing.rotation.z = i * X;
    wing.position.z = -0.36;
    k.add(wing);
    add(wing, cyl(0.0105, 0.0105, 0.02, 20), o.shade, 0.028, 0, 0, 0, 0, X);
    add(wing, cyl(0.003, 0.003, 0.53, 10), m.steel, 0.29, 0, 0, 0, 0, X);
    for (const x of [0.15, 0.4]) {
      for (const s of [-1, 1]) {
        add(wing, box(0.222, 0.0012, 0.0555), m.solar, x, 0.002, s * 0.0325);
        add(wing, box(0.222, 0.0012, 0.0555), m.foil, x, 0.0006, s * 0.0325); // the back of the cells
        add(wing, box(0.226, 0.0032, 0.0018), o.shell, x, 0.0012, s * 0.0608);
      }
      for (const s of [-1, 0, 1]) add(wing, box(0.0024, 0.0042, 0.125), o.shell, x + s * 0.1125, 0.0012, 0);
      for (const s of [-1, 1]) add(wing, cyl(0.0005, 0.0005, 0.128, 4), m.steel, x + s * 0.056, 0.004, 0, X, 0, s * 0.73);
    }
    add(wing, ball(0.0026), i % 2 ? m.greenLight : m.red, 0.557, 0, 0);
  }
  // comms: the big dish with its feed on a tripod, a small one, and whips
  const mast = new THREE.Group();
  mast.position.set(0, 0, -0.1);
  k.add(mast);
  add(mast, cyl(0.003, 0.0042, 0.13, 10), m.steel, 0, 0.1, 0);
  add(mast, box(0.012, 0.01, 0.012), o.shade, 0, 0.163, 0);
  const dish = new THREE.Group();
  dish.position.set(0, 0.175, 0.004);
  dish.rotation.x = -0.95;
  mast.add(dish);
  add(dish, lathe([[0.001, 0], [0.02, 0.0022], [0.04, 0.0092], [0.054, 0.0175], [0.062, 0.0245]], 48, false), o.bowl);
  add(dish, torus(0.062, 0.0012, 6, 48), m.steel, 0, 0, 0.0245);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU, rib = add(dish, box(0.06, 0.0012, 0.002), o.shade);
    rib.position.copy(out(a, 0.032, 0.0092));
    rib.rotation.set(0, -0.39, a, "ZYX");
  }
  for (let i = 0; i < 3; i++) {
    const leg = add(dish, cyl(0.0007, 0.0007, 0.052, 5), m.steel), from = out((i / 3) * TAU, 0.04, 0.0095), to = new THREE.Vector3(0, 0, 0.042);
    leg.position.copy(from).lerp(to, 0.5);
    leg.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, to.sub(from).normalize());
  }
  add(dish, cyl(0.003, 0.005, 0.008, 14), m.white, 0, 0, 0.0425, X);
  add(mast, lathe([[0.001, 0], [0.014, 0.003], [0.021, 0.009]], 28, false), o.bowl, 0.019, 0.12, 0, -0.3, 1.1, 0);
  add(mast, cyl(0.001, 0.001, 0.018, 6), m.steel, 0.01, 0.12, 0, 0, 0, X);
  for (const [a, l] of [[3.9, 0.06], [4.4, 0.045], [5.2, 0.07], [2.4, 0.05]]) {
    const w = add(k, cyl(0.0004, 0.0009, l, 5), m.steel, 0, 0, 0, 0, 0, a - X);
    w.position.copy(out(a, 0.074 + l / 2, -0.05));
  }

  // the ring: corridor, its windows on every side, frames, conduits and boxes
  add(k, torus(R, 0.011, 14, 216), o.shade);
  for (const s of [-1, 1]) add(k, deckRing(R - 0.0036, s * 0.0109, R + 0.0036, s * 0.0109, 512), o.deck);
  add(k, deckRing(R + 0.0112, -0.0032, R + 0.0112, 0.0032, 512), o.deck);
  for (const r of [R - 0.021, R + 0.021]) add(k, torus(r, 0.002, 6, 192), o.shell);
  for (const s of [-1, 1]) add(k, torus(R - 0.0085, 0.0011, 5, 192), m.steel, 0, 0, s * 0.0095);
  for (let i = 0; i < PODS * 4; i++) {
    const a = ((i + 0.5) / (PODS * 4)) * TAU, bay = new THREE.Group();
    bay.position.copy(out(a, R));
    bay.rotation.z = a;
    k.add(bay);
    add(bay, torus(0.0122, 0.0013, 6, 20), o.shell, 0, 0, 0, X);
    for (const s of [-1, 1]) add(bay, box(0.011, 0.002, 0.002), o.shell, s * 0.0165, 0, 0); // ties to the outer rails
    if (rnd() < 0.7) add(bay, box(rnd(0.003, 0.007), rnd(0.006, 0.012), rnd(0.005, 0.01)), [o.shade, o.shell, m.accent, m.white][Math.floor(rnd(0, 4))], rnd() < 0.5 ? -0.0125 : 0.0125, rnd(0.005, 0.01), rnd(-0.006, 0.006));
  }
  for (let i = 0; i < 4; i++) {
    // spokes: a lift shaft in a girder, landings at both ends
    const a = (i / 4) * TAU + Math.PI / 12, spoke = new THREE.Group();
    spoke.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out(a, 1));
    k.add(spoke);
    add(spoke, cyl(0.0078, 0.0078, 0.335, 18), o.shell, 0, 0, 0.2425, X);
    girder(spoke, m.steel, o.shade, 0.088, 0.4, 0.0215, 0.0008);
    for (const z of [0.079, 0.089]) add(spoke, cyl(0.0155, 0.0175, 0.008, 24), z < 0.08 ? o.shade : o.shell, 0, 0, z, X);
    add(spoke, cyl(0.014, 0.011, 0.012, 24), o.shade, 0, 0, 0.4, X);
    for (let n = 0; n < 9; n++) add(spoke, torus(0.0083, 0.0008, 5, 20), n % 3 ? o.shade : m.window, 0, 0, 0.105 + n * 0.034);
    add(spoke, box(0.022, 0.022, 0.026), o.shell, 0, 0, 0.15 + i * 0.05);
    add(spoke, box(0.0226, 0.0226, 0.0045), m.window, 0, 0, 0.154 + i * 0.05);
    // a thruster block outboard of each spoke, for the spin
    const rcs = new THREE.Group();
    rcs.position.copy(out(a, R + 0.03));
    rcs.rotation.z = a;
    k.add(rcs);
    add(rcs, box(0.012, 0.014, 0.014), o.shell);
    for (const s of [-1, 1]) for (const z of [-0.004, 0.004]) add(rcs, cyl(0.0028, 0.0012, 0.006, 12), m.nozzle, 0.001, s * 0.0095, z, 0, 0, s > 0 ? 0 : Math.PI);
  }
  const b = fuse(k, [o.shell, o.shade, m.foil]);
  spin.add(b);

  // the docking arm, kept apart: its plates are sized for a view from a few metres
  add(spin, cyl(0.0025, 0.0025, PORT_Z - 0.1404, 56), m.hull, 0, 0, (PORT_Z + 0.1396) / 2, X); // ends just short of the collar's face, so the two never flicker
  for (const z of [0.165, 0.19, 0.215, 0.235]) add(spin, torus(0.0028, 0.0004, 8, 56), m.dark, 0, 0, z);
  add(spin, cyl(0.0011, 0.0016, 0.004, 48), m.dark, 0, 0, PORT_Z - 0.002, X);
  add(spin, torus(0.0007, 0.00018, 14, 48), m.foil, 0, 0, PORT_Z);
  for (let i = 0; i < 4; i++) {
    const a = i * X + Math.PI / 4;
    add(spin, cyl(0.00009, 0.00009, 0.0002, 24), i === 0 ? m.red : m.approach, Math.cos(a) * 0.0021, Math.sin(a) * 0.0021, PORT_Z - 0.0004, X);
  }
  const kit = new THREE.Group(); // handrails on posts, pipes and junction boxes along it
  for (let i = 0; i < 4; i++) {
    const a = i * X + Math.PI / 4;
    add(kit, cyl(0.00005, 0.00005, 0.0885, 8), m.steel, 0, 0, 0, X).position.copy(out(a, 0.0029, 0.2033));
    for (let n = 0; n < 16; n++) add(kit, cyl(0.00004, 0.00004, 0.0004, 6), m.steel, 0, 0, 0, 0, 0, a - X).position.copy(out(a, 0.0027, 0.16 + n * 0.00585));
    for (const [d, t] of [[0.35, 0.00012], [0.45, 0.00007]]) add(kit, cyl(t, t, 0.1, 10), d < 0.4 ? m.foil : m.steel, 0, 0, 0, X).position.copy(out(a + d, 0.00252, 0.1975));
    for (let n = 0; n < 9; n++) {
      const t = rnd(0.0002, 0.0005);
      add(kit, box(t, rnd(0.0004, 0.0011), rnd(0.0005, 0.0018)), [m.dark, m.white, m.steel, m.accent][Math.floor(rnd(0, 4))], 0, 0, 0, 0, 0, a + 0.95).position.copy(out(a + 0.95, 0.0025 + t / 2, 0.166 + n * 0.009 + rnd(0, 0.003)));
    }
  }
  spin.add(fuse(kit, []));
  // guide lights that run along the arm toward the port, one step at a time
  const chase = Array.from({ length: 8 }, (_, i) => {
    const step = new THREE.Group();
    for (let n = 0; n < 4; n++) add(step, ball(0.00032), o.chase).position.copy(out(n * X, 0.00262, 0.153 + i * 0.0125));
    const g = fuse(step, []);
    spin.add(g);
    return g;
  });

  // the twelve modules, three kinds; each stands on its own so one can be torn away
  const kinds = [habitat(m, o), lab(m, o), greenhouse(m, o)];
  for (let i = 0; i < PODS; i++) {
    const a = (i / PODS) * TAU, pod = kinds[i % 3].clone();
    pod.position.copy(out(a, R));
    pod.rotation.z = a;
    spin.add(pod);
    pods.push(pod);
  }
  // navigation lights and strobes on the rim
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    add(spin, ball(0.0032), i % 2 ? m.greenLight : m.red).position.copy(out(a, R + 0.026));
    strobes.push(add(spin, ball(0.0032), m.strobe));
    strobes[i].position.copy(out(a + 0.4, R + 0.026, 0.012));
  }

  // moving parts: a train running round the ring, in and out of the modules, and two tugs on their rounds outside
  const traffic: { o: THREE.Object3D; rate: number }[] = [], train = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const car = new THREE.Group(), a = i * 0.036;
    car.position.copy(out(a, R, 0.0155));
    car.rotation.z = a;
    train.add(car);
    add(car, box(0.0085, 0.013, 0.007), o.shell);
    add(car, box(0.0089, 0.0105, 0.0022), m.window, 0, 0, 0.0008);
  }
  spin.add(fuse(train, [o.shell]));
  traffic.push({ o: train, rate: 0.09 });
  for (const [r, z, rate, at] of [[0.6, 0.12, -0.035, 1], [0.66, -0.14, 0.028, 4]]) {
    const ring = new THREE.Group(), tug = new THREE.Group(), way = Math.sign(rate);
    tug.position.set(r, 0, z);
    ring.add(tug);
    add(tug, box(0.011, 0.02, 0.011), o.shell);
    add(tug, box(0.0085, 0.006, 0.0085), m.glass, 0, way * 0.0125, 0);
    for (const x of [-0.0085, 0.0085]) add(tug, new THREE.CapsuleGeometry(0.0032, 0.011, 4, 10), m.foil, x, 0, 0);
    add(tug, cyl(0.003, 0.0045, 0.006, 14), m.nozzle, 0, way * -0.013, 0, way > 0 ? 0 : Math.PI);
    add(tug, ball(0.0014), m.red, -0.0125, 0, 0);
    add(tug, ball(0.0014), m.greenLight, 0.0125, 0, 0);
    add(tug, ball(0.0017), m.window, 0, way * 0.0165, 0.003);
    root.add(fuse(ring, [o.shell]));
    ring.rotation.z = at;
    traffic.push({ o: ring, rate });
  }
  root.add(spin);
  root.scale.setScalar(SS);
  /** Everything that moves by itself. */
  const run = (t: number, dt: number) => {
    traffic.forEach((x) => (x.o.rotation.z += x.rate * dt));
    chase.forEach((c, i) => (c.visible = Math.floor(t * 9) % 14 === i));
  };
  return { root, spin, strobes, pods, run };
}
