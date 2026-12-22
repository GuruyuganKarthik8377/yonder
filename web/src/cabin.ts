// What the cockpit is made of: painted metal, stitched leather, steel and plastic, switch panels with printed labels, and the
// lamps that light them. All drawn here, no image files. cockpit.ts puts the pieces together and runs the instruments.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const SCALE = 0.02; // the cabin is built round the eye at 1 unit ≈ 1 m and shrunk by this

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d")!;
};
const texture = (g: CanvasRenderingContext2D, srgb = true) => {
  const t = new THREE.CanvasTexture(g.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/** Painted metal after years of use: faint mottling, scuffs and fine scratches. */
function worn() {
  const n = 512, g = canvas(n, n), px = g.createImageData(n, n);
  for (let i = 0; i < px.data.length; i += 4) {
    px.data[i] = px.data[i + 1] = px.data[i + 2] = 206 + Math.random() * 22;
    px.data[i + 3] = 255;
  }
  g.putImageData(px, 0, 0);
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * n, y = Math.random() * n, r = 20 + Math.random() * 70, s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, i % 3 ? "rgba(60,56,50,0.1)" : "rgba(255,255,255,0.1)");
    s.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = s;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 170; i++) {
    const x = Math.random() * n, y = Math.random() * n, a = Math.random() * 6.3, l = 4 + Math.random() ** 3 * 70;
    g.strokeStyle = i % 4 ? `rgba(255,255,255,${0.08 + Math.random() * 0.2})` : "rgba(30,28,26,0.3)";
    g.lineWidth = 0.5 + Math.random() * 0.7;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return texture(g);
}

/** Leather: a close, creased grain. */
function hide() {
  const n = 256, g = canvas(n, n);
  g.fillStyle = "#c8c8c8";
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * n, y = Math.random() * n;
    g.strokeStyle = i % 3 ? "rgba(40,40,40,0.28)" : "rgba(255,255,255,0.22)";
    g.lineWidth = 0.8;
    g.beginPath();
    g.ellipse(x, y, 1.5 + Math.random() * 3, 1 + Math.random() * 2, Math.random() * 3, 0, 2 + Math.random() * 3);
    g.stroke();
  }
  return texture(g);
}

// ---------- switch panels: one list says what is printed and what stands on it ----------
export type Control = { t: "toggle" | "guard" | "knob" | "button" | "breaker"; x: number; y: number; name?: string; on?: boolean; c?: number };
export interface Plate {
  w: number; // metres
  h: number;
  at: [number, number]; // its corner in the sheet, pixels
  groups: [string, number, number, number, number][]; // title, x, y, width, height: from the panel's centre
  controls: Control[];
}
const PPM = 1400; // pixels per metre on the sheet
const row = (t: Control["t"], x: number, y: number, step: number, names: string[], more: Partial<Control> = {}): Control[] =>
  names.map((name, i) => ({ t, x: x + i * step, y, name, on: (i * 7 + names.length) % 3 > 0, ...more }));

export const PLATES: Record<"over" | "left" | "right", Plate> = {
  over: {
    w: 1.04, h: 0.2, at: [0, 0],
    groups: [["Main bus", -0.4, -0.03, 0.2, 0.12], ["Cabin air", -0.175, -0.03, 0.21, 0.12], ["Fuel pumps", 0.06, -0.03, 0.2, 0.12], ["Lights", 0.27, -0.03, 0.18, 0.12], ["Fire", 0.43, -0.03, 0.1, 0.12]],
    controls: [
      ...row("toggle", -0.47, -0.04, 0.047, ["Bat 1", "Bat 2", "Tie", "Ext"]),
      ...row("knob", -0.245, -0.04, 0.07, ["Temp", "Flow", "Press"]),
      ...row("toggle", -0.01, -0.04, 0.047, ["L main", "R main", "X-feed", "Vent"]),
      ...row("toggle", 0.21, -0.04, 0.06, ["Nav", "Land", "Strobe"]),
      ...row("guard", 0.412, -0.04, 0.038, ["Eng L", "Eng R"]),
      ...row("breaker", -0.48, 0.062, 0.0334, Array(30).fill("")),
    ],
  },
  left: {
    w: 0.44, h: 0.46, at: [0, 290],
    groups: [["Thrust", -0.022, 0.07, 0.1, 0.2], ["Thrusters", 0.117, 0.125, 0.165, 0.09], ["Engine start", 0.117, 0.018, 0.165, 0.09]],
    controls: [
      ...row("toggle", 0.065, 0.125, 0.052, ["Fwd", "Aft", "Roll"]),
      ...row("guard", 0.065, 0.015, 0.05, ["1 · 2", "3 · 4"]),
      ...row("button", 0.165, 0.015, 0.05, ["Start"], { c: 0xffb86b }),
      ...row("knob", -0.05, -0.09, 0.07, ["Trim", "Gain", "Idle"]),
    ],
  },
  right: {
    w: 0.44, h: 0.46, at: [630, 290],
    groups: [["Attitude", 0.022, 0.07, 0.1, 0.2], ["Radio", -0.117, 0.125, 0.165, 0.09], ["Navigation", -0.117, 0.018, 0.165, 0.09]],
    controls: [
      ...row("knob", -0.168, 0.125, 0.056, ["Vol", "Chan"]),
      ...row("button", -0.062, 0.125, 0.05, ["Talk"], { c: 0xa9f5cf }),
      ...row("button", -0.165, 0.015, 0.05, ["Port", "Star", "Body"], { c: 0x7fd0ff }),
      ...row("toggle", -0.1, -0.09, 0.07, ["Pitch", "Yaw", "Roll"]),
    ],
  },
};
const SHEET: [number, number] = [1480, 950];

