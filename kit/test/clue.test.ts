import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { clue, difficulty, FACTS, factsOf, fits, matching, nextHint, patchFor, pieces, REACH, say, sentence, share, suggest, survey } from "../src/clue.ts";
import { Galaxy } from "../src/galaxy.ts";

const galaxy = await Galaxy.load(readFileSync(new URL("../galaxy.wasm", import.meta.url)));
const ORGANISER = "GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR";

test("every hunt has its own patch, inside the galaxy", async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const { x, y } = await patchFor(ORGANISER, `Hunt ${i}`);
    assert.ok(Math.abs(x) + REACH <= 1_000_000 && Math.abs(y) + REACH <= 1_000_000);
    seen.add(`${x},${y}`);
  }
  assert.equal(seen.size, 200);
  // Fixed for good: a change would move the sky under running hunts.
  assert.deepEqual(await patchFor(ORGANISER, "The 2026 Orbit"), { x: 380487, y: 837973 });
});

const centre = await patchFor(ORGANISER, "The 2026 Orbit");
const start = performance.now();
const stars = survey(galaxy, centre);
const took = performance.now() - start;

test("a patch is surveyed in a blink", () => {
  assert.ok(stars.length > 13_500 && stars.length < 15_500, `${stars.length} stars`);
  assert.ok(took < 1000, `${took} ms`);
});

test("clues read well and say only what is true", () => {
  const phabou = galaxy.systemAt(1, 3)!;
  assert.equal(clue(factsOf(phabou)), "A red dwarf with three worlds. None of its worlds could hold life. None of its worlds has rings. A comet is falling towards it. It has an asteroid belt. Its name begins with P.");
  assert.equal(clue({ cls: 4, worlds: 1, living: 1, ringed: 2 }), "A yellow dwarf with one world. One of its worlds could hold life. Two of its worlds have rings.");
  assert.equal(clue({ comet: true, initial: "V" }), "A comet is falling towards it. Its name begins with V.");
  assert.equal(sentence({ worlds: 0 }, "worlds"), "It has no worlds.");
});

test("a clue can be cut into pieces, one fact in each, and always fits in a hunt", () => {
  const phabou = factsOf(galaxy.systemAt(1, 3)!), text = share(phabou);
  assert.deepEqual(pieces(text), FACTS.map((f) => sentence(phabou, f)));
  assert.deepEqual(pieces(share({ cls: 4, belt: true })), ["It is a yellow dwarf.", "It has an asteroid belt."]);
  assert.equal(pieces(clue(phabou)), null);
  assert.equal(pieces(share({ cls: 4 })), null); // nothing to share out
  const longest = Math.max(...stars.map((s) => share(factsOf(s)).length));
  assert.ok(longest <= 280, `${longest} letters`);
});

test("the hidden star always fits its own clue, and an unsaid fact rules nothing out", () => {
  for (const s of stars.slice(0, 300)) {
    for (let n = 0; n <= FACTS.length; n++) assert.ok(fits(s, say(s, FACTS.slice(0, n))));
  }
  assert.equal(matching(stars, {}).length, stars.length);
});

test("suggested clues are fair, and hints narrow them down", () => {
  let fair = 0;
  const sample = stars.filter((s) => s.planets.length > 0).slice(0, 400);
  for (const s of sample) {
    const said = suggest(stars, s);
    let left = matching(stars, say(s, said)).length;
    if (difficulty(left) === "about right" || difficulty(left) === "easy") fair++;
    for (let hint; (hint = nextHint(stars, s, said)); ) {
      said.push(hint);
      const now = matching(stars, say(s, said)).length;
      assert.ok(now >= 1 && now <= left);
      left = now;
    }
    assert.equal(said.length, FACTS.length);
  }
  console.log(`fair clues: ${fair} of ${sample.length}`);
  assert.ok(fair > sample.length / 2, `only ${fair} of ${sample.length} clues are fair`);
});

test("difficulty follows the number of stars left", () => {
  assert.deepEqual([1, 5, 14, 60, 500].map(difficulty), ["too easy", "easy", "about right", "hard", "too hard"]);
});
