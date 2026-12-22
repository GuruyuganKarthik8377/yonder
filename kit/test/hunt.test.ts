import assert from "node:assert/strict";
import test from "node:test";
import { answer, keyAt, lockFor, opens, sign } from "../src/hunt.ts";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const CONTRACT = "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3";
const PLAYER = "GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U";
const HUNT = { organiser: "GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR", title: "The 2026 Orbit", endsAt: 1_800_003_600 };

test("the lock and answer are the ones the contract is tested with", async () => {
  // see an_answer_made_by_the_website_wins in contracts/yonder/src/test.rs
  const key = await keyAt(HUNT, 1, 3);
  assert.equal(hex(key.rawPublicKey()), "fb8eb9860998ca459339f0fb0c81edaed825dbcc9336d341c75ecbd821ef00b4");
  assert.equal(
    hex(sign(key, CONTRACT, 0, PLAYER)),
    "aba13de409cedba60274ec896bd49c803ada65ee99f93e9f23f4f13309974e3de003c060f5fc71eccc3a5396df16bbafb62e9104da358a4fd82f64d523e71706",
  );
});

test("only the hidden star opens the lock", async () => {
  const lock = await lockFor(HUNT, 1, 3);
  assert.equal(await opens(HUNT, lock, 1, 3), true);
  assert.equal(await opens({ ...HUNT, endsAt: 1_800_003_600n }, lock, 1, 3), true); // the contract gives a bigint
  for (const [x, y] of [[21, 3], [3, 1], [-1, 3], [13, 0]]) assert.equal(await opens(HUNT, lock, x, y), false);
});

test("the same star has a different lock in every hunt", async () => {
  const locks = [HUNT, { ...HUNT, title: "Another" }, { ...HUNT, endsAt: 1 }, { ...HUNT, organiser: PLAYER }].map((h) => lockFor(h, 1, 3));
  assert.equal(new Set((await Promise.all(locks)).map(hex)).size, 4);
});

test("an answer names its hunt and its player", () => {
  const other = HUNT.organiser;
  assert.equal(new Set([answer(CONTRACT, 0, PLAYER), answer(CONTRACT, 1, PLAYER), answer(CONTRACT, 0, other)].map(hex)).size, 3);
});
