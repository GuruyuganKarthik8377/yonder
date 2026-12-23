// A shared clue: nobody starts with all of it. Everyone in a hunt holds one piece,
// and two people who meet see each other's. Nothing new is stored for this. Who
// holds what follows from the order they joined in, and who has met whom is on
// Stellar already, so every phone works out the same answer.
//
// The pieces are not secret: the whole clue is in the hunt's public record, for
// anyone who goes looking there instead of talking to people.
import { pieces } from "yonder-kit/clue";
import { spot } from "./chain.ts";
import type { Hunt, Hunter, Place, Snapshot } from "./chain.ts";
import { strangers } from "./crew.ts";
import { clockText } from "./ui.ts";

/** When pieces start opening to everyone, and when the last one does, as parts of
 *  a hunt's length. Nobody should be stuck in a small room, or a shy one. */
const OPENING = 0.45, OPEN = 0.8;

/** Which piece a player holds. The first to join hold different ones. */
const holds = (crew: Hunter[], address: string, count: number) => crew.findIndex((p) => p.address === address) % count;

/** When each piece opens to everyone, soonest first, in unix seconds. */
export const openings = ({ startedAt, endsAt }: Pick<Hunt, "startedAt" | "endsAt">, count: number): number[] =>
  Array.from({ length: count }, (_, i) => startedAt + (endsAt - startedAt) * (OPENING + ((OPEN - OPENING) * i) / Math.max(1, count - 1)));

/** What a hunt's clock will show then, near enough. */
export const clockAt = (hunt: Hunt, time: number) => clockText(Math.round((hunt.endsAt - time) / 5) * 5);

/** The pieces open to everyone by now. The last one goes first, because the fewest
 *  people hold it. */
export function open(hunt: Hunt, count: number, now: number): Set<number> {
  const n = openings(hunt, count).filter((t) => now >= t).length;
  return new Set(Array.from({ length: n }, (_, i) => count - 1 - i));
}

/** A player's own piece and those of the people they met. */
export function gathered(crew: Hunter[], player: Hunter, count: number): Set<number> {
  const at = new Map(crew.flatMap((p) => (p.home ? [[spot(p.home), p.address] as const] : [])));
  const friends = player.met.flatMap((star) => at.get(spot(star)) ?? []);
  return new Set([player.address, ...friends].map((a) => holds(crew, a, count)).filter((i) => i >= 0));
}

/** The players who collected every piece by meeting people. */
export const whole = (crew: Hunter[], count: number) => crew.filter((p) => gathered(crew, p, count).size === count);

export interface Hand {
  /** Every piece of the clue; null for the ones this player has not seen. */
  pieces: (string | null)[];
  have: number;
}
/** What a player can see of a shared clue, or null if this hunt's clue is not shared. */
export function hand({ hunt, crew }: Snapshot, address: string, now: number): Hand | null {
  const all = pieces(hunt.clue), me = crew.find((p) => p.address === address);
  if (!all) return null;
  const seen = new Set([...open(hunt, all.length, now), ...(me ? gathered(crew, me, all.length) : [])]);
  return { pieces: all.map((text, i) => (seen.has(i) ? text : null)), have: seen.size };
}

/** The piece someone brings, and whether it is new to the player who met them. */
export function brought(live: Snapshot, me: Hunter, friend: Hunter, now: number): { text: string; fresh: boolean } | null {
  const all = pieces(live.hunt.clue);
  if (!all) return null;
  const i = holds(live.crew, friend.address, all.length), before = { ...me, met: me.met.filter((s) => !friend.home || spot(s) !== spot(friend.home)) };
  return { text: all[i], fresh: !gathered(live.crew, before, all.length).has(i) && !open(live.hunt, all.length, now).has(i) };
}

/** The people who hold a piece this player is missing, the nearest star first. */
export function helpers(live: Snapshot, me: Hunter & { home: Place }, centre: Place, now: number) {
  const mine = hand(live, me.address, now);
  return mine ? strangers(live.crew, me, centre).filter((p) => mine.pieces[holds(live.crew, p.address, mine.pieces.length)] === null) : [];
}
