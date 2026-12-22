import { test } from "node:test";
import assert from "node:assert/strict";
import { traits } from "../src/cosmos.ts";

test("no two planets share a look", () => {
  const seen = new Set();
  let n = 0;
  for (const [x0, y0] of [[-150, -150], [999700, -1000000]]) // round the centre and out in a corner
    for (let x = x0; x < x0 + 300; x++) for (let y = y0; y < y0 + 300; y++) for (let i = 0; i < 8; i++, n++) {
      const t = traits(x, y, i);
      assert.ok(t.every((v) => v >= 0 && v < 1));
      seen.add(t.slice(4, 19).map((v) => Math.round(v * 20)).join()); // in steps coarse enough to see
    }
  assert.equal(seen.size, n);
  assert.deepEqual(traits(1, 3, 0), traits(1, 3, 0));
});

test("planets of one star differ in colour", () => {
  for (let x = 0; x < 200; x++) {
    const hues = Array.from({ length: 8 }, (_, i) => traits(x, 7, i)[0]).sort();
    for (let i = 1; i < 8; i++) assert.ok(hues[i] - hues[i - 1] > 0.05);
  }
});
