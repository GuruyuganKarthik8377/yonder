// Plays a short hunt on Stellar's real test network with the code the site uses,
// and prints how long each step takes and what it costs.
//   VITE_CONTRACT=C... node test/live.ts
// UNLISTED=1 keeps the test off the public map of events.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair, rpc } from "@stellar/stellar-sdk";
import { readBeacons, relight } from "yonder-kit/beacon";
import { clue, matching, patchFor, say, suggest, survey } from "yonder-kit/clue";
import { Galaxy } from "yonder-kit/galaxy";
import { keyAt, lockFor, opens, sign } from "yonder-kit/hunt";
import { NETWORK, XLM } from "../src/config.ts";
import type { Receipt } from "../src/chain.ts";
import { OLD_CODE, Refusal, RETIRED, spot, USED_CODE } from "../src/chain.ts";
import { meetings } from "../src/crew.ts";
import { keyed } from "../src/signer.ts";
import { Stellar } from "../src/stellar.ts";

const contract = process.env.VITE_CONTRACT;
assert.ok(contract, "set VITE_CONTRACT to the contract's address");
const listed = !process.env.UNLISTED;
const chain = new Stellar(NETWORK, contract), server = new rpc.Server(NETWORK.rpc);
const galaxy = await Galaxy.load(readFileSync(new URL("../../kit/galaxy.wasm", import.meta.url)));

async function fee(hash: string) {
  const tx = await server.getTransaction(hash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) return NaN;
  return Number(tx.resultXdr.feeCharged) / 1e7;
}
async function step<T extends Receipt>(name: string, work: Promise<T>): Promise<T> {
  const start = performance.now(), done = await work;
  console.log(`${name.padEnd(16)} ${((performance.now() - start) / 1000).toFixed(1).padStart(5)} s  ${(await fee(done.hash)).toFixed(4).padStart(12)} XLM`);
  return done;
}
async function timed<T>(name: string, work: Promise<T>): Promise<T> {
  const start = performance.now(), done = await work;
  console.log(`${name.padEnd(16)} ${((performance.now() - start) / 1000).toFixed(1).padStart(5)} s`);
  return done;
}

const organiser = keyed(Keypair.random()), ana = keyed(Keypair.random()), title = `Live test ${Date.now() % 100000}`;
await timed("fund organiser", chain.fund(organiser.publicKey()));
await timed("fund player", chain.fund(ana.publicKey()));
const stars = survey(galaxy, await patchFor(organiser.publicKey(), title));
const star = stars.find((s) => s.planets.length === 4)!, said = suggest(stars, star);
const endsAt = Math.floor(Date.now() / 1000) + 180, terms = { organiser: organiser.publicKey(), title, endsAt };
const lock = await lockFor(terms, star.x, star.y);
const { id } = await step("create hunt", chain.createHunt(organiser, { title, clue: clue(say(star, said)), lock, prize: 5n * XLM, places: 2, endsAt, minStars: 0, listed }));

await step("join", chain.join(ana, id, "Ana"));
const home = stars.find((s) => s.planets.length === 8)!;
await step("settle", chain.settle(ana, id, home));
await step("hint", chain.hint(organiser, id, "Look for its rings"));
await assert.rejects(chain.join(ana, id, "Ana"), (e) => e instanceof Refusal && e.code === 9);
await assert.rejects(chain.claim(organiser, home), (e) => e instanceof Refusal && e.code === 2);

const seen = await timed("read hunt", chain.snapshot(id));
assert.deepEqual([seen!.hunt.title, seen!.hunt.places, seen!.hints[0].text, seen!.crew[0].nickname], [title, 2, "Look for its rings", "Ana"]);
assert.deepEqual(seen!.crew[0].home, { x: home.x, y: home.y });
assert.ok(matching(stars, say(star, said)).includes(star) && (await opens(terms, seen!.hunt.lock, star.x, star.y)));
assert.deepEqual([...(await chain.claimed([home, star]))], [spot(home)]);
assert.match((await timed("certificate", chain.certificate(home)))!, /^data:image\/svg\+xml;base64,/);

const claim = (await chain.discovery(home))!;
assert.deepEqual([claim.hunt, claim.event], [id, title]);
assert.ok(Math.abs(claim.at - Date.now() / 1000) < 120);
await assert.rejects(chain.settle(ana, id, stars[5]), (e) => e instanceof Refusal && e.code === 21);
const [latest] = await timed("map of events", chain.gatherings());
if (listed) assert.deepEqual([latest.hunt.title, latest.crew.map((p) => p.home)], [title, [{ x: home.x, y: home.y }]]);
else assert.notEqual(latest?.hunt.title, title);

