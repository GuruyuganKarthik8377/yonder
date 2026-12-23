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
import type { Hunter, Rules } from "../src/chain.ts";
import { atlas, constellation, drawing, finders, homes, meetings, results, strangers } from "../src/crew.ts";
import { Rehearsal } from "../src/rehearsal.ts";
import { nicknamed, tidyNickname, tidy, titled } from "../src/words.ts";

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
  const rules: Rules = { title, clue: clue(say(star, said)), lock, prize: 500_000_000n, places: 2, endsAt, minStars: 0, listed: true };
  const { id } = await chain.createHunt(organiser, rules);
  return { chain, organiser, stars, star, said, rules, id };
}

test("a hunt from the clue to the constellation", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { chain, organiser, stars, star, said, id } = await world();
  const crew = ["Ana", "Ben", "Cem"].map((name) => ({ name, key: Keypair.random() }));
  for (const [i, p] of crew.entries()) {
    await chain.join(p.key, id, p.name);
    mock.timers.tick(10_000);
    await chain.settle(p.key, id, stars[i * 100]);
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
  assert.deepEqual(results(end.crew), { joined: 3, settled: 3, found: 2, settling: 10, typical: 130, meetings: 0, mixed: 0 });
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
  await chain.settle(ana, id, stars[0]);
  await assert.rejects(chain.settle(ana, id, stars[1]), refused(21));
  await assert.rejects(chain.settle(ben, id, stars[1]), refused(10));
  await assert.rejects(chain.claim(ben, stars[0]), refused(2));
  await assert.rejects(chain.solve(ben, id, new Uint8Array(64)), refused(10));
  assert.deepEqual([...(await chain.claimed([stars[0], stars[1]]))], [`${stars[0].x},${stars[0].y}`]);
});

test("two people who meet join their stars, once, with a fresh code", async () => {
  const { chain, id, stars } = await world(), [ana, ben, cem] = [0, 0, 0].map(() => Keypair.random());
  for (const [i, p] of [ana, ben, cem].entries()) await chain.join(p, id, "ABC"[i]);
  await chain.settle(ana, id, stars[0]);
  await assert.rejects(chain.meet(ben, id, await chain.invite(ana, id)), refused(23));
  await chain.settle(ben, id, stars[1]);
  await chain.settle(cem, id, stars[2]);

  const code = await chain.invite(ana, id);
  await assert.rejects(chain.meet(ana, id, code), refused(24));
  await assert.rejects(chain.meet(Keypair.random(), id, code), refused(10));
  await chain.meet(ben, id, code);
  await assert.rejects(chain.meet(cem, id, code), (e) => e instanceof Refusal && /used/.test(e.message));
  await assert.rejects(chain.meet(ana, id, await chain.invite(ben, id)), refused(22)); // the other way round
  const old = await chain.invite(cem, id);
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 130_000 });
  await assert.rejects(chain.meet(ana, id, old), (e) => e instanceof Refusal && /run out/.test(e.message));
  mock.timers.reset();

  const { crew } = (await chain.snapshot(id))!, centre = stars[0], me = crew[0] as Hunter & { home: { x: number; y: number } };
  assert.deepEqual(meetings(crew).map((m) => m.map((p) => p.nickname)), [["A", "B"]]);
  assert.deepEqual([results(crew).meetings, results(crew).mixed], [1, 2]);
  assert.deepEqual(strangers(crew, me, centre).map((p) => p.nickname), ["C"]);
  const { bright, faint } = drawing(crew, centre);
  assert.deepEqual(bright, [[crew[0].home, crew[1].home]]);
  assert.equal(faint.length, 1); // C is still joined to the rest
  assert.equal(drawing(crew.map((p) => ({ ...p, met: [] })), centre).bright.length, 2);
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
  const rest = constellation(row, [[row[0], row[1]]]); // the ends have met, so one of the lines between is not needed
  assert.equal(rest.length, 2);
});