function print() {
  const g = canvas(...SHEET);
  for (const p of Object.values(PLATES)) {
    const W = p.w * PPM, H = p.h * PPM;
    g.save();
    g.translate(p.at[0], p.at[1]);
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    g.fillStyle = "#3d4247";
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { // powder-coat grain
      g.fillStyle = i % 2 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.09)";
      g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    g.translate(W / 2, H / 2);
    const X = (v: number) => v * PPM, Y = (v: number) => -v * PPM;
    g.textAlign = "center";
    for (const [title, x, y, w, h] of p.groups) {
      g.strokeStyle = "rgba(214,226,232,0.55)";
      g.lineWidth = 2;
      g.strokeRect(X(x - w / 2), Y(y + h / 2), X(w), X(h));
      g.font = '600 17px Jost, sans-serif';
      const tw = g.measureText(title.toUpperCase()).width + 14;
      g.fillStyle = "#3d4247";
      g.fillRect(X(x) - tw / 2, Y(y + h / 2) - 10, tw, 20);
      g.fillStyle = "#dbe6ea";
      g.fillText(title.toUpperCase(), X(x), Y(y + h / 2) + 6);
    }
    for (const c of p.controls) {
      const r = c.t === "breaker" ? 16 : 34, s = g.createRadialGradient(X(c.x), Y(c.y) + 4, r * 0.3, X(c.x), Y(c.y) + 4, r); // the shade it stands in
      s.addColorStop(0, "rgba(0,0,0,0.7)");
      s.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = s;
      g.fillRect(X(c.x) - r, Y(c.y) - r, r * 2, r * 2 + 8);
      g.fillStyle = "#c9d5da";
      if (c.name) (g.font = '500 14px Jost, sans-serif'), g.fillText(c.name.toUpperCase(), X(c.x), Y(c.y) + (c.t === "guard" ? 44 : 38));
      if (c.t === "knob") for (let a = -2.3; a < 2.4; a += 0.575) { // scale marks round it
        g.strokeStyle = "rgba(214,226,232,0.8)";
        g.beginPath();
        g.moveTo(X(c.x) + Math.sin(a) * 23, Y(c.y) - Math.cos(a) * 23);
        g.lineTo(X(c.x) + Math.sin(a) * 28, Y(c.y) - Math.cos(a) * 28);
        g.stroke();
      }
    }
    g.restore();
  }
  return texture(g);
}

// ---------- surfaces ----------
export type Skin = "paint" | "leather" | "steel" | "plastic" | "lit" | "plate";
let shared: { worn: THREE.Texture; hide: THREE.Texture; print: THREE.Texture } | null = null; // drawn once, for every star's cockpit

/** The star as the pilot sees it: the way to it (camera's axes) and its light, black while a planet stands in front. */
export const sun = { uSun: { value: new THREE.Vector3(0, 0, 1) }, uSunColor: { value: new THREE.Color(0) } };

/** Light in the cabin: the star's, falling in through the windows and cut by the pillars, over a dim lamp overhead, a warm strip
 *  under the hood and the glow of the screens. Worked out per pixel from where the surface sits relative to the eye. */
