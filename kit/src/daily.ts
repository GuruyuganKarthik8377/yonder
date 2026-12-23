// The Daily Star: one hidden star a day, the same for everybody, and six jumps
// to find it. Everything follows from the date, so there is no server, and
// anyone who reads this can work the answer out. It is for fun, never for money.
import { factsOf, matching, say } from "./clue.ts";
import type { Fact } from "./clue.ts";
import type { System } from "./galaxy.ts";

export const JUMPS = 6;
const DAY = 86_400;
const FIRST = Date.UTC(2026, 11, 23) / 1000 / DAY;

/** Which daily star it is at a time in Unix seconds. The first was on 23 December 2026. */
export const dayAt = (seconds: number) => Math.floor(seconds / DAY) - FIRST + 1;
/** When a day's star makes way for the next, in Unix seconds. */
export const endOf = (day: number) => (FIRST + day) * DAY;

/** The names to give patchFor() for a day's patch of the galaxy. */
export const DAILY = "yonder daily";
export const titleOf = (day: number) => `Daily Star ${day}`;

/** The day's star, and the kind of fact its clue gives away. */
export async function starOf(stars: System[], day: number): Promise<{ star: System; clue: Fact }> {
  const seed = new TextEncoder().encode(JSON.stringify(["yonder daily 1", day]));
  const hash = new DataView(await crypto.subtle.digest("SHA-256", seed));
  // The colour is drawn first, or nearly every answer would be a red dwarf.
  const cls = [1, 2, 3, 4, 5, 6][hash.getUint32(0) % 6];
  const fair = stars.filter((s) => s.star.cls === cls && s.planets.length >= 2);
  const star = fair[hash.getUint32(4) % fair.length], all = factsOf(star);
  // Something it has, unless that alone would nearly give it away.
  const telling = (["living", "ringed", "comet", "belt"] as const).filter((f) => all[f] && matching(stars, say(star, [f])).length > 1000);
  return { star, clue: telling.length ? telling[hash.getUint32(8) % telling.length] : "belt" };
}

/** A signal is strong within the first of these many light years, clear within
 *  the second, and faint beyond. Played out over 150 days, this lets someone who
 *  only taps lit stars win three days in four, and careful play six in seven. */
const STRONG = 40, CLEAR = 110;
/** 0 faint, 1 clear, 2 strong. */
export type Signal = 0 | 1 | 2;

/** What a jump tells you about the hidden star, seen from where you landed. */
export interface Reading {
  found: boolean;
  /** 1: the hidden star is hotter. -1: cooler. 0: the same colour. */
  heat: number;
  /** 1: it has more worlds. -1: fewer. 0: as many. */
  worlds: number;
  signal: Signal;
}

export const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** The nearest and farthest the hidden star can be for a signal. */
export const reach = (signal: Signal): [number, number] => ([[CLEAR, Infinity], [STRONG, CLEAR], [0, STRONG]] as [number, number][])[signal];

export function read(at: System, hidden: System): Reading {
  const far = apart(at, hidden);
  return {
    found: far === 0,
    heat: Math.sign(at.star.cls - hidden.star.cls),
    worlds: Math.sign(hidden.planets.length - at.planets.length),
    signal: far <= STRONG ? 2 : far <= CLEAR ? 1 : 0,
  };
}

/** Whether a star could still be the one, after a jump. */
export function agrees(s: System, at: System, r: Reading): boolean {
  const would = read(at, s);
  return would.found === r.found && would.heat === r.heat && would.worlds === r.worlds && would.signal === r.signal;
}
