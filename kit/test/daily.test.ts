import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { matching, patchFor, say, survey } from "../src/clue.ts";
import { agrees, apart, DAILY, dayAt, endOf, JUMPS, reach, read, starOf, titleOf } from "../src/daily.ts";
import { Galaxy } from "../src/galaxy.ts";

const galaxy = await Galaxy.load(readFileSync(new URL("../galaxy.wasm", import.meta.url)));
const sky = async (day: number) => {
  const stars = survey(galaxy, await patchFor(DAILY, titleOf(day)));
  return { stars, ...(await starOf(stars, day)) };
};
const days = await Promise.all(Array.from({ length: 40 }, (_, i) => sky(i + 1)));

test("a day turns at midnight by Stellar's clock", () => {
  const first = Date.UTC(2026, 11, 23) / 1000;
  assert.equal(dayAt(first - 1), 0);
  assert.equal(dayAt(first), 1);
  assert.equal(dayAt(endOf(1) - 1), 1);
  assert.equal(dayAt(endOf(1)), 2);
});

test("everybody gets the same star, and a new one each day", async () => {
  const again = await sky(3);
  assert.deepEqual([again.star, again.clue], [days[2].star, days[2].clue]);
  assert.equal(new Set(days.map((d) => `${d.star.x},${d.star.y}`)).size, days.length);
  assert.ok(new Set(days.map((d) => d.star.star.cls)).size >= 4, "the colours vary");
});

test("the clue is true, and never nearly gives the star away", () => {
  for (const { stars, star, clue } of days) {
    const lit = matching(stars, say(star, [clue]));
    assert.ok(lit.includes(star) && lit.length > 1000, `${lit.length} stars lit`);
  }
});

test("a reading never rules out the hidden star, and says how near it is", () => {
  for (const { stars, star } of days)
    for (let i = 0; i < stars.length; i += 701) {
      const at = stars[i];
      if (at === star) continue;
      const r = read(at, star), [near, far] = reach(r.signal), d = apart(at, star);
      assert.ok(!r.found && agrees(star, at, r) && !agrees(at, at, r));
      assert.ok(d >= near && d <= far);
    }
  assert.ok(read(days[0].star, days[0].star).found);
});

test("six jumps are enough on most days, but not on all", () => {
  let seed = 7, won = 0, played = 0;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const { stars, star, clue } of days)
    for (let go = 0; go < 5; go++, played++) {
      let lit = matching(stars, say(star, [clue]));
      for (let jump = 0; jump < JUMPS; jump++) {
        const at = lit[Math.floor(random() * lit.length)], r = read(at, star);
        if (r.found) { won++; break; }
        lit = lit.filter((s) => agrees(s, at, r));
      }
    }
  assert.ok(won / played > 0.6 && won / played < 0.9, `${won} of ${played}`);
});