const lampLit = <T extends THREE.MeshStandardMaterial>(m: T) => {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, sun);
    s.fragmentShader = s.fragmentShader
      .replace("void main() {", `
        uniform vec3 uSun, uSunColor;
        float within(float v, float a, float b) { return smoothstep(a - 0.03, a + 0.03, v) * smoothstep(b + 0.03, b - 0.03, v); }
        // does the star reach p? Through the windscreen between and beside the pillars, or through a side window
        float sunAt(vec3 p) {
          vec3 f = p + uSun * max(0.0, (-1.5 - p.z) / min(uSun.z, -1e-3)), s = p + uSun * max(0.0, (1.1 - abs(p.x)) / max(abs(uSun.x), 1e-3));
          float front = uSun.z < 0.0 ? within(f.y, -0.25, 0.52) * (1.0 - within(abs(f.x), 0.74 - f.y * 0.17, 0.86 - f.y * 0.17)) : 0.0;
          float side = p.x * uSun.x > -0.6 * abs(uSun.x) ? within(s.y, -0.3, 0.55) * within(s.z, -1.2, 0.3) : 0.0;
          return max(front, side);
        }
        vec3 lamp(vec3 p, vec3 n, vec3 at, vec3 color, float fall) {
          vec3 d = at - p;
          return color * max(dot(n, normalize(d)) * 0.85 + 0.15, 0.0) / (1.0 + dot(d, d) * fall);
        }
        void main() {`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          vec3 p = -vViewPosition / ${SCALE.toFixed(3)};
          vec3 c = vec3(0.020, 0.019, 0.018);
          c += lamp(p, normal, vec3(0.0, 0.3, -0.55), vec3(0.19, 0.165, 0.135), 2.4);
          c += lamp(p, normal, vec3(clamp(p.x, -0.6, 0.6), -0.25, -1.16), vec3(0.55, 0.31, 0.12), 30.0);
          c += lamp(p, normal, vec3(clamp(p.x, -0.55, 0.55), -0.4, -1.05), vec3(0.13, 0.105, 0.075), 11.0);
          c += uSunColor * (max(dot(normal, uSun), 0.0) * sunAt(p) + 0.06 * smoothstep(0.3, -0.9, uSun.z));
          totalEmissiveRadiance += diffuseColor.rgb * c;
        }`)
      // the scene's own lamp for the star knows no walls or planets: keep only its glint, and only where the star gets in
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= 0.0;
        reflectedLight.directSpecular *= sunAt(-vViewPosition / ${SCALE.toFixed(3)}) * min(1.0, uSunColor.r);`);
  };
  m.customProgramCacheKey = () => "cabin";
  return m;
};

export function surfaces(sky: THREE.Texture | null) {
  shared ??= { worn: worn(), hide: hide(), print: print() };
  const std = (o: THREE.MeshStandardMaterialParameters) => lampLit(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, ...o })); // "transparent" only so they draw after the planets' glow
  return {
    paint: std({ map: shared.worn, bumpMap: shared.worn, bumpScale: 0.6, roughness: 0.6, metalness: 0.2 }),
    leather: std({ map: shared.hide, bumpMap: shared.hide, bumpScale: 1.4, roughness: 0.85, metalness: 0 }),
    steel: std({ envMap: sky, envMapIntensity: 5, roughness: 0.32, metalness: 0.75 }),
    plastic: std({ roughness: 0.5, metalness: 0 }),
    plate: std({ map: shared.print, roughness: 0.75, metalness: 0.1 }),
    lit: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true }),
  } satisfies Record<Skin, THREE.Material>;
}

