// Working things out from a hunt's crew.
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
  /** Median seconds from joining to finding the star; null if nobody did. */
  typical: number | null;
}
export function results(crew: Hunter[]): Results {
  const times = crew.filter((p) => p.place).map((p) => p.solvedAt - p.joinedAt).sort((a, b) => a - b), mid = times.length >> 1;
  return {
    joined: crew.length,
    settled: crew.filter((p) => p.home).length,
    found: times.length,
    typical: times.length ? (times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2) : null,
  };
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
