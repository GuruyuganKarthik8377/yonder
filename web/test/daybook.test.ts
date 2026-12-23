import assert from "node:assert/strict";
import test from "node:test";
import type { Reading } from "yonder-kit/daily";
import { finished, shareText, tally } from "../src/daybook.ts";

const miss = (signal: 0 | 1 | 2): Reading => ({ found: false, heat: 0, worlds: 0, signal });
const hit: Reading = { found: true, heat: 0, worlds: 0, signal: 2 };

test("a result says how it went, not where the star is", () => {
  assert.equal(shareText(3, [miss(0), miss(1), miss(2), hit], "https://yonder.test/#/daily"), "Yonder Daily Star 3: 4/6\n🌑🌓🌕⭐\nhttps://yonder.test/#/daily");
  assert.match(shareText(3, Array(6).fill(miss(1)), ""), /^Yonder Daily Star 3: X\/6\n🌓🌓🌓🌓🌓🌓/u);
});

test("only finished days count, and a missed day costs nothing", () => {
  const six = ["1,1", "2,2", "3,3", "4,4", "5,5", "6,6"];
  assert.ok(!finished(undefined) && !finished({ jumps: ["1,1"], found: false }));
  assert.deepEqual(tally({ 1: { jumps: ["1,1"], found: true }, 4: { jumps: six, found: false }, 5: { jumps: ["1,1"], found: false } }), { played: 2, found: 1 });
});
