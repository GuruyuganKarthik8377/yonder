// When a star's planets line up, and whether a claim sent now would be in time.
import { ALIGNED_FOR } from "yonder-kit/galaxy";
import type { Galaxy, System } from "yonder-kit/galaxy";
import type { Place } from "./chain.ts";
import { LEDGER_MS } from "./config.ts";

export interface Chance {
  /** When the planets are in line. */
  ledger: number;
  planets: number;
  /** A claim sent now lands in time. */
  open: boolean;
  /** Until it opens, or until it closes. */
  seconds: number;
}

/** A claim lands one to four ledgers after the last one we know of. */
const SOONEST = 1, LATEST = 4;
const OPEN_FOR = ALIGNED_FOR - LATEST + SOONEST;

/** The alignment open at a star now, or else the next one within `ahead` ledgers. */
export function chance(galaxy: Galaxy, star: Place, now: number, ahead: number): Chance | null {
  const l = Math.floor(now), first = l + SOONEST + 1 - OPEN_FOR;
  let open = galaxy.nextAlignment(star, first, OPEN_FOR);
  for (let better = open; better; ) if ((better = galaxy.nextAlignment(star, first, OPEN_FOR, better.planets + 1))) open = better;
  if (open) return { ...open, open: true, seconds: ((open.ledger - SOONEST + OPEN_FOR - now) * LEDGER_MS) / 1000 };
  const next = galaxy.nextAlignment(star, l + SOONEST + 1, ahead);
  return next && { ...next, open: false, seconds: ((next.ledger - SOONEST - now) * LEDGER_MS) / 1000 };
}

export interface Coming {
  star: System;
  ledger: number;
  planets: number;
}
/** What lines up around a place: the soonest, the rare ones with four planets,
 *  and the best with five or more. Leaves time to fly there. */
export function almanac(galaxy: Galaxy, near: Place, now: number, reach = 30) {
  const from = Math.floor(now) + 12, hour = 3_600_000 / LEDGER_MS;
  const stars = galaxy.areaStars(near.x - reach, near.y - reach, 2 * reach + 1, 2 * reach + 1).map((p) => galaxy.systemAt(p.x, p.y)!);
  const look = (span: number, least: number) => stars.flatMap((star): Coming[] => {
    const next = star.planets.length >= least ? galaxy.nextAlignment(star, from, span, least) : null;
    return next ? [{ star, ...next }] : [];
  }).sort((a, b) => a.ledger - b.ledger);
  return { soon: look(hour / 2, 3), rare: look(hour * 12, 4), best: look(hour * 12, 5) };
}
/** The first few that are far enough apart for one person to catch each of them. */
export function apart(list: Coming[], most: number, ledgers = 10): Coming[] {
  const out: Coming[] = [];
  for (const c of list) if (out.length < most && (!out.length || c.ledger - out.at(-1)!.ledger >= ledgers)) out.push(c);
  return out;
}
