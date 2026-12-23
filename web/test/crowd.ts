// A room full of people joining at the same moment, on Stellar's test network.
//   VITE_CONTRACT=C... node test/crowd.ts [players]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { clue, patchFor, say, suggest, survey } from "yonder-kit/clue";
import { Galaxy } from "yonder-kit/galaxy";
import { keyAt, lockFor, sign } from "yonder-kit/hunt";
import { NETWORK, XLM } from "../src/config.ts";
import { results } from "../src/crew.ts";
import { keyed } from "../src/signer.ts";
import type { Signer } from "../src/signer.ts";
import { Stellar } from "../src/stellar.ts";

const contract = process.env.VITE_CONTRACT, size = Number(process.argv[2] ?? 20);
assert.ok(contract, "set VITE_CONTRACT to the contract's address");
const chain = new Stellar(NETWORK, contract);
const galaxy = await Galaxy.load(readFileSync(new URL("../../kit/galaxy.wasm", import.meta.url)));

async function all<T>(name: string, people: Signer[], work: (p: Signer, i: number) => Promise<T>) {
  const start = performance.now(), times: number[] = [], failed = new Map<string, number>(), ok: Signer[] = [];
  await Promise.all(people.map(async (p, i) => {
    try {
      await work(p, i);
      ok.push(p);
      times.push((performance.now() - start) / 1000);
    } catch (e) {
      const why = String((e as Error).message).slice(0, 160);
      failed.set(why, (failed.get(why) ?? 0) + 1);
    }
  }));
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(7)} ${ok.length} of ${people.length} worked; first ${times[0]?.toFixed(1)} s, middle ${times[times.length >> 1]?.toFixed(1)} s, last ${times.at(-1)?.toFixed(1)} s`);
  for (const [why, n] of failed) console.log(`   ${n} x ${why}`);
  return ok;
}

const organiser = keyed(Keypair.random()), title = `Crowd test ${Date.now() % 100000}`, crowd = Array.from({ length: size }, () => keyed(Keypair.random()));
await chain.fund(organiser.publicKey());
const stars = survey(galaxy, await patchFor(organiser.publicKey(), title)), star = stars.find((s) => s.planets.length === 4)!;
const endsAt = Math.floor(Date.now() / 1000) + 600, terms = { organiser: organiser.publicKey(), title, endsAt };
const { id } = await chain.createHunt(organiser, { title, clue: clue(say(star, suggest(stars, star))), lock: await lockFor(terms, star.x, star.y), prize: XLM, places: size, endsAt, minStars: 0, listed: true });

const funded = await all("fund", crowd, (p) => chain.fund(p.publicKey()));
const aboard = await all("join", funded, (p, i) => chain.join(p, id, `Player ${i + 1}`));
const landed = await all("claim", aboard, (p, i) => chain.settle(p, id, stars[i * 37]));
// Everyone meets the next person along, all at once: the hardest case, since each person is in two meetings.
await all("meet", landed, async (p, i) => chain.meet(p, id, await chain.invite(landed[(i + 1) % landed.length], id)));
const key = await keyAt(terms, star.x, star.y);
await all("solve", landed, (p) => chain.solve(p, id, sign(key, contract, id, p.publicKey())));
console.log(results((await chain.snapshot(id))!.crew));
