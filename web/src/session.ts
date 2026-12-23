// What this browser remembers: the guest's key, and the secrets of the hunts it
// organises. Everything is for the test network, where nothing has value.
import { Keypair } from "@stellar/stellar-sdk";
import type { Fact } from "yonder-kit/clue";
import type { Chain, Place, Receipt } from "./chain.ts";
import type { Daybook, Entry } from "./daybook.ts";
import { store } from "./store.ts";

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
export const guest = (): Keypair => key(`yonder ${as} key`);
/** Whether an account has been given its test money. */
export const funded = (address: string) => !!read<string[]>("yonder funded accounts")?.includes(address);
export const markFunded = (address: string) => write("yonder funded accounts", [...new Set([...(read<string[]>("yonder funded accounts") ?? []), address])]);
/** The guest's key, once its account has test money in it. */
export async function account(chain: Chain, say: (doing: string) => void): Promise<Keypair> {
  const key = guest(), address = key.publicKey();
  if (!funded(address)) {
    say("Making your Stellar account");
    await chain.fund(address);
    markFunded(address);
  }
  return key;
}
export const organiser = (): Keypair => key("yonder organiser key");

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

/** The stars a guest has ruled out in a hunt, as "x,y". */
export const ruledOut = (contract: string, hunt: number) => new Set(read<string[]>(`yonder ${as} ruled out ${contract} ${hunt}`) ?? []);
export const ruleOut = (contract: string, hunt: number, spots: Set<string>) => write(`yonder ${as} ruled out ${contract} ${hunt}`, [...spots]);

/** What a guest did in a hunt, for the lesson afterwards. */
export type Trail = { join?: Receipt; settle?: Receipt; meet?: Receipt; solve?: Receipt };
export const trail = (contract: string, hunt: number) => read<Trail>(`yonder ${as} trail ${contract} ${hunt}`) ?? {};
export const keepStep = (contract: string, hunt: number, step: keyof Trail, { hash, seconds, fee }: Receipt) =>
  write(`yonder ${as} trail ${contract} ${hunt}`, { ...trail(contract, hunt), [step]: { hash, seconds, fee } });

/** The Daily Stars this guest has played. */
export const daybook = (): Daybook => read<Daybook>(`yonder ${as} daily`) ?? {};
export const keepDay = (day: number, entry: Entry) => write(`yonder ${as} daily`, { ...daybook(), [day]: entry });

/** The nickname from the last hunt, to save typing it again. */
export const nickname = () => read<string>(`yonder ${as} nickname`) ?? "";
export const keepNickname = (name: string) => write(`yonder ${as} nickname`, name);

/** The guest's key, to carry to another device. */
export const carried = () => guest().secret();
/** Uses a key from another device here. The one it replaces is kept, in case it was a mistake.
 *  Its money is checked at the next claim. */
export function adopt(secret: string): string {
  const key = Keypair.fromSecret(secret), old = read<string>(`yonder ${as} key`);
  if (old && old !== secret) write("yonder replaced keys", [...new Set([...(read<string[]>("yonder replaced keys") ?? []), old])]);
  write(`yonder ${as} key`, secret);
  return key.publicKey();
}
