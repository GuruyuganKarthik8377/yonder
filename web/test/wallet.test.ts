// The wallet, with a stand-in for Varial that keeps a real key and does as it is told.
import assert from "node:assert/strict";
import test from "node:test";
import { Account, hash, Keypair, Networks, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import { genuine, invite, inviter, signedBy } from "yonder-kit/meet";
import { Refusal } from "../src/chain.ts";
import { address, installed, Wallet } from "../src/wallet.ts";
import type { Kit } from "../src/wallet.ts";

const CONTRACT = "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3";
const owner = Keypair.random(), other = Keypair.random();
const change = (to: string) => new TransactionBuilder(new Account(owner.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(Operation.bumpSequence({ bumpTo: to })).setTimebounds(0, 2_000_000_000).build();

/** `signs` is the account it is really on, whatever it says. */
function standIn({ signs = owner, says = owner.publicKey(), network = Networks.TESTNET as string, there = true, declines = false, account = owner.publicKey(), swaps = null as Transaction | null } = {}) {
  const asked: string[] = [], no = { code: -4, message: "The user rejected this request." };
  const kit: Kit = {
    isConnected: async () => ({ isConnected: there }),
    requestAccess: async () => (declines ? { address: "", error: no } : { address: says }),
    getAddress: async () => ({ address: says }),
    getNetwork: async () => ({ networkPassphrase: network }),
    async signTransaction(call) {
      asked.push("transaction");
      if (declines) return { signedTxXdr: "", error: no };
      const tx = swaps ?? (TransactionBuilder.fromXDR(call, network) as Transaction);
      tx.sign(signs);
      return { signedTxXdr: tx.toXDR() };
    },
    async signAuthEntry(entry) {
      asked.push("permission");
      if (declines) return { signedAuthEntry: null, error: no };
      return { signedAuthEntry: btoa(String.fromCharCode(...signs.sign(hash(xdr.HashIdPreimage.fromXDR(entry, "base64").toXDR())))) };
    },
    disconnect: async () => ({}),
  };
  const told: string[] = [];
  let cancel = false;
  const wallet = new Wallet(owner.publicKey(), account, async () => kit, (_, what, answer, giveUp) => (told.push(what), cancel && giveUp(), answer));
  return { kit, wallet, asked, told, cancel: () => (cancel = true) };
}
const says = (words: RegExp) => (e: unknown) => e instanceof Refusal && words.test(e.message);

test("a wallet signs what it was asked to, and its owner is told what that is", async () => {
  const { wallet, told } = standIn(), call = change("5"), signed = await wallet.sign(call, "claim this star");
  assert.deepEqual(signed.hash(), call.hash());
  assert.equal(signed.signatures.length, 1);
  assert.deepEqual(told, ["claim this star"]);
});

test("a wallet signs a code for a meeting", async () => {
  const { wallet } = standIn(), code = await invite(wallet.publicKey(), wallet.approve, CONTRACT, 7, 1060, Networks.TESTNET);
  assert.ok(genuine(code, CONTRACT, 7, Networks.TESTNET));
  await assert.rejects(invite(wallet.publicKey(), standIn({ signs: other }).wallet.approve, CONTRACT, 7, 1060, Networks.TESTNET), says(/another account/));
});

test("no is an answer", async () => {
  const { wallet, kit } = standIn({ declines: true });
  await assert.rejects(wallet.sign(change("5"), ""), says(/said no in Varial/));
  await assert.rejects(address(kit), says(/said no in Varial/));
  const lost = standIn();
  lost.cancel();
  lost.kit.signTransaction = () => new Promise(() => {}); // its window was lost
  await assert.rejects(lost.wallet.sign(change("5"), ""), says(/^Cancelled/));
});

test("nobody is asked in vain", async () => {
  for (const [wrong, words] of [[{ there: false }, /not answering/], [{ network: Networks.PUBLIC }, /Test Net/], [{ says: other.publicKey() }, /another account/]] as const) {
    const { wallet, asked } = standIn(wrong);
    await assert.rejects(wallet.sign(change("5"), ""), says(words));
    assert.deepEqual(asked, []);
  }
  assert.equal(await installed(standIn({ there: false }).kit), false);
});

test("only the transaction that was asked for is sent, signed by the account that was connected", async () => {
  await assert.rejects(standIn({ swaps: change("6") }).wallet.sign(change("5"), ""), says(/another account/));
  await assert.rejects(standIn({ signs: other }).wallet.sign(change("5"), ""), says(/another account/));
});

test("a wallet signs for an account it was handed, with its own key", async () => {
  const guest = Keypair.random().publicKey(), { wallet } = standIn({ account: guest });
  assert.deepEqual([wallet.publicKey(), wallet.by()], [guest, owner.publicKey()]);
  assert.equal((await wallet.sign(change("5"), "")).signatures.length, 1);
  const code = await invite(wallet.publicKey(), wallet.approve, CONTRACT, 7, 1060, Networks.TESTNET, wallet.by());
  assert.ok(genuine(code, CONTRACT, 7, Networks.TESTNET));
  assert.deepEqual([inviter(code), signedBy(code)], [guest, owner.publicKey()]);
  await assert.rejects(standIn({ account: guest, signs: other }).wallet.sign(change("5"), ""), says(/another account/));
});
