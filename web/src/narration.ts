// Every line about a star is generated from its facts; nothing here is invented or names a specific star.
// The stars and planets speak for themselves, in short lines. One *phrase* per line is set in italic
// (rendered as <em>, spoken without the marks); "\n" breaks the line on screen.
import type { Planet, System } from "./cosmos.ts";

/** Strip the emphasis marks. */
export const plain = (l: string) => l.replace(/\*/g, "");

// ================= voices =================
// Each line carries the recordings that speak it (public/voice/, made by scripts/record.mjs). There are too many star names
// and figures to record, so the voice leaves them out or rounds them ("about four hundred days") and the subtitle has the rest.
export type Voice = "george" | "lily" | "daniel"; // daniel is the ship
export interface Line {
  text: string;
  clips: string[];
}
const clip = (by: Voice, said: string) => `${by}/${said.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`;
const line = (text: string, by: Voice, ...said: string[]): Line => ({ text, clips: said.map((s) => clip(by, s)) });

/** Who speaks for a star, or for its planet i: worked out from where it sits, so it is the same for everyone, every time. */
export function voiceOf(x: number, y: number, i = -1): Voice {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(i, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) & 1 ? "george" : "lily";
}

/** The stars whose names, and whose planets' names, are recorded: the first jump and the stars claimed first. The rest leave the name to the subtitle. */
export const NAMED: [number, number][] = [[41213, 33836], [1, 3], [117781, 138127]]; // Giaryy, Phabou, Miyoul
const isNamed = (s: System) => NAMED.some(([x, y]) => x === s.x && y === s.y);

/** The question each record opens with; the lines under it answer it. */
export const QUESTIONS = {
  mission: "How many stars has anyone ever seen?",
  galaxy: "Who will be the first to find me?",
  jump: "Ready to cross the dark?",
  arrival: "Has anyone been here before?",
  explorers: "Who got here first?",
};
export const planetQuestion = (p: Planet) => (p.habitable ? "Could life hold on here?" : "How long is a year out here?");

const told = (text: string, by: Voice) => line(text, by, plain(text).replace(/\n/g, " ")); // word for word
/** The title, read aloud as it stands on screen (index.html). */
export const OPENING = told("Yonder. 640 billion stars. Every star computed, never stored. Some have never been seen.", "george");
export const INTRO = [
  told("640 billion of us share this galaxy.\nNone of us is stored anywhere:\neach is *worked out from where it sits*.", "george"),
  line("Our planets keep time with Stellar.\n*One ledger, one planet day.*", "george"), // not recorded yet: it types itself out
  told("Most of us have never been seen.\nThe first explorer to reach one of us\nis *written into the chain, for good*.", "george"),
];
export const HALL_LINE = told("Every flag in this hall\nwas planted on chain,\nand *stays there*.", "george");
/** Opens every Arrival, ahead of the star's own lines, until the lander has been refuelled. */
export const SUPPLY_LINE = told("Long jump. Fly to the *ring station*\nto refuel and pick up essentials.", "daniel");
const COURSE = "Course plotted.", WARP = "Plotting a jump. Hold on.", CLAIM = "Recorded on the chain. I am yours, for good.";
export function courseLine(s: System): Line {
  const l = line(`Course plotted: ${s.x}, ${s.y}.\nMy name is *${s.name}*.`, "daniel", COURSE);
  if (isNamed(s)) l.clips.push(clip(voiceOf(s.x, s.y), nameSaid(s))); // the star answers the ship
  return l;
}
export const warpLine = (s: System) => line(`Plotting a jump to ${s.x}, ${s.y}.\n*Hold on.*`, "daniel", WARP);
export const claimLine = (s: System, h: number) => line(`Recorded in ledger ${h.toLocaleString("en-US")}.\n*I am yours, for good.*`, voiceOf(s.x, s.y), CLAIM);

