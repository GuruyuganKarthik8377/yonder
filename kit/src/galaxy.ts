// The galaxy in the browser. galaxy.wasm is crates/cosmos, the same code the
// contract runs, so a page can never disagree with the chain about a star.

export interface Star {
  /** 0 = O (hottest) to 6 = M (coolest). */
  cls: number;
  /** Such as "G2". */
  spectral: string;
  color: string;
  /** Such as "yellow dwarf". */
  kind: string;
  /** "Common", "Uncommon", "Rare", "Epic" or "Legendary". */
  rarity: string;
  tempK: number;
  massMS: number;
  lumMS: number;
  radiusMS: number;
}

export interface Planet {
  /** "b" for the innermost, as in real catalogues. */
  letter: string;
  type: (typeof PLANET_TYPES)[number];
  /** Such as "Terran world". */
  typeName: string;
  color: string;
  orbitMAU: number;
  periodMDays: number;
  phaseMDeg: number;
  radiusCE: number;
  rings: boolean;
  moons: number;
  inHabitable: boolean;
  habitable: boolean;
}

export interface System {
  x: number;
  y: number;
  name: string;
  star: Star;
  planets: Planet[];
  hzInnerMAU: number;
  hzOuterMAU: number;
  frostMAU: number;
  comet: boolean;
  belt: boolean;
  /** The asteroid belt's orbit; 0 without one. */
  beltMAU: number;
}

export interface StarPoint {
  x: number;
  y: number;
  cls: number;
}

export interface Alignment {
  ledger: number;
  /** How many planets are in line. */
  planets: number;
}

/** In the order of the Rust enum. */
export const PLANET_TYPES = [
  "Molten", "Barren", "Greenhouse", "Desert", "Terran", "Ocean", "Frozen", "GasGiant", "IceGiant", "Dwarf",
] as const;

/** Coordinates run from -MAX_COORD to MAX_COORD. */
export const MAX_COORD = 1_000_000;

const ROW = 1024; // the most cells one call to row() scans

interface Exports {
  memory: WebAssembly.Memory;
  buffer(): number;
  system(x: number, y: number): number;
  row(x0: number, y: number, width: number): number;
  angle(x: number, y: number, i: number, ledger: number): number;
  next_in_line(x: number, y: number, from: number, span: number, least: number): number;
  alignment(x: number, y: number, ledger: number): number;
  label(list: number, i: number): number;
}

export class Galaxy {
  #wasm: Exports;
  #classes: { letter: string; kind: string; color: string; rarity: string }[];
  #planets: { kind: string; color: string }[];

