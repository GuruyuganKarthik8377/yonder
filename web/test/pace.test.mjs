import test from "node:test";
import assert from "node:assert/strict";
import { pacer } from "../src/pace.ts";

const run = (p, dt, sec) => { let at = 0, changes = 0, last = p(0); for (let t = 0; t < sec; t += dt) { at = p(dt); if (at !== last) changes++; last = at; } return { at, changes }; };

test("drawing softens when frames are slow, sharpens again later, and does not flicker", () => {
  const p = pacer(3);
  assert.equal(run(p, 1 / 60, 30).at, 0);
  const steps = [1 / 20, 1 / 30, 1 / 40]; let s = 0; // a slow machine that each step helps
  for (let n = 0; n < 200; n++) s = p(steps[s]);
  assert.equal(s, 2);
  assert.equal(run(p, 0.5, 20).at, 2); // a hidden tab changes nothing
  assert.equal(run(p, 1 / 60, 60).at, 0);
  // a machine that copes at step 1 but not at full: it may retry, but rarely
  const q = pacer(3); let at = 0, changes = 0;
  for (let t = 0; t < 120; ) { const dt = at === 0 ? 1 / 35 : 1 / 60, now = q(dt); if (now !== at) changes++; at = now; t += dt; }
  assert.ok(changes <= 12, `${changes} changes in two minutes`);
});

test("a screen held at 30 frames by a power saver stays sharp", () => {
  const p = pacer(3); let soft = 0, all = 0;
  for (let t = 0; t < 300; t += 1 / 30, all++) if (p(1 / 30) > 0) soft++;
  assert.ok(soft / all < 0.05, `soft ${soft} of ${all}`);
});

test("a stutter while a scene loads does not make the picture softer", () => {
  const p = pacer(3);
  const seen = new Set();
  for (let scene = 0; scene < 6; scene++) {
    for (const ms of [90, 40, 120, 30, 70, 110, 60, 45, 100, 35]) seen.add(p(ms / 1000)); // most of a second of long frames
    for (let i = 0; i < 180; i++) seen.add(p(1 / 60)), i % 60 === 0 && seen.add(p(0.085)); // then smooth, with a hitch each second
  }
  assert.deepEqual([...seen], [0]);
});