/** Dust and scratches on the windscreen: nothing to see until the star stands behind them. */
export const grime = () =>
  new THREE.ShaderMaterial({
    uniforms: { ...sun, uMap: { value: shared!.worn }, uShow: { value: 1 } },
    vertexShader: "varying vec3 vP; varying vec2 vUv; void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * p; }",
    fragmentShader: `uniform vec3 uSun, uSunColor; uniform sampler2D uMap; uniform float uShow; varying vec3 vP; varying vec2 vUv;
      void main() {
        float d = max(dot(normalize(vP), uSun), 0.0), marks = max(texture2D(uMap, vUv * vec2(3.0, 1.5)).r - 0.68, 0.0);
        gl_FragColor = vec4(uSunColor * uShow * (0.045 * pow(d, 5.0) + marks * 0.9 * pow(d, 16.0)), 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
  });
export type Surfaces = ReturnType<typeof surfaces>;

/** Collects pieces and hands them back as one mesh per surface: hundreds of parts, six draws. */
export class Kit {
  private bins = new Map<Skin, THREE.BufferGeometry[]>();
  private base = new THREE.Matrix4();

  /** Everything added until the next call sits in this frame. */
  on(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    this.base.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(1, 1, 1));
    return this;
  }

  /** Where a point of this frame is in the cabin. */
  spot(x: number, y: number, z: number) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.base);
  }

  add(skin: Skin, geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)).premultiply(this.base));
    const n = g.attributes.position.count, p = g.attributes.position, m = g.attributes.normal, uv = g.attributes.uv, c = new THREE.Color(color);
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    if (skin === "paint" || skin === "leather") { // grain at one size on every part, however long or thin
      const k = skin === "paint" ? 2.2 : 7;
      for (let i = 0; i < n; i++) {
        const ax = Math.abs(m.getX(i)), ay = Math.abs(m.getY(i)), az = Math.abs(m.getZ(i));
        if (ax > ay && ax > az) uv.setXY(i, p.getZ(i) * k, p.getY(i) * k);
        else if (ay > az) uv.setXY(i, p.getX(i) * k, p.getZ(i) * k);
        else uv.setXY(i, p.getX(i) * k, p.getY(i) * k);
      }
    }
    const bin = this.bins.get(skin);
    bin ? bin.push(g) : this.bins.set(skin, [g]);
    return this;
  }

  /** A printed panel in the current frame, with its switches standing on it. */
  plate(p: Plate) {
    const face = new THREE.PlaneGeometry(p.w, p.h), uv = face.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.at[0] + uv.getX(i) * p.w * PPM) / SHEET[0], 1 - (p.at[1] + (1 - uv.getY(i)) * p.h * PPM) / SHEET[1]);
    this.add("plate", face, 0xffffff);
    const up = Math.PI / 2, rod = (a: number, b: number, l: number, s = 10) => new THREE.CylinderGeometry(a, b, l, s);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.screw(sx * (p.w / 2 - 0.012), sy * (p.h / 2 - 0.012), 0.001);
    for (const { t, x, y, on, c } of p.controls) {
      const tip = on ? 0.42 : -0.42;
      if (t === "toggle") {
        this.add("steel", rod(0.0095, 0.0095, 0.006, 6), 0xb4babf, x, y, 0.003, up);
        this.add("steel", rod(0.0045, 0.003, 0.028, 8), 0xdfe4e7, x, y + Math.sin(tip) * 0.014, 0.018, up - tip);
        this.add("steel", new THREE.SphereGeometry(0.0046, 8, 6), 0xdfe4e7, x, y + Math.sin(tip) * 0.028, 0.0315);
      } else if (t === "guard") {
        this.add("plastic", new THREE.BoxGeometry(0.02, 0.036, 0.004), 0x16181a, x, y, 0.002);
        this.add("plastic", new THREE.BoxGeometry(0.017, 0.031, 0.013), 0xa3271c, x, y, 0.011, -0.12);
        this.add("plastic", new THREE.BoxGeometry(0.0176, 0.004, 0.0136), 0xe8d9c0, x, y - 0.006, 0.0112, -0.12);
      } else if (t === "knob") {
        const a = x * 37;
        this.add("plastic", rod(0.0125, 0.0155, 0.018, 18), 0x17191c, x, y, 0.009, up);
        this.add("steel", rod(0.0105, 0.0105, 0.0012, 18), 0x8f979c, x, y, 0.0185, up);
        this.add("plastic", new THREE.BoxGeometry(0.0022, 0.011, 0.002), 0xf2f5f6, x + Math.sin(a) * 0.0055, y + Math.cos(a) * 0.0055, 0.0193, 0, 0, -a);
      } else if (t === "button") {
        this.add("plastic", new THREE.BoxGeometry(0.026, 0.022, 0.006), 0x121416, x, y, 0.003);
        this.add("lit", new THREE.BoxGeometry(0.02, 0.016, 0.004), new THREE.Color(c).multiplyScalar(0.34).getHex(), x, y, 0.0075);
      } else {
        this.add("steel", rod(0.0075, 0.0075, 0.003, 10), 0x7d858a, x, y, 0.0015, up);
        this.add("plastic", rod(0.0048, 0.0048, 0.011, 10), 0x0f1113, x, y, 0.006, up);
      }
    }
    return this;
  }

  screw(x: number, y: number, z: number) {
    this.add("steel", new THREE.CylinderGeometry(0.0046, 0.0052, 0.0022, 8), 0xa4abb0, x, y, z, Math.PI / 2);
    return this.add("plastic", new THREE.BoxGeometry(0.0064, 0.0011, 0.0004), 0x0c0d0e, x, y, z + 0.0012, 0, 0, (x * 91 + y * 57) % 3);
  }

  build(mats: Surfaces) {
    const out = new THREE.Group();
    for (const [skin, list] of this.bins) {
      out.add(new THREE.Mesh(mergeGeometries(list), mats[skin]));
      list.forEach((g) => g.dispose());
    }
    this.bins.clear();
    return out;
  }
}
