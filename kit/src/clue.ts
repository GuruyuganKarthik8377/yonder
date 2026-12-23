// Clues. Every hunt gets its own patch of the galaxy, and a clue is a few true
// facts about the hidden star. The organiser's page counts how many stars fit
// the clue; a player's page lights them up.
import type { Galaxy, System } from "./galaxy.ts";

/** A hunt's patch reaches this many cells from its centre in each direction. */
export const REACH = 150;

/** What can be said about a star. Leave a fact out to say nothing about it. */
export interface Facts {
  /** 0 = O to 6 = M. */
  cls?: number;
  worlds?: number;
  /** Worlds that could hold life. */
  living?: number;
  ringed?: number;
  comet?: boolean;
  belt?: boolean;
  /** The first letter of its name. */
  initial?: string;
}
export type Fact = keyof Facts;

/** In the order a clue mentions them. */
export const FACTS: readonly Fact[] = ["cls", "worlds", "living", "ringed", "comet", "belt", "initial"];

/** The centre of a hunt's patch: the same for everyone who knows the hunt, and
 *  different for every organiser and title. */
export async function patchFor(organiser: string, title: string): Promise<{ x: number; y: number }> {
  const seed = new TextEncoder().encode(JSON.stringify(["yonder patch 1", organiser, title]));
  const hash = new DataView(await crypto.subtle.digest("SHA-256", seed));
  const room = 1_000_000 - REACH;
  const at = (offset: number) => (hash.getUint32(offset) % (2 * room + 1)) - room;
  return { x: at(0), y: at(4) };
}

/** Every star system in a patch, about 14,500 of them. */
export function survey(galaxy: Galaxy, centre: { x: number; y: number }): System[] {
  const side = 2 * REACH + 1;
  return galaxy.areaStars(centre.x - REACH, centre.y - REACH, side, side).map((p) => galaxy.systemAt(p.x, p.y)!);
}

/** Everything that can be said about a star. */
export const factsOf = (s: System): Required<Facts> => ({
  cls: s.star.cls,
  worlds: s.planets.length,
  living: s.planets.filter((p) => p.habitable).length,
  ringed: s.planets.filter((p) => p.rings).length,
  comet: s.comet,
  belt: s.belt,
  initial: s.name[0],
});

export function fits(s: System, facts: Facts): boolean {
  const all = factsOf(s);
  return FACTS.every((f) => facts[f] === undefined || facts[f] === all[f]);
}

export const matching = (stars: System[], facts: Facts): System[] => stars.filter((s) => fits(s, facts));

const pick = (all: Required<Facts>, names: Iterable<Fact>): Facts => {
  const wanted = new Set(names);
  return Object.fromEntries(FACTS.filter((f) => wanted.has(f)).map((f) => [f, all[f]]));
};

/** Some of the facts about a star. */
export const say = (s: System, names: Iterable<Fact>): Facts => pick(factsOf(s), names);

export type Difficulty = "too easy" | "easy" | "about right" | "hard" | "too hard";

/** How hard a clue is, from how many stars it leaves to visit. */
export function difficulty(matches: number): Difficulty {
  if (matches <= 2) return "too easy";
  if (matches <= 7) return "easy";
  if (matches <= 30) return "about right";
  return matches <= 90 ? "hard" : "too hard";
}

/** Facts that make a fair clue for a star: enough to leave a handful of stars,
 *  and no more, so that there is something left for hints. */
export function suggest(stars: System[], s: System): Fact[] {
  const chosen: Fact[] = ["cls", "worlds"];
  while (matching(stars, say(s, chosen)).length > 30 && chosen.length < FACTS.length) {
    chosen.push(nextHint(stars, s, chosen)!);
  }
  return chosen;
}

/** The unsaid fact that helps players most, but leaves more than one star if it
 *  can. Undefined once everything has been said. */
export function nextHint(stars: System[], s: System, said: Iterable<Fact>): Fact | undefined {
  const known = [...said];
  const left = FACTS.filter((f) => !known.includes(f)).map((fact) => ({ fact, n: matching(stars, say(s, [...known, fact])).length }));
  left.sort((a, b) => Number(a.n < 2) - Number(b.n < 2) || a.n - b.n);
  return left[0]?.fact;
}

const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const STARS = ["a blue giant", "a blue-white star", "a white star", "a yellow-white star", "a yellow dwarf", "an orange dwarf", "a red dwarf"];
const worlds = (n: number) => `${COUNT[n]} ${n === 1 ? "world" : "worlds"}`;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** One fact as a sentence, for a hint. */
export function sentence(facts: Facts, fact: Fact): string {
  const n = facts[fact] as number;
  switch (fact) {
    case "cls": return `It is ${STARS[n]}.`;
    case "worlds": return `It has ${worlds(n)}.`;
    case "living": return n ? `${capital(COUNT[n])} of its worlds could hold life.` : "None of its worlds could hold life.";
    case "ringed": return n ? `${capital(COUNT[n])} of its worlds ${n === 1 ? "has" : "have"} rings.` : "None of its worlds has rings.";
    case "comet": return facts.comet ? "A comet is falling towards it." : "No comet is near it.";
    case "belt": return facts.belt ? "It has an asteroid belt." : "It has no asteroid belt.";
    case "initial": return `Its name begins with ${facts.initial}.`;
  }
}

/** A clue in words. */
export function clue(facts: Facts): string {
  const said = FACTS.filter((f) => facts[f] !== undefined);
  if (facts.cls === undefined || facts.worlds === undefined) return said.map((f) => sentence(facts, f)).join(" ");
  const opening = `${capital(STARS[facts.cls])} with ${worlds(facts.worlds)}.`;
  return [opening, ...said.filter((f) => f !== "cls" && f !== "worlds").map((f) => sentence(facts, f))].join(" ");
}

const SHARED = "Everyone holds one piece of this clue: ", GAP = " / ";

/** The same facts as a clue to share out, one piece to a player. */
export const share = (facts: Facts): string => SHARED + FACTS.filter((f) => facts[f] !== undefined).map((f) => sentence(facts, f)).join(GAP);

/** The pieces of a shared clue, or null if a hunt gives everyone the whole of it. */
export function pieces(text: string): string[] | null {
  const all = text.startsWith(SHARED) ? text.slice(SHARED.length).split(GAP) : [];
  return all.length > 1 ? all : null;
}
