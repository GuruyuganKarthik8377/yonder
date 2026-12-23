import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ALIGNED_FOR, certificateId, Galaxy, MAX_COORD, starOf } from "../src/galaxy.ts";

const galaxy = await Galaxy.load(readFileSync(new URL("../galaxy.wasm", import.meta.url)));

test("Phabou is Phabou", () => {
  const s = galaxy.systemAt(1, 3)!;
  assert.equal(s.name, "Phabou");
  assert.deepEqual(s.star, { cls: 6, spectral: "M8", color: "#ffb07a", kind: "red dwarf", rarity: "Common", tempK: 2556, massMS: 122, lumMS: 2, radiusMS: 224 });
  assert.deepEqual([s.hzInnerMAU, s.hzOuterMAU, s.frostMAU, s.planets.length], [42, 61, 118, 3]);
  assert.deepEqual(s.planets[0], {
    letter: "b", type: "Barren", typeName: "Barren world", color: "#9a9a9a", orbitMAU: 15, periodMDays: 1921,
    phaseMDeg: 222248, radiusCE: 151, rings: false, moons: 1, inHabitable: false, habitable: false,
  });
});

test("the other known stars are where they should be", () => {
  for (const [x, y, name, spectral, planets] of [
    [21, 3, "Routhzo", "M2", 5], [-7, -7, "Semla", "K7", 5], [-1000000, 999996, "Xiththaem", "M9", 3], [41213, 33836, "Giaryy", "G0", 8],
  ] as const) {
    const s = galaxy.systemAt(x, y)!;
    assert.deepEqual([s.name, s.star.spectral, s.planets.length], [name, spectral, planets]);
  }
});

test("an area lists exactly the stars that are there, up to the edge of the galaxy", () => {
  for (const [x0, y0, w, h] of [[-20, -20, 40, 40], [MAX_COORD - 5, MAX_COORD - 5, 30, 30], [-MAX_COORD - 9, 0, 1100, 2]]) {
    const listed = galaxy.areaStars(x0, y0, w, h);
    const found = [];
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const s = galaxy.systemAt(x, y);
      if (s) found.push({ x, y, cls: s.star.cls });
    }
    assert.ok(listed.length > 0);
    assert.deepEqual(listed, found);
  }
});

test("odd coordinates are empty space", () => {
  for (const [x, y] of [[1.5, 3], [NaN, 0], [MAX_COORD + 1, 0], [2 ** 32 + 1, 3]]) assert.equal(galaxy.systemAt(x, y), null);
});

test("certificates are numbered as in the contract", () => {
  assert.equal(certificateId(-MAX_COORD, -MAX_COORD), 0n);
  assert.equal(certificateId(MAX_COORD, MAX_COORD), 2_000_001n * 2_000_001n - 1n);
  assert.equal(certificateId(1, 3), 1_000_003n * 2_000_001n + 1_000_001n);
  for (const [x, y] of [[1, 3], [-MAX_COORD, MAX_COORD], [MAX_COORD, -MAX_COORD], [-41213, 0]]) assert.deepEqual(starOf(certificateId(x, y)), { x, y });
});

test("planets move with the ledger", () => {
  assert.equal(galaxy.planetAngle(1, 3, 0, 0), 222248);
  const later = galaxy.planetAngle(1, 3, 2, 60_000_000);
  assert.ok(later >= 0 && later < 360_000 && later !== galaxy.planetAngle(1, 3, 2, 60_000_001));
});

test("alignments follow the contract's rule", () => {
  // The same ledger is in the tests of crates/cosmos and of the contract.
  const star = { x: 41213, y: 33836 }, ledger = 6_000_218;
  assert.deepEqual(galaxy.nextAlignment(star, ledger - 30, 100), { ledger, planets: 3 });
  assert.equal(galaxy.nextAlignment(star, ledger - 30, 30), null);
  assert.equal(galaxy.nextAlignment(star, ledger, 1, 4), null);
  assert.deepEqual([-1, 0, ALIGNED_FOR - 1, ALIGNED_FOR].map((d) => galaxy.alignment(star, ledger + d)), [0, 3, 3, 0]);
  assert.equal(galaxy.nextAlignment({ x: 0, y: 0 }, ledger, 100), null);
});
