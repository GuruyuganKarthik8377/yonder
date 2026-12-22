// Star hunts in the browser. The contract explains the idea (contracts/yonder/
// src/hunt.rs): the hidden star's coordinates become a signing key, the hunt
// stores only its public half (the lock), and an answer is the finder's own
// address signed with that key.
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";

/** What makes each hunt's keys its own. All of it is public. */
export interface HuntId {
  organiser: string;
  title: string;
  /** Unix seconds, as in the hunt's rules. */
  endsAt: number | bigint;
}

/** Each guess costs this many rounds of hashing, so that trying every star in
 *  the galaxy is hopeless while one visit takes a moment. Changing it breaks
 *  every existing hunt. */
const ROUNDS = 600_000;

const utf8 = new TextEncoder();

/** The key hidden at (x, y) for one hunt. */
export async function keyAt(hunt: HuntId, x: number, y: number): Promise<Keypair> {
  const place = await crypto.subtle.importKey("raw", utf8.encode(`${x},${y}`), "PBKDF2", false, ["deriveBits"]);
  const salt = utf8.encode(JSON.stringify(["yonder hunt 1", hunt.organiser, hunt.title, String(hunt.endsAt)]));
  const seed = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, place, 256);
  return Keypair.fromRawEd25519Seed(new Uint8Array(seed));
}

/** The lock an organiser stores for a star hidden at (x, y). */
export const lockFor = async (hunt: HuntId, x: number, y: number): Promise<Uint8Array> => (await keyAt(hunt, x, y)).rawPublicKey();

/** Whether the star at (x, y) opens a hunt's lock: on arrival, to tell a finder,
 *  and after the end, to check what the organiser revealed. */
export async function opens(hunt: HuntId, lock: Uint8Array, x: number, y: number): Promise<boolean> {
  const found = await lockFor(hunt, x, y);
  return found.length === lock.length && found.every((b, i) => b === lock[i]);
}

/** The bytes a finder signs: the same as the contract's own answer(). */
export function answer(contract: string, huntId: number, player: string): Uint8Array {
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("yonder"),
    new Address(contract).toScVal(),
    nativeToScVal(huntId, { type: "u32" }),
    new Address(player).toScVal(),
  ]).toXDR();
}

/** The signature to send to solve(), for a player at the right star. */
export const sign = (key: Keypair, contract: string, huntId: number, player: string): Uint8Array =>
  key.sign(answer(contract, huntId, player));
