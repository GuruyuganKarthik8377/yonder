// Meeting someone, in the browser. The first person signs in advance that they
// will meet someone in a hunt, and shows it as a code. Whoever scans the code
// turns it back into Stellar's own proof of that signature, an authorization
// entry, and sends it with theirs. The contract explains the rest (contracts/
// yonder/src/hunt.rs). No server ever sees a code.
import { Address, buildAuthorizationEntryPreimage, hash, Keypair, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";

/** Ledgers a code lasts: about two minutes. */
export const CODE_LIFE = 24;
/** An account, a number used once, the last ledger, and a signature. */
const PARTS = [32, 8, 4, 64], SIZE = PARTS.reduce((a, b) => a + b);
/** How a code looks when it is written out. */
export const CODE = /^[\w-]{144}$/;

interface Code {
  who: string;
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
function entryOf({ who, nonce, until, signature }: Code, contract: string, hunt: number): xdr.SorobanAuthorizationEntry {
  const part = (key: string, value: Uint8Array) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: xdr.ScVal.scvBytes(value) });
  const signed = xdr.ScVal.scvVec([xdr.ScVal.scvMap([part("public_key", StrKey.decodeEd25519PublicKey(who)), part("signature", signature)])]);
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(new xdr.SorobanAddressCredentials({ address: new Address(who).toScAddress(), nonce, signatureExpirationLedger: until, signature: signed })),
    rootInvocation: permits(meetCall(contract, nativeToScVal(hunt, { type: "u32" }))),
  });
}
const payload = (code: Code, contract: string, hunt: number, passphrase: string) =>
  hash(buildAuthorizationEntryPreimage(entryOf(code, contract, hunt), code.until, passphrase).toXDR());

/** Signs a code. `ledger` is the latest one. */
export function invite(key: Keypair, contract: string, hunt: number, ledger: number, passphrase: string): string {
  const nonce = new DataView(crypto.getRandomValues(new Uint8Array(8)).buffer).getBigInt64(0);
  const code: Code = { who: key.publicKey(), nonce, until: ledger + CODE_LIFE, signature: new Uint8Array(64) };
  code.signature = key.sign(payload(code, contract, hunt, passphrase));
  const out = new Uint8Array(SIZE), view = new DataView(out.buffer);
  out.set(StrKey.decodeEd25519PublicKey(code.who));
  view.setBigInt64(32, nonce);
  view.setUint32(40, code.until);
  out.set(code.signature, 44);
  return btoa(String.fromCharCode(...out)).replaceAll("+", "-").replaceAll("/", "_");
}

function read(text: string): Code {
  const all = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)), view = new DataView(all.buffer);
  return { who: StrKey.encodeEd25519PublicKey(all.slice(0, 32)), nonce: view.getBigInt64(32), until: view.getUint32(40), signature: all.slice(44) };
}
/** Whose code it is. Anyone can write one, so this proves nothing until the
 *  contract has checked the signature. */
export const inviter = (code: string): string => read(code).who;
/** A code as the entry to send with a call to meet(). */
export const approval = (code: string, contract: string, hunt: number) => entryOf(read(code), contract, hunt);

/** Whether a code was really signed by the account it names, for this hunt. */
export function genuine(code: string, contract: string, hunt: number, passphrase: string): boolean {
  const c = read(code);
  return Keypair.fromPublicKey(c.who).verify(payload(c, contract, hunt, passphrase), c.signature);
}
export const lastLedger = (code: string) => read(code).until;
