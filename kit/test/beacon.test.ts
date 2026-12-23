import assert from "node:assert/strict";
import test from "node:test";
import { Account, Address, nativeToScVal, Networks } from "@stellar/stellar-sdk";
import type { rpc } from "@stellar/stellar-sdk";
import { beaconAt, claimKey, FULL_LIFE, LEDGERS_PER_DAY, readBeacons, recordKey, relight } from "../src/beacon.ts";

const CONTRACT = "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3";
const PAYER = "GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR";
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

test("records are looked up under the contract's own keys", () => {
  // the same values are in the contract's tests
  const inner = (key: ReturnType<typeof claimKey>) => hex(key.toXDR());
  assert.ok(inner(claimKey(CONTRACT, 1, -3)).includes("0000001000000001000000030000000f00000005436c61696d000000000000040000000100000004fffffffd"));
  const two = nativeToScVal(2, { type: "u32" });
  assert.ok(inner(recordKey(CONTRACT, "Hunt", two)).includes("0000001000000001000000020000000f0000000448756e740000000300000002"));
  assert.ok(inner(recordKey(CONTRACT, "Hints", two)).includes("0000001000000001000000020000000f0000000548696e74730000000000000300000002"));
  assert.ok(inner(recordKey(CONTRACT, "Crew", two)).includes("0000001000000001000000020000000f00000004437265770000000300000002"));
  const player = new Address("GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U").toScVal();
  assert.ok(inner(recordKey(CONTRACT, "Player", two, player)).includes("0000001000000001000000030000000f00000006506c61796572000000000003000000020000001200000000000000008139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394"));
  assert.ok(inner(recordKey(CONTRACT, "Pilot", player)).includes("0000001000000001000000020000000f0000000550696c6f740000000000001200000000000000008139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394"));
});

test("a beacon dims with the life left in its record", () => {
  const now = 5_000_000;
  assert.equal(beaconAt(now + 120 * LEDGERS_PER_DAY, now).brightness, 1);
  const fresh = beaconAt(now + FULL_LIFE, now); // a new claim
  assert.deepEqual([fresh.daysLeft, fresh.brightness], [45, 1]);
  assert.equal(beaconAt(now + FULL_LIFE / 3, now).brightness, 1 / 3);
  assert.deepEqual(beaconAt(now - 1, now), { until: now - 1, brightness: 0, daysLeft: 0 });
});

test("beacons come back in the order asked, with gaps for unclaimed and archived stars", async () => {
  const stars = [{ x: 21, y: 3 }, { x: 1, y: 3 }, { x: 5, y: 5 }];
  const server = {
    getLedgerEntries: async (...keys: ReturnType<typeof claimKey>[]) => ({
      latestLedger: 100,
      entries: [{ key: keys[1], liveUntilLedgerSeq: 100 + LEDGERS_PER_DAY }, { key: keys[2], liveUntilLedgerSeq: 99 }],
    }),
  } as unknown as rpc.Server;
  assert.deepEqual(await readBeacons({} as rpc.Server, CONTRACT, []), []); // a pilot with no stars yet: nothing is asked
  const [none, lit, archived] = await readBeacons(server, CONTRACT, stars);
  assert.deepEqual([none, lit?.daysLeft, archived], [null, 1, null]);
});

test("relighting asks for a full life for a claim, and nothing else", async () => {
  const server = { getAccount: async () => new Account(PAYER, "1"), prepareTransaction: async (tx: unknown) => tx } as unknown as rpc.Server;
  const tx = await relight(server, Networks.TESTNET, PAYER, CONTRACT, { x: 1, y: -3 });
  assert.equal(tx.operations.length, 1);
  assert.deepEqual([tx.operations[0].type, (tx.operations[0] as { extendTo: number }).extendTo], ["extendFootprintTtl", FULL_LIFE]);
  const bytes = hex(tx.toEnvelope().toXDR());
  assert.ok(bytes.includes(hex(claimKey(CONTRACT, 1, -3).toXDR())));
});