test("a home stays when its owner claims another star, and says where it was won", async () => {
  const { chain, id, stars, rules } = await world(), ana = Keypair.random(), other = stars[7];
  await chain.join(ana, id, "Ana");
  await chain.settle(ana, id, stars[0]);
  await chain.claim(ana, other);
  const [event] = await chain.gatherings();
  assert.deepEqual(event.crew[0].home, { x: stars[0].x, y: stars[0].y });
  const [plain, won] = [await chain.discovery(other), await chain.discovery(stars[0])];
  assert.deepEqual([plain!.event, won!.event, won!.hunt], [null, rules.title, id]);

  const { id: hidden } = await chain.createHunt(ana, { ...rules, listed: false });
  assert.deepEqual((await chain.gatherings()).map((g) => g.hunt.id), [id]);
  assert.equal((await chain.snapshot(hidden))!.hunt.listed, false);
});

test("stars far outside a hunt's patch stay out of its picture", () => {
  const at = (x: number, y: number) => ({ home: { x, y } }) as Hunter;
  assert.deepEqual(homes([at(10, 10), at(900_000, 3), { home: null } as Hunter, at(-140, 0)], { x: 0, y: 0 }), [{ x: 10, y: 10 }, { x: -140, y: 0 }]);
});

test("the map of events keeps every constellation's shape, and none overlap", () => {
  const groups = Array.from({ length: 40 }, (_, i) => stars_(i, 1 + (i * 7) % 60)), map = atlas(groups);
  const middle = map.map((g) => ({ x: g.reduce((n, s) => n + s.x, 0) / g.length, y: g.reduce((n, s) => n + s.y, 0) / g.length }));
  for (let i = 0; i < map.length; i++) for (let j = 0; j < i; j++) for (const a of map[i]) for (const b of map[j]) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 4, `${i} touches ${j}`);
  const [a, b, c] = groups[9], [p, q, r] = map[9], size = Math.hypot(a.x - b.x, a.y - b.y) / Math.hypot(p.x - q.x, p.y - q.y);
  assert.ok(Math.abs(Math.hypot(b.x - c.x, b.y - c.y) / Math.hypot(q.x - r.x, q.y - r.y) - size) < 1e-6 * size);
  assert.ok(Math.hypot(middle[0].x, middle[0].y) < 25);
  assert.deepEqual(atlas([[{ x: 5, y: 9 }]]), [[{ x: 0, y: 0 }]]);
});
const stars_ = (seed: number, n: number) => Array.from({ length: n }, (_, i) => ({ x: seed * 5000 + ((i * 7919 + seed) % 301), y: (i * 104_729 + seed * 31) % 301 }));

test("an event's name follows the contract's rule", () => {
  for (const good of ["Stellar Workshop (Chennai): Day 1!", "Who's there?", "x".repeat(60)]) assert.ok(titled(good), good);
  for (const bad of ["", "  ", "!?", "a.com", "<b>", "caf\u00e9", "a & b", 'a"b', "x".repeat(61)]) assert.ok(!titled(bad), bad);
  assert.equal(tidy("  S\u00e3o Paulo &  C\u00f3digo \u2013 Amma\u2019s "), "Sao Paulo and Codigo - Amma's");
});

test("a nickname is made to fit the contract's rule before anything is sent", () => {
  for (const good of ["Ana", "a_b-c 9", "x".repeat(20)]) assert.ok(nicknamed(good) && tidyNickname(good) === good, good);
  for (const bad of ["", " ", "--", "Jos\u00e9", "a.b", "x".repeat(21)]) assert.ok(!nicknamed(bad), bad);
  const tidied = { "  Jos\u00e9 \u{1f680} ": "Jose", "Stra\u00dfe": "Strasse", "\u0141ukasz S\u00f8rensen": "Lukasz Sorensen", "r.k. narayan": "rk narayan", "\u0b95\u0bc1\u0bb0\u0bc1": "", "a b c d e f g h i j k l": "a b c d e f g h i j" };
  for (const [typed, name] of Object.entries(tidied)) assert.equal(tidyNickname(typed), name);
});

test("results count only what happened", () => {
  assert.deepEqual(results([]), { joined: 0, settled: 0, found: 0, settling: null, typical: null, meetings: 0, mixed: 0 });
});
