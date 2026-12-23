import assert from "node:assert/strict";
import test from "node:test";
import { authorizeInvocation, Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import { approval, byKey, CODE, CODE_LIFE, genuine, invite, inviter, lastLedger, meetCall, permits } from "../src/meet.ts";

const CONTRACT = "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3", NET = "Test SDF Network ; September 2015";
const ana = Keypair.random(), signed = () => invite(ana.publicKey(), byKey(ana), CONTRACT, 7, 1000 + CODE_LIFE, NET);

test("a code says who signed it, for one hunt and a short while", async () => {
  const code = await signed();
  assert.match(code, CODE);
  assert.equal(inviter(code), ana.publicKey());
  assert.equal(lastLedger(code), 1000 + CODE_LIFE);
  assert.ok(genuine(code, CONTRACT, 7, NET));
  assert.ok(!genuine(code, CONTRACT, 8, NET));
  assert.ok(!genuine(code, CONTRACT, 7, "Another network"));
  assert.notEqual(await signed(), code); // each works once
});

test("a changed code is not genuine", async () => {
  const code = await signed();
  for (const at of [3, 45, 57, 100]) assert.ok(!genuine(code.slice(0, at) + (code[at] === "A" ? "B" : "A") + code.slice(at + 1), CONTRACT, 7, NET));
});

test("it becomes the very entry Stellar's own library would make", async () => {
  const code = await signed(), ours = approval(code, CONTRACT, 7);
  const theirs = await authorizeInvocation({ signer: ana, validUntilLedgerSeq: 1024, invocation: permits(meetCall(CONTRACT, nativeToScVal(7, { type: "u32" }))), networkPassphrase: NET });
  // The number used once is random in both, and with it the signature: 72 bytes in all.
  const [a, b] = [ours.toXDR(), theirs.toXDR()];
  assert.equal(a.length, b.length);
  assert.ok(a.filter((byte, i) => byte !== b[i]).length <= 72);
});
