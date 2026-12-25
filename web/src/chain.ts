// The site's view of the chain. stellar.ts is the real thing; rehearsal.ts is a
// stand-in with the same rules, for trying the screens without a network.
import type { Beacon } from "yonder-kit/beacon";
import type { Told } from "./proof.ts";
import type { Signer } from "./signer.ts";

export interface Place {
  x: number;
  y: number;
}

export interface Rules {
  title: string;
  clue: string;
  lock: Uint8Array;
  /** The prize for each finder, in stroops. */
  prize: bigint;
  /** How many finders win. */
  places: number;
  /** Unix seconds. */
  endsAt: number;
  /** Certificates a player needs to join. */
  minStars: number;
  /** Whether it may be shown on the map of events. */
  listed: boolean;
}

export interface Hunt extends Rules {
  id: number;
  organiser: string;
  startedAt: number;
  players: number;
  finders: number;
  refunded: boolean;
}

export interface Hunter {
  address: string;
  nickname: string;
  joinedAt: number;
  /** 1 for the first finder; 0 while still looking. */
  place: number;
  solvedAt: number;
  /** The star they claimed here, and when. */
  home: Place | null;
  settledAt: number;
  /** The home stars of the people they met here, in the order they met. */
  met: Place[];
}

/** Everything about a hunt, read in one go. */
export interface Snapshot {
  hunt: Hunt;
  hints: { at: number; text: string }[];
  crew: Hunter[];
  revealed: Place | null;
}

/** A hunt and the people in it, for the map of events. */
export type Gathering = Pick<Snapshot, "hunt" | "crew">;

/** Who discovered a star, and how long its record has left on Stellar. */
export interface Discovery {
  pilot: string;
  ledger: number;
  points: number;
  beacon: Beacon | null;
  /** In the discoverer's words; null if they have not dedicated it. */
  dedicatedTo: string | null;
  /** When it was claimed, in Unix seconds. */
  at: number;
  /** The hunt it was claimed in and that hunt's title, if any. */
  hunt: number | null;
  event: string | null;
}

/** One star in a pilot's sky. */
export interface Claimed extends Place, Omit<Discovery, "pilot"> {}

export interface Pilot {
  stars: number;
  points: number;
  /** The latest star they claimed. */
  home: Place | null;
}

/** A claim, as Stellar announced it. */
export interface News extends Place {
  pilot: string;
  points: number;
  ledger: number;
}

/** Who can sign for an account. */
export interface Keys {
  /** Whether the key it was made with still works. */
  own: boolean;
  /** Every other key that does. */
  others: string[];
}

/** A finished transaction. */
export interface Receipt {
  hash: string;
  /** From sending it to seeing it in a ledger. */
  seconds: number;
  /** What Stellar charged for it, in XLM. */
  fee: number;
}