// Ben scans Ana's code. A second person can't use it, and nor can one made for another hunt.
const ben = keyed(Keypair.random()), cem = keyed(Keypair.random());
await Promise.all([ben, cem].map((p) => chain.fund(p.publicKey())));
for (const [i, p] of [ben, cem].entries()) await chain.join(p, id, ["Ben", "Cem"][i]), await chain.settle(p, id, stars.filter((s) => s !== home && s !== star)[40 + i]);
const code = await timed("sign a code", chain.invite(ana, id));
await step("meet", chain.meet(ben, id, code));
await assert.rejects(chain.meet(cem, id, code), (e) => e instanceof Refusal && e.message === USED_CODE);
await assert.rejects(chain.meet(cem, id, await chain.invite(ana, id === 0 ? 1 : 0)), (e) => e instanceof Refusal && e.message === OLD_CODE);
await assert.rejects(chain.meet(ana, id, await chain.invite(ben, id)), (e) => e instanceof Refusal && e.code === 22);
await assert.rejects(chain.meet(ana, id, await chain.invite(ana, id)), (e) => e instanceof Refusal && e.code === 24);
assert.deepEqual(meetings((await chain.snapshot(id))!.crew).map((m) => m.map((p) => p.nickname)), [["Ana", "Ben"]]);

// Ben hands his guest account to a wallet's key. The account keeps its star, and only the key changes.
const purse = Keypair.random(), kept = keyed(purse, ben.publicKey());
await assert.rejects(chain.retire(kept), (e) => e instanceof Refusal, "a key that was not let in");
await step("let wallet in", chain.share(ben, purse.publicKey()));
assert.deepEqual(await chain.keys([ben.publicKey(), purse.publicKey()]), [{ own: true, others: [purse.publicKey()] }, null]);
await step("wallet takes over", chain.retire(kept));
assert.deepEqual(await chain.keys([ben.publicKey(), ana.publicKey()]), [{ own: false, others: [purse.publicKey()] }, { own: true, others: [] }]);
await assert.rejects(chain.dedicate(ben, stars[0], "Mine"), (e) => e instanceof Refusal);
const bens = (await chain.snapshot(id))!.crew[1].home!;
await assert.rejects(chain.dedicate(ben, bens, "The old key"), (e) => e instanceof Refusal && e.message === RETIRED);
await step("dedicate, kept", chain.dedicate(kept, bens, "Still mine"));
await step("meet, kept shows", chain.meet(cem, id, await chain.invite(kept, id)));
const dan = keyed(Keypair.random());
await chain.fund(dan.publicKey()), await chain.join(dan, id, "Dan"), await chain.settle(dan, id, stars.filter((s) => s !== home && s !== star)[45]);
await step("meet, kept scans", chain.meet(kept, id, await chain.invite(dan, id)));
assert.deepEqual((await chain.heldBy(purse.publicKey())).map((a) => [a.address, a.keys.own]), [[ben.publicKey(), false]]);

const key = await keyAt(terms, star.x, star.y);
await assert.rejects(chain.solve(ana, id, sign(key, contract, id, organiser.publicKey())), (e) => !(e instanceof Refusal && e.code === 7), "a copied answer");
const { place } = await step("solve", chain.solve(ana, id, sign(key, contract, id, ana.publicKey())));
assert.equal(place, 1);

const [beacon] = await readBeacons(server, contract, [home]);
console.log(`beacon           ${beacon!.daysLeft.toFixed(1)} days left, brightness ${beacon!.brightness.toFixed(2)}`);
const tx = await relight(server, NETWORK.passphrase, organiser.publicKey(), contract, home);
await organiser.sign(tx, "");
const sent = await server.sendTransaction(tx), lit = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 700 });
console.log(`relight          ${lit.status}  ${(await fee(sent.hash)).toFixed(4)} XLM, now ${(await readBeacons(server, contract, [home]))[0]!.daysLeft.toFixed(1)} days`);

await new Promise((r) => setTimeout(r, Math.max(0, endsAt * 1000 - Date.now()) + 6000));
await step("reveal", chain.reveal(organiser, id, star));
await step("refund", chain.refund(organiser, id));
const end = (await chain.snapshot(id))!;
assert.deepEqual([end.revealed, end.hunt.refunded, end.crew[0].place], [{ x: star.x, y: star.y }, true, 1]);
console.log("the whole hunt worked on Stellar");
