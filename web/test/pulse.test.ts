import assert from "node:assert/strict";
import test from "node:test";
import { nativeToScVal } from "@stellar/stellar-sdk";
import { CLAIMED, since } from "../src/pulse.ts";

const ledgers = [[105, 30], [104, 20], [103, 7]].map(([sequence, n]) => ({ sequence, successful_transaction_count: n }));

test("every transaction is counted once", () => {
  assert.deepEqual(since(ledgers, 0), { newest: 105, transactions: 30 }); // only the newest ledger at first
  assert.deepEqual(since(ledgers, 103), { newest: 105, transactions: 50 });
  assert.deepEqual(since(ledgers, 105), { newest: 105, transactions: 0 });
  assert.deepEqual(since([], 105), { newest: 105, transactions: 0 });
});

test("it listens for the announcement the contract makes", () => {
  assert.equal(nativeToScVal("claimed", { type: "symbol" }).toXDR("base64"), CLAIMED);
});
