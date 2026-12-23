// The diary of Daily Stars this browser has played, and the result to share.
import { JUMPS } from "yonder-kit/daily";
import type { Reading } from "yonder-kit/daily";

export interface Entry {
  /** The stars jumped to, in order, as "x,y". */
  jumps: string[];
  found: boolean;
  /** A star claimed from this day's route, and the contract that holds the claim. */
  kept?: { star: string; contract: string };
}
export type Daybook = Record<number, Entry>;

export const finished = (e: Entry | undefined): boolean => !!e && (e.found || e.jumps.length >= JUMPS);

/** The signal as a moon: the nearer, the fuller. */
export const moon = (r: Reading) => (r.found ? "⭐" : ["🌑", "🌓", "🌕"][r.signal]);

/** A result anyone can see without learning where the star is. */
export function shareText(day: number, readings: Reading[], url: string): string {
  const found = readings.some((r) => r.found);
  return `Yonder Daily Star ${day}: ${found ? readings.length : "X"}/${JUMPS}\n${readings.map(moon).join("")}\n${url}`;
}

/** How it has gone so far. A missed day costs nothing, so there is no streak to break. */
export function tally(book: Daybook) {
  const done = Object.values(book).filter(finished);
  return { played: done.length, found: done.filter((e) => e.found).length };
}
