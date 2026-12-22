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
