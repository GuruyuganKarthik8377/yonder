// What this browser remembers: the guest's key, and the secrets of the hunts it
// organises. Everything is for the test network, where nothing has value.
import { Keypair } from "@stellar/stellar-sdk";
import type { Fact } from "yonder-kit/clue";
import type { Place } from "./chain.ts";

const read = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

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
export const organiser = (): Keypair => key("yonder organiser key");

export interface Secret {
  star: Place;
  /** The facts players have been told so far. */
  said: Fact[];
}
export const secretOf = (contract: string, hunt: number) => read<Secret>(`yonder hunt ${contract} ${hunt}`);
export const keepSecret = (contract: string, hunt: number, secret: Secret) => write(`yonder hunt ${contract} ${hunt}`, secret);

/** The stars a guest has ruled out in a hunt, as "x,y". */
export const ruledOut = (contract: string, hunt: number) => new Set(read<string[]>(`yonder ${as} ruled out ${contract} ${hunt}`) ?? []);
export const ruleOut = (contract: string, hunt: number, spots: Set<string>) => write(`yonder ${as} ruled out ${contract} ${hunt}`, [...spots]);