/** What the ship says, as it is spoken: ship.ts shows the same notes, some with names or figures in them. */
export const SHIP_LINES = [
  "Tank empty: weak reserve thrusters only. Auto-dock still works.",
  "Fuel low: dock at the ring station to refuel.",
  "Tank full. No fuel limits from here on.",
  "Landing. Any key takes the controls.",
  "Touchdown.",
  "Hard impact. Come in slower to land.",
  "Ignition.",
  "Lift-off.",
  "Manual control.",
  "Auto-dock: lining up and matching spin. Any key takes the controls.",
  "Spin matched. Closing in.",
  "Off the axis. Backing off.",
  "Second approach. Holding the axis.",
  "Docked. Latches closed.",
  "Docked. Latches closed. Slowing the spin.",
  "Releasing the latches.",
  "Undocked.",
  "Clear of the port.",
  "Too fast: bounced off the collar.",
  "Spin not matched: bounced off the collar.",
  "Not lined up: bounced off the collar.",
  "Hull contact. Keep clear of the station.",
  "Hull temperature critical. Pulled back from the star.",
  "Asteroid strike. Slow down in the belt.",
  "An asteroid has struck the station. It is spinning.",
  "The station is spinning. Auto-dock: matching it. Any key takes the controls.",
  "The star's pull is stronger than your thrust: boost out with Shift.",
  "The star's pull is stronger than your thrust: use Auto-dock.",
];
export const shipClip = (said: string) => clip("daniel", said);

