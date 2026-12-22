// Whole hunts, played with the code the pages use against a stand-in chain that
// follows the contract's rules. The contract itself is tested in Rust.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { clue, factsOf, matching, nextHint, patchFor, say, suggest, survey } from "yonder-kit/clue";
import { Galaxy } from "yonder-kit/galaxy";
import { keyAt, lockFor, opens, sign } from "yonder-kit/hunt";
import { REFUSALS, Refusal } from "../src/chain.ts";
import type { Rules } from "../src/chain.ts";
import { constellation, finders, results } from "../src/crew.ts";
import { Rehearsal } from "../src/rehearsal.ts";

const galaxy = await Galaxy.load(readFileSync(new URL("../../kit/galaxy.wasm", import.meta.url)));
const refused = (code: number) => (e: unknown) => e instanceof Refusal && e.code === code;

async function world() {
  const saved = new Map<string, string>();
  const chain = new Rehearsal({ getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) }, (x, y) => !!galaxy.systemAt(x, y), 0);
  const organiser = Keypair.random(), title = "Test hunt";
  const stars = survey(galaxy, await patchFor(organiser.publicKey(), title));
  const star = stars.find((s) => s.planets.length === 4)!, said = suggest(stars, star);
  const endsAt = Math.floor(Date.now() / 1000) + 600;
  const lock = await lockFor({ organiser: organiser.publicKey(), title, endsAt }, star.x, star.y);
  const rules: Rules = { title, clue: clue(say(star, said)), lock, prize: 500_000_000n, places: 2, endsAt, minStars: 0 };
  const { id } = await chain.createHunt(organiser, rules);
  return { chain, organiser, stars, star, said, rules, id };
}

test("a hunt from the clue to the constellation", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { chain, organiser, stars, star, said, id } = await world();
  const crew = ["Ana", "Ben", "Cem"].map((name) => ({ name, key: Keypair.random() }));
  for (const [i, p] of crew.entries()) {
    await chain.join(p.key, id, p.name);
    await chain.claim(p.key, stars[i * 100]);
  }

  // Ana reads the clue, visits every star that fits, and finds one that opens.
  const { hunt } = (await chain.snapshot(id))!, terms = { organiser: hunt.organiser, title: hunt.title, endsAt: hunt.endsAt };
  const candidates = matching(stars, say(star, said));
  assert.ok(candidates.includes(star));
  const opened = [];
  for (const s of candidates) if (await opens(terms, hunt.lock, s.x, s.y)) opened.push(s);
  assert.deepEqual(opened, [star]);

  const key = await keyAt(terms, star.x, star.y), ana = crew[0].key, ben = crew[1].key;
  const answer = sign(key, chain.contract, id, ana.publicKey());
  await assert.rejects(chain.solve(ben, id, answer), Refusal); // a copied answer
  mock.timers.tick(90_000);
  assert.equal((await chain.solve(ana, id, answer)).place, 1);
  await assert.rejects(chain.solve(ana, id, answer), refused(11));

  // A hint leaves fewer stars.
  const hint = nextHint(stars, star, said);
  if (hint) assert.ok(matching(stars, say(star, [...said, hint])).length <= candidates.length);
  await chain.hint(organiser, id, "Look again");
  mock.timers.tick(30_000);
  assert.equal((await chain.solve(ben, id, sign(key, chain.contract, id, ben.publicKey()))).place, 2);
  await assert.rejects(chain.solve(crew[2].key, id, sign(key, chain.contract, id, crew[2].key.publicKey())), refused(12));
  await assert.rejects(chain.reveal(organiser, id, star), refused(8));

  mock.timers.tick(600_000);
  await assert.rejects(chain.join(Keypair.random(), id, "Late"), refused(7));
  await chain.reveal(organiser, id, star);
  await chain.refund(organiser, id);
  await assert.rejects(chain.refund(organiser, id), refused(13));
  const end = (await chain.snapshot(id))!;
  assert.equal(await opens(terms, end.hunt.lock, end.revealed!.x, end.revealed!.y), true);
  assert.deepEqual(finders(end.crew).map((p) => p.nickname), ["Ana", "Ben"]);
  assert.deepEqual(results(end.crew), { joined: 3, settled: 3, found: 2, typical: 105 });
  assert.equal(constellation(end.crew.map((p) => p.home!)).length, 2);
  mock.timers.reset();
});

test("a false reveal is caught by every browser", async () => {
  const { rules, organiser, stars, star } = await world();
  const terms = { organiser: organiser.publicKey(), title: rules.title, endsAt: rules.endsAt };
  assert.equal(await opens(terms, rules.lock, star.x, star.y), true);
  const other = stars.find((s) => s !== star && s.planets.length === factsOf(star).worlds)!;
  assert.equal(await opens(terms, rules.lock, other.x, other.y), false);
});

test("the stand-in refuses what the contract refuses", async () => {
  const { chain, id, stars } = await world(), ana = Keypair.random(), ben = Keypair.random();
  await assert.rejects(chain.join(ana, 99, "Ana"), refused(3));
  for (const bad of ["", "   ", "<b>", "x".repeat(21)]) await assert.rejects(chain.join(ana, id, bad), refused(5));
  await chain.join(ana, id, "Ana");
  await assert.rejects(chain.join(ana, id, "Ana"), refused(9));
  await chain.claim(ana, stars[0]);
  await assert.rejects(chain.claim(ben, stars[0]), refused(2));
  await assert.rejects(chain.solve(ben, id, new Uint8Array(64)), refused(10));
  assert.deepEqual([...(await chain.claimed([stars[0], stars[1]]))], [`${stars[0].x},${stars[0].y}`]);
});

test("every refusal in the contract has words for a player", () => {
  const source = readFileSync(new URL("../../contracts/yonder/src/error.rs", import.meta.url), "utf8");
  const codes = [...source.matchAll(/^\s+\w+ = (\d+),/gm)].map((m) => Number(m[1]));
  assert.ok(codes.length > 10);
  assert.deepEqual(Object.keys(REFUSALS).map(Number), codes);
});

test("a constellation reaches every star with the shortest lines", () => {
  assert.deepEqual(constellation([]), []);
  assert.deepEqual(constellation([{ x: 1, y: 1 }]), []);
  const row = [0, 30, 10, 20].map((x) => ({ x, y: 0 }));
  const lines = constellation([...row, row[0]]); // the same star twice counts once
  assert.equal(lines.length, 3);
  assert.equal(lines.reduce((n, [a, b]) => n + Math.abs(a.x - b.x), 0), 30);
});

test("results count only what happened", () => {
  assert.deepEqual(results([]), { joined: 0, settled: 0, found: 0, typical: null });
});
