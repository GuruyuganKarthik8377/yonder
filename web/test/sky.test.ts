import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Galaxy } from "yonder-kit/galaxy";

const nothing = { getItem: () => null, setItem() {} };
Object.assign(globalThis, { matchMedia: () => ({ matches: false }), localStorage: nothing, location: { search: "" }, addEventListener() {} });
const { arrange } = await import("../src/crew.ts");
const { allowed, tidy } = await import("../src/words.ts");
const { almanac, apart, chance } = await import("../src/alignment.ts");
const galaxy = await Galaxy.load(readFileSync(new URL("../../kit/galaxy.wasm", import.meta.url)));

test("stars next door and half a galaxy apart fit on one sky, none on top of another", () => {
  const stars = [...Array.from({ length: 40 }, (_, i) => ({ x: 40_000 + (i % 7), y: 32_000 + i })), { x: -900_000, y: 5 }, { x: 999_000, y: -999_000 }];
  const at = arrange(stars);
  assert.deepEqual(at, arrange(stars)); // the same sky on every visit
  for (let i = 0; i < at.length; i++) {
    assert.ok(Math.hypot(at[i].x, at[i].y) < 130, `star ${i} is lost`);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) > 7, `${i} covers ${j}`);
  }
  assert.ok(at[40].x < at[0].x && at[41].x > at[0].x && at[41].y < at[0].y);
  assert.deepEqual([arrange([]), arrange([{ x: 5, y: 5 }])], [[], [{ x: 0, y: 0 }]]);
});

test("a claim is only called in time if it will be, however it lands", () => {
  const star = { x: 41213, y: 33836 }, at = 6_000_218;
  let open = 0;
  for (let now = at - 40; now < at + 40; now += 0.25) {
    const c = chance(galaxy, star, now, 100)!;
    if (now < at + 12 && c.ledger === at) assert.equal(c.open, now >= at - 1);
    if (!c.open) continue;
    open++;
    for (let after = 1; after <= 4; after++) assert.ok(galaxy.alignment(star, Math.floor(now) + after) >= 3, `${now} + ${after}`);
    assert.ok(c.seconds > 0 && c.seconds <= 45);
  }
  assert.equal(open, 36); // nine ledgers
});

test("the almanac lists what is coming, soonest first", () => {
  const now = 6_394_000.4, { soon, rare } = almanac(galaxy, { x: 40218, y: 32237 }, now);
  assert.ok(soon.length > 20 && rare.length > 2, `${soon.length} ${rare.length}`);
  for (const list of [soon, rare]) assert.deepEqual(list, [...list].sort((a, b) => a.ledger - b.ledger));
  assert.ok(soon.every((c) => c.ledger > now + 11 && galaxy.alignment(c.star, c.ledger) >= 3) && rare.every((c) => c.planets >= 4));
  const few = apart(soon, 5);
  assert.ok(few.length === 5 && few.every((c, i) => !i || c.ledger - few[i - 1].ledger >= 10));
});

test("a dedication follows the contract's rule", () => {
  for (const good of ["Amma", "Amma, who's 60 today!", "x".repeat(40)]) assert.ok(allowed(good), good);
  for (const bad of ["", "  ", "!?", "a.com", "<b>", "caf\u00e9", "a\"b", "x".repeat(41)]) assert.ok(!allowed(bad), bad);
  assert.equal(tidy("  Amma\u2019s  star \u2013 hers "), "Amma's star - hers");
  assert.equal(tidy("Jos\u00e9 & Zo\u00eb \u2764\ufe0f"), "Jose and Zoe");
  assert.equal(tidy("Dr. Rao \u{1f680}"), "Dr Rao");
  assert.ok(!allowed(tidy("\u0bae\u0b95\u0ba9\u0bcd"))); // Tamil: refused in words, not mangled
});