const TEENS = "no one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** 0 ("no") to 1,000 in words. */
const words = (n: number): string =>
  n < 20 ? TEENS[n] : n < 100 ? TENS[Math.floor(n / 10) - 2] + (n % 10 ? `-${TEENS[n % 10]}` : "")
  : n === 1000 ? "a thousand" : `${TEENS[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${words(n % 100)}` : ""}`;
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const an = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a");

// The lengths of year there are recordings for; anything else is rounded to the nearest and called "about".
const upTo = (from: number, to: number, step: number) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
const DAYS = [15, 20, 25, ...upTo(30, 100, 10), 150, ...upTo(200, 700, 100)], YEARS = [...upTo(2, 12, 1), 15, ...upTo(20, 100, 10), 150, ...upTo(200, 1000, 100)];
const nearest = (n: number, list: number[]) => list.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
const yearSaid = (long: string) => `One of my years lasts ${long}.`;
function yearOf(days: number) {
  const n = Math.round(days), years = days / 365.25;
  return yearSaid(
    days < 2 ? "less than two days" : n <= 12 ? `${words(n)} days` : days < 730 ? `about ${words(nearest(n, DAYS))} days`
    : years < 1050 ? `about ${words(nearest(years, YEARS))} Earth years` : "more than a thousand Earth years");
}

const starSaid = (kind: string, cls: string, name = "") => `I am ${name && `${name}, `}${an(kind)} ${kind}, class ${cls}.`;
const nameSaid = (s: System) => `My name is ${s.name}.`;
const countSaid = (n: number) => `${cap(words(n))} planet${n === 1 ? " turns" : "s turn"} around me.`;
const moonsSaid = (n: number) => `I have ${words(n)} moon${n === 1 ? "" : "s"}.`;
const worldOf = (typeName: string) => ((t) => (/(world|giant|planet)$/.test(t) ? t : `${t} world`))(typeName.toLowerCase());
const typeSaid = (type: string, name = "") => `I am ${name && `${name}, `}${an(type)} ${type}.`;
const zoneSaid = (name: string) => `${name} lies in my habitable zone.`;
const ZONE = "One of my planets lies in my habitable zone.", COMET = "A comet is falling toward me.", RINGS = "I have rings.";
const PRIZE = "I sit inside the habitable zone. I am the prize.", NO_LIFE = "I orbit inside the habitable zone, but I am no world for life.";

/** Every recording there must be, and who speaks it: scripts/record.mjs makes them and voice.test.mjs checks them. `named`: the stars of NAMED. */
export function voiceScript(named: System[]): { file: string; by: Voice; said: string }[] {
  const all: [Voice, string][] = [OPENING, ...INTRO.filter((l) => l.clips.length), HALL_LINE].map((l) => ["george", plain(l.text).replace(/\n/g, " ")]);
  for (const said of [plain(SUPPLY_LINE.text).replace(/\n/g, " "), COURSE, WARP, ...SHIP_LINES]) all.push(["daniel", said]);
  for (const by of ["george", "lily"] as const)
    for (const said of [
      ...["O blue giant", "B blue-white star", "A white star", "F yellow-white star", "G yellow dwarf", "K orange dwarf", "M red dwarf"].map((k) => starSaid(k.slice(2), k[0])),
      ...upTo(0, 8, 1).map(countSaid), ZONE, COMET, CLAIM,
      ...["molten world", "barren world", "greenhouse world", "desert world", "terran world", "ocean world", "frozen world", "gas giant", "ice giant", "dwarf planet"].map((t) => typeSaid(t)),
      ...[1, ...upTo(2, 12, 1), ...DAYS, 731, ...YEARS.slice(1).map((y) => y * 365.25), 1e6].map(yearOf),
      ...upTo(0, 24, 1).map(moonsSaid), RINGS, PRIZE, NO_LIFE,
    ]) all.push([by, said]);
  for (const s of named) {
    const by = voiceOf(s.x, s.y);
    all.push([by, nameSaid(s)], [by, starSaid(s.star.kind, s.star.spectral[0], s.name)]);
    s.planets.forEach((p, i) => {
      all.push([voiceOf(s.x, s.y, i), typeSaid(worldOf(p.typeName), `${s.name} ${p.letter}`)]);
      if (p.habitable) all.push([by, zoneSaid(`${s.name} ${p.letter}`)]);
    });
  }
  return all.map(([by, said]) => ({ file: clip(by, said), by, said }));
}

// Only facts from the star's own data.
export function captainsLog(s: System): Line[] {
  const n = s.planets.length, by = voiceOf(s.x, s.y);
  const lines = [
    line(`I am ${s.name},\n${an(s.star.kind)} *${s.star.kind}*,\nspectral class ${s.star.spectral}.`, by, starSaid(s.star.kind, s.star.spectral[0], isNamed(s) ? s.name : "")),
    line(n === 0 ? "No planets turn around me." : `*${cap(words(n))} planet${n === 1 ? "" : "s"}* ${n === 1 ? "turns" : "turn"} around me.`, by, countSaid(n)),
  ];
  const hab = s.planets.filter((p) => p.habitable);
  if (hab.length) lines.push(line(`${hab.map((p) => `${s.name} ${p.letter}`).join(" and ")}\n${hab.length > 1 ? "lie" : "lies"} in my *habitable zone*.`, by, ...(isNamed(s) ? hab.map((p) => zoneSaid(`${s.name} ${p.letter}`)) : [ZONE])));
  if (s.comet) lines.push(line("A comet is *falling toward me*.", by, COMET));
  return lines;
}

export function planetLines(s: System, p: Planet): Line[] {
  const days = p.periodMDays / 1000, by = voiceOf(s.x, s.y, s.planets.indexOf(p));
  const yr = days < 2 ? `${days.toFixed(1)} days` : days < 730 ? `${Math.round(days)} days` : `${(days / 365.25).toFixed(1)} Earth years`;
  const size = (p.radiusCE / 100).toFixed(2).replace(/\.?0+$/, "");
  const moons = p.moons === 0 ? "no moons" : p.moons === 1 ? "one moon" : `${p.moons} moons`;
  const type = worldOf(p.typeName);
  const lines = [
    line(`I am ${s.name} ${p.letter},\n${an(type)} *${type}*,\n${size} times the radius of Earth.`, by, typeSaid(type, isNamed(s) ? `${s.name} ${p.letter}` : "")),
    line(`One of my years lasts *${yr}*.\nI have ${moons}${p.rings ? ", and rings" : ""}.`, by, yearOf(days), moonsSaid(p.moons), ...(p.rings ? [RINGS] : [])),
  ];
  if (p.habitable) lines.push(line("I sit inside the habitable zone.\n*I am the prize.*", by, PRIZE));
  else if (p.inHabitable) lines.push(line("I orbit inside the habitable zone,\nbut I am *no world for life*.", by, NO_LIFE));
  return lines;
}
