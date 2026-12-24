// What the pages share: the chain, the galaxy, and a hunt's patch of it.
import { patchFor, REACH, survey } from "yonder-kit/clue";
import { Galaxy } from "yonder-kit/galaxy";
import type { StarPoint, System } from "yonder-kit/galaxy";
import galaxyUrl from "yonder-kit/galaxy.wasm?url";
import type { Chain, Place } from "./chain.ts";
import { CONTRACT, NETWORK } from "./config.ts";

/** A room's Wi-Fi drops things, and nothing works without this one: ask again before giving up. */
export async function openGalaxy(tries = 3): Promise<Galaxy> {
  try {
    return await Galaxy.load(fetch(galaxyUrl));
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((r) => setTimeout(r, 1200));
    return openGalaxy(tries - 1);
  }
}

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

/** A code's address, as the QR shows it: the hunt, then the code. */
export const MEET = /#\/meet\/(\d{1,9})\/([\w-]{144}(?:[\w-]{43})?)$/;

/** The link in the code a computer shows to a phone, to take in its guest account. It holds a wallet's address, and no key. */
export const KEEP = /#\/keep\/(G[A-Z2-7]{55})$/;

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
