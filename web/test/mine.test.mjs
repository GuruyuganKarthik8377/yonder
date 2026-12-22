// "Find your star": links people have shared must keep leading to the same star.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cellOf, tidyName } from "../src/cosmos.ts";

test("a name always leads to the same place", () => {
  assert.deepEqual(cellOf("Ada"), [199089, -547154]);
  assert.deepEqual(cellOf("Ada Lovelace"), [-894029, 215303]);
  assert.deepEqual(cellOf("李"), [-740623, 942188]);
  assert.deepEqual(cellOf("  aDA "), cellOf("Ada")); // capitals and stray spaces don't matter
  assert.notDeepEqual(cellOf("Ada", 1), cellOf("Ada")); // the next place to look
});

test("a name is tidied before it is shown", () => {
  assert.equal(tidyName("  Ada \n Lovelace "), "Ada Lovelace");
  assert.equal(tidyName("x".repeat(99)).length, 40);
  assert.equal(tidyName("   "), "");
});
