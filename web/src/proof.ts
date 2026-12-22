// "Ask the chain": the contract works a star out from its coordinates, and the
// page sets that beside its own answer, value by value.
import type { System } from "yonder-kit/galaxy";
import { points } from "yonder-kit/galaxy";

/** A star as the contract's star() describes it: StarInfo in its star.rs. */
export interface Told {
  name: string;
  class: string;
  subclass: number;
  kind: string;
  rarity: string;
  temp_k: number;
  mass: number;
  light: number;
  radius: number;
  habitable_from: number;
  habitable_to: number;
  frost_line: number;
  planets: { kind: string; orbit: number; period: number; phase: number; radius: number; rings: boolean; moons: number; habitable: boolean }[];
  points: number;
}

/** What this browser worked out, put the way the contract would. */
export const asTold = (s: System): Told => ({
  name: s.name, class: s.star.spectral[0], subclass: Number(s.star.spectral.slice(1)), kind: s.star.kind, rarity: s.star.rarity,
  temp_k: s.star.tempK, mass: s.star.massMS, light: s.star.lumMS, radius: s.star.radiusMS,
  habitable_from: s.hzInnerMAU, habitable_to: s.hzOuterMAU, frost_line: s.frostMAU,
  planets: s.planets.map((p) => ({ kind: p.typeName.toLowerCase(), orbit: p.orbitMAU, period: p.periodMDays, phase: p.phaseMDeg, radius: p.radiusCE, rings: p.rings, moons: p.moons, habitable: p.habitable })),
  points: points(s),
});

export interface Row {
  label: string;
  text: string;
  /** Every value behind the text, which is what gets compared. */
  values: unknown[];
}
const au = (m: number) => `${(m / 1000).toFixed(m < 100 ? 3 : m < 10_000 ? 2 : 1)} AU`;
const suns = (m: number) => `${(m / 1000).toFixed(m < 100 ? 3 : 2)} × Sun`;

export function rows(t: Told): Row[] {
  const row = (label: string, text: string, ...values: unknown[]): Row => ({ label, text, values });
  return [
    row("Name", t.name, t.name),
    row("Class", `${t.class}${t.subclass} ${t.kind}`, t.class, t.subclass, t.kind),
    row("Rarity", t.rarity, t.rarity, t.points),
    row("Surface", `${t.temp_k.toLocaleString("en-US")} K`, t.temp_k),
    row("Mass", suns(t.mass), t.mass),
    row("Brightness", suns(t.light), t.light),
    row("Radius", suns(t.radius), t.radius),
    ...t.planets.map((p, i) => row(`Planet ${"bcdefghi"[i]}`, `${p.kind} · ${au(p.orbit)}`, p.kind, p.orbit, p.period, p.phase, p.radius, p.rings, p.moons, p.habitable)),
    row("Habitable zone", `${au(t.habitable_from).slice(0, -3)}–${au(t.habitable_to)}`, t.habitable_from, t.habitable_to),
    row("Frost line", au(t.frost_line), t.frost_line),
  ];
}

/** How many of the values differ. */
export function differences(mine: Row[], theirs: Row[]): number {
  const all = (r: Row[]) => r.flatMap((x) => x.values);
  const [a, b] = [all(mine), all(theirs)];
  return a.filter((v, i) => v !== b[i]).length + Math.max(0, b.length - a.length);
}
