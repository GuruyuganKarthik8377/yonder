// What the pages share: the chain, the galaxy, and following a hunt live.
import { patchFor, REACH, survey } from "yonder-kit/clue";
import { Galaxy } from "yonder-kit/galaxy";
import type { StarPoint, System } from "yonder-kit/galaxy";
import galaxyUrl from "yonder-kit/galaxy.wasm?url";
import type { Chain, Place, Snapshot } from "./chain.ts";
import { CONTRACT, NETWORK } from "./config.ts";

export const openGalaxy = (): Promise<Galaxy> => Galaxy.load(fetch(galaxyUrl));

/** Connects to Stellar. In development, ?rehearsal uses a stand-in instead. */
export async function openChain(galaxy: Galaxy): Promise<{ chain: Chain; rehearsal: boolean }> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("rehearsal")) {
    const { Rehearsal } = await import("./rehearsal.ts");
    return { rehearsal: true, chain: new Rehearsal(localStorage, (x, y) => !!galaxy.systemAt(x, y)) };
  }
  const { Stellar } = await import("./stellar.ts");
  return { rehearsal: false, chain: new Stellar(NETWORK, CONTRACT) };
}

/** The address of a page of this site. */
export const pageUrl = (path: string) => `${location.origin}${location.pathname}${import.meta.env.DEV && location.search.includes("rehearsal") ? "?rehearsal" : ""}#/${path}`;

export interface Patch {
  centre: Place;
  stars: System[];
  /** The real stars around the patch, for the eye only. */
  around: StarPoint[];
  /** All at nearly one depth, for a picture where every place counts. */
  flat?: boolean;
}
const patches = new Map<string, Promise<Patch>>();
/** A hunt's patch of the galaxy, worked out once. */
export function patch(galaxy: Galaxy, organiser: string, title: string) {
  const key = `${organiser} ${title}`;
  if (!patches.has(key)) patches.set(key, patchFor(organiser, title).then((centre) => ({ centre, stars: survey(galaxy, centre), around: surroundings(galaxy, centre) })));
  return patches.get(key)!;
}

function surroundings(galaxy: Galaxy, { x, y }: Place) {
  const far = REACH * 2.2;
  return galaxy.areaStars(x - far, y - far, 2 * far, 2 * far)
    .filter((s) => (Math.abs(s.x - x) > REACH || Math.abs(s.y - y) > REACH) && Math.hypot(s.x - x, s.y - y) < far);
}

/** Follows a hunt until stopped. `see` hears every fresh reading; `lost` hears
 *  whether the network is answering. */
export function follow(chain: Chain, id: number, every: number, see: (s: Snapshot) => void, lost: (lost: boolean) => void = () => {}) {
  let timer = 0, stopped = false;
  const look = async () => {
    clearTimeout(timer);
    try {
      const s = await chain.snapshot(id);
      if (stopped) return;
      if (s) see(s);
      lost(false);
    } catch (e) {
      console.warn("could not read the hunt", e);
      if (!stopped) lost(true);
    }
    if (!stopped) timer = window.setTimeout(look, document.hidden ? every * 4 : every);
  };
  timer = window.setTimeout(look, every);
  return { look, stop: () => ((stopped = true), clearTimeout(timer)) };
}
