// Varial, the Stellar wallet that was called Freighter: an extension of the
// player's own browser. It holds the key and shows its owner every request.
// Yonder only ever sees the address and the signatures.
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import type { Approve } from "yonder-kit/meet";
import { whileAsking } from "./asking.ts";
import { Refusal } from "./chain.ts";
import { NETWORK } from "./config.ts";
import type { Signer } from "./signer.ts";
import { short } from "./ui.ts";

export const WALLET = "Varial";
export const WALLET_SITE = "https://varialwallet.com";
/** The error it answers with when its owner says no. */
const DECLINED = -4;
/** It answers some questions only when it is there, so this is the longest wait. */
const QUIET_MS = 3000;

/** The part of Varial's own kit that Yonder uses. */
type Answer<T> = Promise<T & { error?: { code: number; message: string } }>;
type Wanted = { networkPassphrase: string; address: string };
export interface Kit {
  isConnected(): Answer<{ isConnected: boolean }>;
  requestAccess(): Answer<{ address: string }>;
  getAddress(): Answer<{ address: string }>;
  getNetwork(): Answer<{ networkPassphrase: string }>;
  signTransaction(call: string, wanted: Wanted): Answer<{ signedTxXdr: string }>;
  signAuthEntry(asked: string, wanted: Wanted): Answer<{ signedAuthEntry: string | null }>;
  disconnect(): Answer<object>;
}
/** Fetched only for those who use a wallet. */
const varial = async (): Promise<Kit> => (await import("@stellar/varial-sdk")).default;

const soon = <T>(answer: Promise<T>, otherwise: T) => Promise.race([answer, new Promise<T>((r) => setTimeout(r, QUIET_MS, otherwise))]);
const no = (error: { code: number; message: string }, so = "nothing was sent") => new Refusal(0, error.code === DECLINED ? `You said no in ${WALLET}, so ${so}.` : `${WALLET} could not do that. It said: ${error.message}`);

/** Whether a browser can have the extension. Phones can't. */
export const canHaveWallet = () => !matchMedia("(hover: none) and (pointer: coarse)").matches;

export const installed = async (kit?: Kit) => (await soon((kit ?? (await varial())).isConnected(), { isConnected: false })).isConnected;
/** Asks the owner to let Yonder see their address. */
export async function address(kit?: Kit): Promise<string> {
  const { address, error } = await (kit ?? (await varial())).requestAccess();
  if (error || !address) throw no(error ?? { code: DECLINED, message: "" }, "it is not connected");
  return address;
}
/** Whether it is set to the network Yonder is on, as far as it will say. */
export async function rightNetwork(kit?: Kit): Promise<boolean> {
  const { networkPassphrase } = await soon((kit ?? (await varial())).getNetwork(), { networkPassphrase: "" });
  return !networkPassphrase || networkPassphrase === NETWORK.passphrase;
}
/** The account it is on now, or "" if it is locked or won't say. */
export const current = async (kit?: Kit) => (await soon((kit ?? (await varial())).getAddress(), { address: "" })).address;
/** Has it forget that it knows Yonder. */
export const leave = async () => void (await soon((await varial()).disconnect().catch(() => ({})), {}));

export class Wallet implements Signer {
  readonly asks = true;
  #address: string;
  #account: string;
  #kit: () => Promise<Kit>;
  #waiting: typeof whileAsking;

  /** `account`: the account it signs for, if that is one it was handed rather than its own. */
  constructor(address: string, account = address, kit = varial, waiting = whileAsking) {
    this.#address = address;
    this.#account = account;
    this.#kit = kit;
    this.#waiting = waiting;
  }

  publicKey = () => this.#account;
  by = () => this.#address;

  async sign(call: Transaction, what: string): Promise<Transaction> {
    const { signedTxXdr } = await this.#ask(what, (kit, wanted) => kit.signTransaction(call.toXDR(), wanted));
    if (!signedTxXdr) throw no({ code: 0, message: "no signature" });
    const signed = TransactionBuilder.fromXDR(signedTxXdr, NETWORK.passphrase) as Transaction, hash = call.hash();
    // Only the very transaction that was asked for, signed by this key, may be sent.
    if (!this.#signed(hash, signed.signatures.map((s) => s.signature.value)) || !same(signed.hash(), hash)) throw this.#other();
    return signed;
  }

  approve: Approve = async (asked, hash) => {
    const { signedAuthEntry } = await this.#ask("sign a code for one meeting", (kit, wanted) => kit.signAuthEntry(asked.toXDR("base64"), wanted));
    const signature = Uint8Array.from(atob(signedAuthEntry ?? ""), (c) => c.charCodeAt(0));
    if (!this.#signed(hash, [signature])) throw this.#other();
    return signature;
  };

  /** Checks that it is ready, so that nobody is asked in vain, then asks. */
  async #ask<T extends object>(what: string, question: (kit: Kit, wanted: Wanted) => Answer<T>): Promise<T> {
    const kit = await this.#kit();
    if (!(await installed(kit))) throw new Refusal(0, `${WALLET} is not answering. Check that it is turned on in this browser, then reload the page.`);
    const [right, now] = await Promise.all([rightNetwork(kit), current(kit)]);
    if (!right) throw new Refusal(0, `${WALLET} is on another network. Switch it to Test Net, then try again.`);
    if (now && now !== this.#address) throw this.#other();
    let giveUp = () => {};
    const cancelled = new Promise<never>((_, reject) => (giveUp = () => reject(new Refusal(0, "Cancelled, so nothing was sent."))));
    const answer = await this.#waiting(WALLET, what, Promise.race([question(kit, { networkPassphrase: NETWORK.passphrase, address: this.#address }), cancelled]), giveUp);
    if (answer.error) throw no(answer.error);
    return answer;
  }

  #signed = (hash: Uint8Array, signatures: Uint8Array[]) => signatures.some((s) => s.length === 64 && Keypair.fromPublicKey(this.#address).verify(hash, s));
  #other = () => new Refusal(0, `You connected ${short(this.#address)}, but ${WALLET} is on another account. Switch back to it there, then try again.`);
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
