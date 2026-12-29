// The parts that must hold when a phone's clock, memory or connection does not.
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { Chain, Hunter, Snapshot } from "../src/chain.ts";
import { clock, slowBy } from "../src/clock.ts";
import { andMet, caughtUp } from "../src/crew.ts";
import { store } from "../src/store.ts";

test("a clock that is minutes out is put right, and one that is close is left alone", () => {
  assert.equal(slowBy([]), 0);
  assert.equal(slowBy([-3, -6, -1]), 0); // the usual: a ledger is a few seconds old
  assert.equal(slowBy([296, 299, 294]), 299); // five minutes slow: the freshest ledger tells best
  assert.equal(slowBy([-304, -301, -306]), -301); // five minutes fast
});

test("where storage is blocked, things are remembered while the page is open", () => {
  assert.equal(store.lasts(), false); // there is none here
  assert.equal(store.getItem("a"), null);
  store.setItem("a", "1");
  assert.equal(store.getItem("a"), "1");
});

const seat = (address: string, more: Partial<Hunter> = {}): Hunter => ({ address, nickname: address, joinedAt: 5, place: 0, solvedAt: 0, home: null, settledAt: 0, met: [], ...more });
test("an answer that is behind does not undo what the player just did", () => {
  const home = { x: 1, y: 2 }, crew = [seat("ana"), seat("ben")];
  assert.equal(caughtUp(crew, "ana", {}), crew);
  assert.equal(caughtUp(crew, "cem", {}), crew); // someone who has not joined
  assert.deepEqual(caughtUp(crew, "cem", { nickname: "Cem", joinedAt: 9 })[2], seat("cem", { nickname: "Cem", joinedAt: 9 }));
  const did = { nickname: "ana", joinedAt: 9, home, settledAt: 20 };
  assert.deepEqual(caughtUp(crew, "ana", did), [seat("ana", { home, settledAt: 20 }), seat("ben")]);
  const won = { ...did, place: 1, solvedAt: 30 };
  assert.deepEqual(caughtUp([seat("ana", { home, settledAt: 19 })], "ana", won), [seat("ana", { home, settledAt: 19, place: 1, solvedAt: 30 })]);
  const fresh = [seat("ana", { home, settledAt: 19, place: 2, solvedAt: 29 })];
  assert.equal(caughtUp(fresh, "ana", won), fresh); // Stellar's own word wins
  const star = { x: 3, y: 4 }, met = [seat("ana", { home, settledAt: 19, met: [star] })];
  assert.deepEqual(caughtUp([seat("ana", { home, settledAt: 19 })], "ana", { ...did, met: [star] }), met);
  assert.equal(caughtUp(met, "ana", { ...did, met: [star] }), met);
  assert.deepEqual(andMet([], star), [star]);
  assert.deepEqual(andMet([home, star], star), [home, star]); // Stellar told the page before the sender heard back
});

test("a hunt is followed by one loop, and an old answer never replaces a newer one", async () => {
  (globalThis as any).window = globalThis;
  (globalThis as any).document = { hidden: false };
  const { follow } = await import("../src/follow.ts");
  mock.timers.enable({ apis: ["setTimeout"] });
  const waiting: ((n: number) => void)[] = [], seen: number[] = [];
  const chain = { snapshot: () => new Promise((r) => waiting.push((n) => r({ n }))) } as unknown as Chain;
  const settle = () => new Promise((r) => setImmediate(r));
  const feed = follow(chain, 0, 1000, (s) => void seen.push((s as Snapshot & { n: number }).n));
  mock.timers.tick(1000); // the first timed look, still waiting for its answer
  void feed.look(); // a button asks as well
  assert.equal(waiting.length, 2);
  waiting[1](2), await settle();
  waiting[0](1), await settle(); // the older question is answered last
  assert.deepEqual(seen, [2]);
  mock.timers.tick(1000);
  assert.equal(waiting.length, 3, "one loop goes on, not two");
  feed.stop();
  waiting[2](3), await settle();
  assert.deepEqual(seen, [2]);
  mock.timers.reset();
});

test("one late answer from Stellar is not called offline, two in a row are", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let there = true, connected = true, heard = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (!there) throw new Error("late");
    return Response.json({ result: { sequence: 7, closeTime: String(Math.floor(Date.now() / 1000)) } });
  });
  const real = { document: globalThis.document, navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator")! };
  Object.assign(globalThis, { document: { hidden: false } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { get onLine() { return connected; } } });
  t.after(() => {
    Object.assign(globalThis, { document: real.document });
    Object.defineProperty(globalThis, "navigator", real.navigator);
  });
  const next = async () => {
    t.mock.timers.tick(8000);
    await new Promise((r) => setImmediate(r));
    return clock.online;
  };
  clock.onSync(() => heard++);
  await clock.start();
  assert.equal(clock.online, true);
  there = false;
  assert.equal(await next(), true);
  assert.equal(heard, 1); // nothing on the page changes for it
  assert.equal(await next(), false);
  there = true;
  assert.equal(await next(), true);
  there = connected = false; // the device itself says so
  assert.equal(await next(), false);
});
