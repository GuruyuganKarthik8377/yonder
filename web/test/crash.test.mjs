import assert from "node:assert/strict";
import test from "node:test";
import { bumpCrash, strikeCrash } from "../src/crash.ts";

const SR = 24000;
const loud = (c, from, to) => Math.sqrt(c.slice(from * SR, to * SR).reduce((s, v) => s + v * v, 0) / ((to - from) * SR));
const sound = (chans) => chans.forEach((c) => c.forEach((v) => { if (!(Math.abs(v) <= 0.951)) assert.fail(`bad sample ${v}`); }));

test("the asteroid strike hits at once, then dies away without a click", () => {
  const s = strikeCrash(SR);
  sound(s);
  for (const c of s) {
    assert.ok(loud(c, 0, 0.3) > 0.25, "the blow is loud");
    assert.ok(loud(c, 0, 0.3) > 4 * loud(c, 2, 4), "the wreckage is far quieter than the blow");
    assert.ok(loud(c, 2, 4) > 0.005, "but it can be heard");
    assert.ok(Math.abs(c.at(-1)) < 1e-3, "ends in silence");
  }
});

test("each ship bump is short and no two are alike", () => {
  const b = [0, 1, 2].map((i) => bumpCrash(SR, i));
  b.forEach(sound);
  b.forEach(([l]) => assert.ok(loud(l, 0, 0.1) > 10 * loud(l, 1, 1.8)));
  assert.notDeepEqual(b[0][0].slice(0, 500), b[1][0].slice(0, 500));
});
