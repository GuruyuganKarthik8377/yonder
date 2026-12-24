// Meeting someone, in the browser. The first person signs in advance that they
// will meet someone in a hunt, and shows it as a code. Whoever scans the code
// turns it back into Stellar's own proof of that signature, an authorization
// entry, and sends it with theirs. The contract explains the rest (contracts/
// yonder/src/hunt.rs). No server ever sees a code.
import { Address, buildAuthorizationEntryPreimage, hash, Keypair, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";

/** Ledgers a code lasts: about two minutes. */
export const CODE_LIFE = 24;
/** Signs what an account agrees to, given whole and as the hash to sign. A key
 *  does it at once; a wallet asks its owner first. */
export type Approve = (asked: xdr.HashIdPreimage, hash: Uint8Array) => Uint8Array | Promise<Uint8Array>;
export const byKey = (key: Keypair): Approve => (_, hash) => key.sign(hash);
/** An account, a number used once, the last ledger, and a signature. The key that
 *  signed follows, if it is not the account's own. */
const PARTS = [32, 8, 4, 64], SIZE = PARTS.reduce((a, b) => a + b), KEY = 32;
/** How a code looks when it is written out. */
export const CODE = /^[\w-]{144}(?:[\w-]{43})?$/;

interface Code {
  who: string;
  /** The key that signed: the account's own, or that of a wallet it was handed to. */
  by: string;
  nonce: bigint;
  /** The last ledger it works in. */
  until: number;
  signature: Uint8Array;
}

/** A call to meet(), as the contract and its signers see it. */
export const meetCall = (contract: string, ...args: xdr.ScVal[]) => new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: "meet", args });
export const permits = (call: xdr.InvokeContractArgs) =>
  new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call), subInvocations: [] });

/** The entry a code stands for. It names the hunt, but not who will scan it. */
function entryOf({ who, by, nonce, until, signature }: Code, contract: string, hunt: number): xdr.SorobanAuthorizationEntry {
  const part = (key: string, value: Uint8Array) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: xdr.ScVal.scvBytes(value) });
  const signed = xdr.ScVal.scvVec([xdr.ScVal.scvMap([part("public_key", StrKey.decodeEd25519PublicKey(by)), part("signature", signature)])]);
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(new xdr.SorobanAddressCredentials({ address: new Address(who).toScAddress(), nonce, signatureExpirationLedger: until, signature: signed })),
    rootInvocation: permits(meetCall(contract, nativeToScVal(hunt, { type: "u32" }))),
  });
}
const agreed = (code: Code, contract: string, hunt: number, passphrase: string) => buildAuthorizationEntryPreimage(entryOf(code, contract, hunt), code.until, passphrase);

/** Has `who` sign a code that is good until ledger `until`, with the key `by`. */
export async function invite(who: string, approve: Approve, contract: string, hunt: number, until: number, passphrase: string, by = who): Promise<string> {
  const nonce = new DataView(crypto.getRandomValues(new Uint8Array(8)).buffer).getBigInt64(0);
  const code: Code = { who, by, nonce, until, signature: new Uint8Array(64) }, asked = agreed(code, contract, hunt, passphrase);
  code.signature = await approve(asked, hash(asked.toXDR()));
  const out = new Uint8Array(by === who ? SIZE : SIZE + KEY), view = new DataView(out.buffer);
  out.set(StrKey.decodeEd25519PublicKey(code.who));
  view.setBigInt64(32, nonce);
  view.setUint32(40, code.until);
  out.set(code.signature, 44);
  if (by !== who) out.set(StrKey.decodeEd25519PublicKey(by), SIZE);
  return btoa(String.fromCharCode(...out)).replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
}

function read(text: string): Code {
  const all = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)), view = new DataView(all.buffer);
  const who = StrKey.encodeEd25519PublicKey(all.slice(0, 32)), by = all.length > SIZE ? StrKey.encodeEd25519PublicKey(all.slice(SIZE)) : who;
  return { who, by, nonce: view.getBigInt64(32), until: view.getUint32(40), signature: all.slice(44, SIZE) };
}
/** Whose code it is. Anyone can write one, so this proves nothing until the
 *  contract has checked the signature. */
export const inviter = (code: string): string => read(code).who;
/** The key that signed it. */
export const signedBy = (code: string): string => read(code).by;
/** A code as the entry to send with a call to meet(). */
export const approval = (code: string, contract: string, hunt: number) => entryOf(read(code), contract, hunt);

/** Whether a code was really signed by the key it names, for this hunt. Whether that
 *  key speaks for the account, only Stellar can say. */
export function genuine(code: string, contract: string, hunt: number, passphrase: string): boolean {
  const c = read(code);
  return Keypair.fromPublicKey(c.by).verify(hash(agreed(c, contract, hunt, passphrase).toXDR()), c.signature);
}
export const lastLedger = (code: string) => read(code).until;