export interface Chain {
  readonly contract: string;
  snapshot(hunt: number): Promise<Snapshot | null>;
  /** The latest hunts whose organisers put them on the map, newest first. */
  gatherings(): Promise<Gathering[]>;
  /** Which of these stars are claimed, as "x,y". At most 200. */
  claimed(stars: Place[]): Promise<Set<string>>;
  /** Who discovered a star; null while nobody has. */
  discovery(star: Place): Promise<Discovery | null>;
  pilot(address: string): Promise<Pilot>;
  /** Every star a pilot has claimed, newest first. */
  sky(address: string): Promise<Claimed[]>;
  /** Claims Stellar has announced in the last few days, newest first. It forgets
   *  announcements after a week, but never the claims themselves. */
  news(days: number): Promise<News[]>;
  /** Has the contract work out a star from its coordinates alone. */
  star(star: Place): Promise<Told | null>;
  /** The certificate for a claimed star, as a picture's address, or null. */
  certificate(star: Place): Promise<string | null>;
  /** Makes an account and fills it with test money. */
  fund(address: string): Promise<void>;
  /** The keys of these accounts; null for one that doesn't exist. */
  keys(accounts: string[]): Promise<(Keys | null)[]>;
  /** The accounts that a key can sign for, besides its own. */
  heldBy(key: string): Promise<{ address: string; keys: Keys }[]>;
  /** Lets another key sign for the owner's account too. */
  share(owner: Signer, key: string): Promise<Receipt>;
  /** Retires the key an account was made with. The key that takes over has to sign
   *  this itself, so an account can't be handed to a key that doesn't work. */
  retire(keeper: Signer): Promise<Receipt>;
  createHunt(organiser: Signer, rules: Rules): Promise<Receipt & { id: number }>;
  join(player: Signer, hunt: number, nickname: string): Promise<Receipt>;
  claim(pilot: Signer, star: Place): Promise<Receipt>;
  /** Claims a player's home star in a hunt. Its certificate names the event. */
  settle(player: Signer, hunt: number, star: Place): Promise<Receipt>;
  /** Dedicates a star to someone, once and for good. Only its discoverer can. */
  dedicate(pilot: Signer, star: Place, to: string): Promise<Receipt>;
  /** Gives a star's record its full life on Stellar again. Anyone may. */
  relight(payer: Signer, star: Place): Promise<Receipt>;
  /** A code to show someone you meet: signed now, good for one meeting, and for
   *  so many ledgers. */
  invite(player: Signer, hunt: number, life?: number): Promise<string>;
  /** Joins your home star to that of whoever showed you a code. */
  meet(player: Signer, hunt: number, code: string): Promise<Receipt>;
  solve(player: Signer, hunt: number, signature: Uint8Array): Promise<Receipt & { place: number }>;
  hint(organiser: Signer, hunt: number, text: string): Promise<Receipt>;
  reveal(organiser: Signer, hunt: number, star: Place): Promise<Receipt>;
  refund(caller: Signer, hunt: number): Promise<Receipt>;
  /** A page about a transaction, or "" in a rehearsal. */
  link(receipt: Receipt): string;
  /** A page about an account or the contract, or "" in a rehearsal. */
  about(address: string): string;
}

/** What the contract refuses, by its error number, in words for a player. */
export const REFUSALS: Record<number, string> = {
  1: "There is no star there.",
  2: "Someone claimed this star just before you. Pick another.",
  3: "This hunt does not exist. Check the link.",
  4: "The prize or the number of winners is not allowed.",
  5: "Use English letters, numbers and simple punctuation only, and keep it short.",
  6: "A hunt must end in the future, within 30 days.",
  7: "This hunt has ended.",
  8: "This hunt is still running.",
  9: "You are already in this hunt.",
  10: "Join the hunt first.",
  11: "You have already found this star.",
  12: "Every prize has been won.",
  13: "The leftover prizes have already gone back.",
  14: "There is no such certificate.",
  15: "Certificates cannot be moved.",
  16: "This hunt is for players with more certificates. Claim more stars first.",
  17: "This hunt has no room for more hints.",
  18: "This hunt is full.",
  19: "Only its discoverer can dedicate a star.",
  20: "This star is already dedicated.",
  21: "You already have a home star in this hunt.",
  22: "You two have already met.",
  23: "You both need a home star before you can meet.",
  24: "That is your own code. Ask someone else to scan it.",
};

/** What Stellar itself refuses about a code, before the contract is asked. */
export const USED_CODE = "That code has been used. Ask for a new one: it changes by itself.";
export const OLD_CODE = "That code has run out. Ask for a new one: it changes by itself.";

/** The guest's key no longer works for the account. */
export const RETIRED = "This account was handed to a wallet, so the key in this browser no longer works for it.";

/** An error whose message is fit to show as it is. */
export class Refusal extends Error {
  /** The contract's error number, or 0 for everything else. */
  readonly code: number;
  constructor(code: number, message = REFUSALS[code]) {
    super(message ?? "The contract refused this.");
    this.code = code;
  }
}

/** Any failure as a sentence for the player. */
export function plain(error: unknown): string {
  if (error instanceof Refusal) return error.message;
  console.error(error);
  if (navigator.onLine === false) return "You are offline. Reconnect and try again.";
  if (unloaded(error)) return "Part of this page didn't load. Reload it to carry on.";
  return "Couldn't get through. Check your connection and try again.";
}

/** Whether it was one of the site's own files that failed to load, in the words of Chrome, Firefox or Safari. */
export const unloaded = (error: unknown) => /dynamically imported module|importing a module script failed/i.test(String((error as Error)?.message));

export const spot = (p: Place) => `${p.x},${p.y}`;
