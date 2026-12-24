// What this browser remembers: who plays, the guest's key, and the secrets of the
// hunts it organises. Everything is for the test network, where nothing has value.
import { Keypair } from "@stellar/stellar-sdk";
import type { Fact } from "yonder-kit/clue";
import type { Chain, Place, Receipt } from "./chain.ts";
import type { Daybook, Entry } from "./daybook.ts";
import { keyed } from "./signer.ts";
import type { Signer } from "./signer.ts";
import { store } from "./store.ts";
import { Wallet } from "./wallet.ts";

const read = <T>(key: string): T | null => {
  try {
    return JSON.parse(store.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => store.setItem(key, JSON.stringify(value));

/** In development, ?as=ana keeps several guests apart in one browser. */
const as = (import.meta.env.DEV && new URLSearchParams(location.search).get("as")) || "guest";

function key(name: string): Keypair {
  const saved = read<string>(name);
  if (saved) return Keypair.fromSecret(saved);
  const fresh = Keypair.random();
  write(name, fresh.secret());
  return fresh;
}

export const hasGuest = () => !!read<string>(`yonder ${as} key`);
const guestKey = (): Keypair => key(`yonder ${as} key`);
export const guest = (): Signer => keyed(guestKey());

/** The address of the wallet they connected, or null. The wallet keeps the key. */
export const wallet = () => read<string>(`yonder ${as} wallet`);
/** The account that was handed to this wallet and that it plays as now, or null
 *  while it plays as its own. */
export const kept = () => (wallet() ? read<string>(`yonder ${as} kept`) : null);
export function useWallet(address: string | null, account: string | null = null) {
  write(`yonder ${as} wallet`, address);
  write(`yonder ${as} kept`, account);
}
/** Whoever plays now: their wallet if they connected one, or else the guest. */
export function player(): Signer {
  const address = wallet();
  return address ? new Wallet(address, kept() ?? address) : guest();
}
/** The player's address, or "" until they have one. */
export const myAddress = () => kept() ?? wallet() ?? (hasGuest() ? guest().publicKey() : "");

/** Whether this browser let a wallet sign for its guest's account. */
export const handedOver = () => hasGuest() && read<string>(`yonder ${as} handed over`) === guest().publicKey();
export const markHandedOver = () => write(`yonder ${as} handed over`, guest().publicKey());
/** Puts the guest's key away. The next time one is needed, there is a new account. */
export function letGo() {
  setAside(guestKey().secret());
  write(`yonder ${as} key`, null);
}
const setAside = (secret: string) => write("yonder replaced keys", [...new Set([...(read<string[]>("yonder replaced keys") ?? []), secret])]);

/** Whether an account has been given its test money. */
export const funded = (address: string) => !!read<string[]>("yonder funded accounts")?.includes(address);
export const markFunded = (address: string) => write("yonder funded accounts", [...new Set([...(read<string[]>("yonder funded accounts") ?? []), address])]);
/** The player, once their account has test money in it. A guest whose account a
 *  wallet took over starts afresh, with a new one. */
export async function account(chain: Chain, say: (doing: string) => void, who = player()): Promise<Signer> {
  if (!who.asks && handedOver() && who.publicKey() === guest().publicKey() && (await chain.keys([who.publicKey()]))[0]?.own === false) {
    letGo();
    who = guest();
  }
  const address = who.publicKey();
  if (!funded(address)) {
    say(who.asks ? "Getting your account ready" : "Making your Stellar account");
    await chain.fund(address);
    markFunded(address);
  }
  return who;
}

/** Who opens hunts here: their wallet, or else a key kept for that. */
export function organiser(): Signer {
  return wallet() ? player() : keyed(key("yonder organiser key"));
}
/** Whoever opened a hunt, if it was from here. */
export function organiserOf(address: string): Signer | null {
  const own = keyed(key("yonder organiser key")), signs = wallet();
  return own.publicKey() === address ? own : signs && (address === signs || address === kept()) ? new Wallet(signs, address) : null;
}

export interface Secret {
  star: Place;
  /** The facts players have been told so far. */
  said: Fact[];
}
export const secretOf = (contract: string, hunt: number) => read<Secret>(`yonder hunt ${contract} ${hunt}`);
export const keepSecret = (contract: string, hunt: number, secret: Secret) => write(`yonder hunt ${contract} ${hunt}`, secret);

/** The hunts this browser opened, oldest first: only it can run them. */
export interface Opened {
  id: number;
  title: string;
  endsAt: number;
}
export const openedHunts = (contract: string) => read<Opened[]>(`yonder hunts ${contract}`) ?? [];
export const keepOpened = (contract: string, hunt: Opened) => write(`yonder hunts ${contract}`, [...openedHunts(contract), hunt].slice(-20));

/** A guest and a wallet can both have played here, and each has its own notes. */
const notes = (who: Signer) => (who.asks ? who.publicKey() : as);

/** The stars a player has ruled out in a hunt, as "x,y". */
export const ruledOut = (who: Signer, contract: string, hunt: number) => new Set(read<string[]>(`yonder ${notes(who)} ruled out ${contract} ${hunt}`) ?? []);
export const ruleOut = (who: Signer, contract: string, hunt: number, spots: Set<string>) => write(`yonder ${notes(who)} ruled out ${contract} ${hunt}`, [...spots]);

/** What a player did in a hunt, for the lesson afterwards. */
export type Trail = { join?: Receipt; settle?: Receipt; meet?: Receipt; solve?: Receipt };
export const trail = (who: Signer, contract: string, hunt: number) => read<Trail>(`yonder ${notes(who)} trail ${contract} ${hunt}`) ?? {};
export const keepStep = (who: Signer, contract: string, hunt: number, step: keyof Trail, { hash, seconds, fee }: Receipt) =>
  write(`yonder ${notes(who)} trail ${contract} ${hunt}`, { ...trail(who, contract, hunt), [step]: { hash, seconds, fee } });

/** The Daily Stars played in this browser. */
export const daybook = (): Daybook => read<Daybook>(`yonder ${as} daily`) ?? {};
export const keepDay = (day: number, entry: Entry) => write(`yonder ${as} daily`, { ...daybook(), [day]: entry });

/** The nickname from the last hunt, to save typing it again. */
export const nickname = () => read<string>(`yonder ${as} nickname`) ?? "";
export const keepNickname = (name: string) => write(`yonder ${as} nickname`, name);

/** The guest's key, to carry to another device. */
export const carried = () => guestKey().secret();
/** Uses a key from another device here. The one it replaces is kept, in case it was a mistake.
 *  Its money is checked at the next claim. */
export function adopt(secret: string): string {
  const key = Keypair.fromSecret(secret), old = read<string>(`yonder ${as} key`);
  if (old && old !== secret) setAside(old);
  write(`yonder ${as} key`, secret);
  return key.publicKey();
}
