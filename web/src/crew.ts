// Working things out from a hunt's crew.
import { REACH } from "yonder-kit/clue";
import type { Hunter, Place } from "./chain.ts";

/** Joins stars into one constellation: the shortest set of lines that reaches
 *  them all. */
export function constellation(stars: Place[]): [Place, Place][] {
  const rest = [...new Map(stars.map((s) => [`${s.x},${s.y}`, s])).values()];
  const inside = rest.splice(0, 1), lines: [Place, Place][] = [];
  while (rest.length) {
    let best = { d: Infinity, from: inside[0], i: 0 };
    for (const from of inside) rest.forEach((to, i) => {
      const d = (from.x - to.x) ** 2 + (from.y - to.y) ** 2;
      if (d < best.d) best = { d, from, i };
    });
    const [to] = rest.splice(best.i, 1);
    lines.push([best.from, to]);
    inside.push(to);
  }
  return lines;
}

export interface Results {
  joined: number;
  settled: number;
  found: number;
  /** Median seconds from joining to claiming a star, and to finding the hidden
   *  one; null if nobody did. */
  settling: number | null;
  typical: number | null;
}
export function results(crew: Hunter[]): Results {
  const settled = crew.filter((p) => p.home), found = crew.filter((p) => p.place);
  return {
    joined: crew.length,
    settled: settled.length,
    found: found.length,
    settling: median(settled.map((p) => p.settledAt - p.joinedAt)),
    typical: median(found.map((p) => p.solvedAt - p.joinedAt)),
  };
}
function median(of: number[]): number | null {
  const n = [...of].sort((a, b) => a - b), mid = n.length >> 1;
  return n.length ? (n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2) : null;
}

/** The players with a home star. A script could claim one far outside the hunt's
 *  patch of galaxy, and those are left out of the picture. */
export const settlers = (crew: Hunter[], centre: Place) =>
  crew.filter((p): p is Hunter & { home: Place } => !!p.home && Math.max(Math.abs(p.home.x - centre.x), Math.abs(p.home.y - centre.y)) <= REACH);
/** Their stars. */
export const homes = (crew: Hunter[], centre: Place): Place[] => settlers(crew, centre).map((p) => p.home);

/** A crew with what a player has just done in it: Stellar's answer to the next
 *  question can still be a moment behind its answer to the last one. */
export function caughtUp(crew: Hunter[], address: string, did: Partial<Hunter>): Hunter[] {
  const seat = crew.find((p) => p.address === address);
  if (!seat) return did.nickname ? [...crew, { address, nickname: did.nickname, joinedAt: 0, place: 0, solvedAt: 0, home: null, settledAt: 0, ...did }] : crew;
  if ((seat.home || !did.home) && (seat.place || !did.place)) return crew;
  return crew.map((p) => (p === seat ? { ...p, ...(!p.home && did.home && { home: did.home, settledAt: did.settledAt! }), ...(!p.place && did.place && { place: did.place, solvedAt: did.solvedAt! }) } : p));
}

/** How far apart the map of events sets its constellations, and the widest one. */
const SPACING = 32, WIDE = 21;

/** Lays constellations out from the middle of one map, each in its true shape.
 *  Only where a whole one sits is made up. */
export function atlas(groups: Place[][]): Place[][] {
  return groups.map((stars, i) => {
    const xs = stars.map((s) => s.x), ys = stars.map((s) => s.y), mid = (n: number[]) => (Math.min(...n) + Math.max(...n)) / 2;
    const [mx, my] = [mid(xs), mid(ys)], far = Math.max(1, ...stars.map((s) => Math.hypot(s.x - mx, s.y - my)));
    const size = Math.min(WIDE, 7 + 2.5 * Math.sqrt(stars.length)) / far, out = SPACING * Math.sqrt(i ? i + 0.5 : 0), turn = i * 2.399963;
    return stars.map((s) => ({ x: Math.cos(turn) * out + (s.x - mx) * size, y: Math.sin(turn) * out + (s.y - my) * size }));
  });
}

export const finders = (crew: Hunter[]) => crew.filter((p) => p.place).sort((a, b) => a.place - b.place);

/** Room between two stars, and the farthest from the middle, in cells. */
const APART = 13, WIDEST = 78;

/** Where to draw stars that may be next door or half a galaxy apart: each keeps
 *  its direction from the middle one, and far ones are drawn in. */
export function arrange(stars: Place[]): Place[] {
  const middle = (of: (p: Place) => number) => stars.map(of).sort((a, b) => a - b)[stars.length >> 1];
  const [mx, my] = stars.length ? [middle((p) => p.x), middle((p) => p.y)] : [0, 0];
  const far = Math.max(1, ...stars.map((p) => Math.hypot(p.x - mx, p.y - my))), wide = Math.min(WIDEST, 14 + 11 * Math.sqrt(stars.length));
  const at = stars.map((p, i) => {
    const [dx, dy] = [p.x - mx, p.y - my], d = Math.hypot(dx, dy), r = (wide * Math.log1p(d)) / Math.log1p(far);
    return d ? { x: (dx / d) * r, y: (dy / d) * r } : { x: i * 1e-3, y: 0 };
  });
  for (let turn = 0; turn < 80; turn++)
    for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) {
      const [dx, dy] = [at[i].x - at[j].x, at[i].y - at[j].y], d = Math.hypot(dx, dy);
      if (d >= APART) continue;
      const a = d > 0.01 ? Math.atan2(dy, dx) : i * 2.4, push = (APART - d) / 2;
      at[i].x += Math.cos(a) * push, at[i].y += Math.sin(a) * push;
      at[j].x -= Math.cos(a) * push, at[j].y -= Math.sin(a) * push;
    }
  return at;
}
