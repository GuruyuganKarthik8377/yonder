// Who signs for a player: a key this browser made, or a wallet that asks its
// owner first. The rest of the site does not need to know which.
import type { Keypair, Transaction } from "@stellar/stellar-sdk";
import { byKey } from "yonder-kit/meet";
import type { Approve } from "yonder-kit/meet";

export interface Signer {
  /** The account that acts. */
  publicKey(): string;
  /** The key that signs for it: the account's own, or a wallet's that keeps it. */
  by(): string;
  /** Whether each signature needs a yes from the owner. */
  readonly asks: boolean;
  /** Signs a transaction. `what` says in a few words what it does. */
  sign(call: Transaction, what: string): Promise<Transaction>;
  /** Signs a permission that someone else will send. */
  approve: Approve;
}

/** A key held by this browser. It signs at once, for its own account or for one it was handed. */
export const keyed = (key: Keypair, account = key.publicKey()): Signer => ({
  publicKey: () => account,
  by: () => key.publicKey(),
  asks: false,
  sign: async (call) => (call.sign(key), call),
  approve: byKey(key),
});
