// The galaxy as the 3D pages use it. The stars themselves come from yonder-kit,
// which runs the same Rust code as the contract.
import type { Galaxy, System } from "yonder-kit/galaxy";
export type { Planet, StarPoint, System } from "yonder-kit/galaxy";
export type Cosmos = Galaxy;

function hash(...n: number[]): number {
  let h = 0x9e3779b9;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 0x85ebca6b);
    h ^= h >>> 16;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** How planet i of the star at (x, y) is painted: twenty numbers from 0 to 1. Decoration, not part of the galaxy, but worked out
 *  from the coordinates, so everyone sees the same planet and no two look alike. */
export function traits(x: number, y: number, i: number): number[] {
  const t = Array.from({ length: 20 }, (_, k) => hash(k, x, y, i)); // k first: two planets that collide on one number still differ on the rest
  t[0] = (hash(0, x, y) + i * 0.618034) % 1; // colour: golden-ratio steps keep the planets of one star apart
  return t;
}

/** A name as "Find your star" reads it: stray spaces gone, 40 characters at most. */
export const tidyName = (name: string) => Array.from(name.normalize("NFKC").trim().replace(/\s+/g, " ")).slice(0, 40).join("");
/** Where a name points in the galaxy, capitals aside; `turn` gives the next place to look. Links people share depend on it, so it must never change. */
export function cellOf(name: string, turn = 0): [number, number] {
  const letters = Array.from(tidyName(name).toLowerCase(), (c) => c.codePointAt(0)!);
  const at = (k: number) => Math.round((hash(k, turn, ...letters) * 2 - 1) * 999_900); // clear of the galaxy's edge
  return [at(1), at(2)];
}

/** Planet angle in degrees at a fractional ledger, interpolated between two whole ledgers, which are exact. */
export function angleAt(c: Cosmos, s: System, i: number, h: number): number {
  const h0 = Math.floor(h);
  const a0 = c.planetAngle(s.x, s.y, i, h0);
  const a1 = c.planetAngle(s.x, s.y, i, h0 + 1);
  let d = a1 - a0;
  if (d < -180000) d += 360000;
  if (d > 180000) d -= 360000;
  return (a0 + d * (h - h0)) / 1000;
}