  private constructor(wasm: Exports) {
    this.#wasm = wasm;
    const label = (list: number, i: number) => text(this.#read(wasm.label(list, i)));
    this.#classes = Array.from({ length: 7 }, (_, i) => ({ letter: label(0, i), kind: label(1, i), color: label(2, i), rarity: label(5, i) }));
    this.#planets = PLANET_TYPES.map((_, i) => ({ kind: label(3, i), color: label(4, i) }));
  }

  /** From the bytes of galaxy.wasm, or a fetch() of it. */
  static async load(source: BufferSource | Response | Promise<Response>): Promise<Galaxy> {
    const input = await source;
    const bytes = input instanceof Response ? await input.arrayBuffer() : input;
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new Galaxy(instance.exports as unknown as Exports);
  }

  /** The colour of each class of star, hottest first. */
  get colors(): string[] {
    return this.#classes.map((c) => c.color);
  }

  #read(count: number): Float64Array {
    return new Float64Array(this.#wasm.memory.buffer, this.#wasm.buffer(), count);
  }

  /** The star system at (x, y), or null for empty space. */
  systemAt(x: number, y: number): System | null {
    if (!inside(x) || !inside(y)) return null;
    const n = this.#read(this.#wasm.system(x, y));
    if (!n.length) return null;
    const [cls, sub, tempK, massMS, lumMS, radiusMS, hzInnerMAU, hzOuterMAU, frostMAU, comet, beltMAU, count] = n;
    const { letter, kind, color, rarity } = this.#classes[cls];
    const planets = Array.from({ length: count }, (_, i): Planet => {
      const [type, orbitMAU, periodMDays, phaseMDeg, radiusCE, rings, moons, inHabitable, habitable] = n.subarray(12 + i * 9);
      const { kind, color } = this.#planets[type];
      return {
        letter: "bcdefghi"[i], type: PLANET_TYPES[type], typeName: kind[0].toUpperCase() + kind.slice(1), color,
        orbitMAU, periodMDays, phaseMDeg, radiusCE, rings: !!rings, moons, inHabitable: !!inHabitable, habitable: !!habitable,
      };
    });
    return {
      x, y, name: text(n.subarray(12 + count * 9)),
      star: { cls, spectral: letter + sub, color, kind, rarity, tempK, massMS, lumMS, radiusMS },
      planets, hzInnerMAU, hzOuterMAU, frostMAU, comet: !!comet, belt: beltMAU > 0, beltMAU,
    };
  }

  /** The stars in the w x h cells whose lowest corner is (x0, y0), row by row. */
  areaStars(x0: number, y0: number, w: number, h: number): StarPoint[] {
    const out: StarPoint[] = [];
    const [left, right] = [Math.max(x0, -MAX_COORD), Math.min(x0 + w, MAX_COORD + 1)];
    const [low, high] = [Math.max(y0, -MAX_COORD), Math.min(y0 + h, MAX_COORD + 1)];
    for (let y = low; y < high; y++)
      for (let x = left; x < right; x += ROW) {
        const n = this.#read(this.#wasm.row(x, y, Math.min(ROW, right - x)));
        for (let i = 0; i < n.length; i += 3) out.push({ x: n[i], y: n[i + 1], cls: n[i + 2] });
      }
    return out;
  }

  /** Where planet i is on its orbit at a whole ledger, in thousandths of a degree. */
  planetAngle(x: number, y: number, i: number, ledger: number): number {
    return Math.max(0, this.#wasm.angle(x, y, i, ledger));
  }

  /** The next time that `least` or more of a star's planets are in line, looking
   *  `span` ledgers ahead from a whole ledger; null if they are not. */
  nextAlignment({ x, y }: { x: number; y: number }, from: number, span: number, least = 3): Alignment | null {
    const [ledger, planets] = this.#read(this.#wasm.next_in_line(x, y, from, span, least));
    return ledger === undefined ? null : { ledger, planets };
  }

  /** How many planets were in line for a claim made at a ledger; 0 for none. The
   *  contract marks certificates by the same rule. */
  alignment({ x, y }: { x: number; y: number }, ledger: number): number {
    return this.#wasm.alignment(x, y, ledger);
  }
}

/** The ledgers an alignment counts for, starting with its own: ALIGNED_FOR in
 *  crates/cosmos. */
export const ALIGNED_FOR = 12;

/** The token id of a star's certificate: the contract's token_id(). */
export const certificateId = (x: number, y: number): bigint => BigInt(y + MAX_COORD) * BigInt(2 * MAX_COORD + 1) + BigInt(x + MAX_COORD);
/** The star a certificate is for. */
export function starOf(id: bigint): { x: number; y: number } {
  const side = BigInt(2 * MAX_COORD + 1);
  return { x: Number(id % side) - MAX_COORD, y: Number(id / side) - MAX_COORD };
}

const CLASS_POINTS = [50, 25, 10, 4, 3, 2, 1];
/** What claiming a star is worth: points() in the contract's star.rs. */
export const points = (s: System): number => CLASS_POINTS[s.star.cls] + 10 * s.planets.filter((p) => p.habitable).length;

const inside = (c: number) => Number.isInteger(c) && Math.abs(c) <= MAX_COORD;
const text = (codes: Float64Array) => String.fromCharCode(...codes);
