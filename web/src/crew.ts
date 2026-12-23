// Working things out from a hunt's crew.
import { REACH } from "yonder-kit/clue";
import { spot } from "./chain.ts";
import type { Hunter, Place } from "./chain.ts";

export type Line = [Place, Place];

/** Joins stars into one constellation: the shortest set of lines that reaches
 *  them all, or what is still missing from one when some are joined already. */
export function constellation(stars: Place[], joined: Line[] = []): Line[] {
  const all = [...new Map(stars.map((s) => [spot(s), s])).values()], leads = new Map(all.map((s) => [spot(s), spot(s)]));
  const group = (s: string): string => (leads.get(s) === s ? s : group(leads.get(s)!));
  /** Puts two stars in one group; false if they are in the same one already. */
  const join = ([a, b]: Line) => {
    const [x, y] = [group(spot(a)), group(spot(b))];
    leads.set(x, y);
    return x !== y;
  };
  joined.forEach(join);
  const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => ({ line: [a, b] as Line, d: (a.x - b.x) ** 2 + (a.y - b.y) ** 2 })));
  return pairs.sort((p, q) => p.d - q.d).map((p) => p.line).filter(join);
}

export interface Results {
  joined: number;
  settled: number;
  found: number;
  /** Median seconds from joining to claiming a star, and to finding the hidden
   *  one; null if nobody did. */
  settling: number | null;
  typical: number | null;
  /** Meetings, and how many people were in at least one. */
  meetings: number;
  mixed: number;
}
export function results(crew: Hunter[]): Results {
  const settled = crew.filter((p) => p.home), found = crew.filter((p) => p.place);
  return {
    joined: crew.length,
    settled: settled.length,
    found: found.length,
    settling: median(settled.map((p) => p.settledAt - p.joinedAt)),
    typical: median(found.map((p) => p.solvedAt - p.joinedAt)),
    meetings: crew.reduce((n, p) => n + p.met.length, 0) / 2,
    mixed: crew.filter((p) => p.met.length).length,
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

/** Everyone who met, once for each pair. */
export function meetings(crew: Hunter[]): [Hunter, Hunter][] {
  const at = new Map(crew.flatMap((p) => (p.home ? [[spot(p.home), p] as const] : []))), done = new Set<Hunter>();
  return crew.flatMap((p) => {
    done.add(p);
    return p.met.flatMap((star): [Hunter, Hunter][] => {
      const other = at.get(spot(star));
      return other && !done.has(other) ? [[p, other]] : [];
    });
  });
}

/** An event's constellation: bright lines between people who met, and faint ones
 *  that hold the rest of the shape together. With no meetings it is all bright. */
export function drawing(crew: Hunter[], centre: Place): { bright: Line[]; faint: Line[] } {
  const near = settlers(crew, centre), met = meetings(near).map(([a, b]): Line => [a.home!, b.home!]), rest = constellation(near.map((p) => p.home), met);
  return met.length ? { bright: met, faint: rest } : { bright: rest, faint: [] };
}

/** The people a player has not met yet, the one whose star is nearest first. */
export function strangers(crew: Hunter[], me: Hunter & { home: Place }, centre: Place) {
  const met = new Set(me.met.map(spot)), far = (p: { home: Place }) => Math.hypot(p.home.x - me.home.x, p.home.y - me.home.y);
  return settlers(crew, centre).filter((p) => p.address !== me.address && !met.has(spot(p.home))).sort((a, b) => far(a) - far(b));
}

/** Whom someone has met, with one more. Stellar's own list may have them already. */
export const andMet = (met: Place[], star: Place): Place[] => (met.some((s) => spot(s) === spot(star)) ? met : [...met, star]);

/** A crew with what a player has just done in it: Stellar's answer to the next
 *  question can still be a moment behind its answer to the last one. */
export function caughtUp(crew: Hunter[], address: string, did: Partial<Hunter>): Hunter[] {
  const seat = crew.find((p) => p.address === address);
  if (!seat) return did.nickname ? [...crew, { address, nickname: did.nickname, joinedAt: 0, place: 0, solvedAt: 0, home: null, settledAt: 0, met: [], ...did }] : crew;
  const met = did.met && did.met.length > seat.met.length;
  if ((seat.home || !did.home) && (seat.place || !did.place) && !met) return crew;
  return crew.map((p) => (p === seat ? { ...p, ...(!p.home && did.home && { home: did.home, settledAt: did.settledAt! }), ...(!p.place && did.place && { place: did.place, solvedAt: did.solvedAt! }), ...(met && { met: did.met }) } : p));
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
