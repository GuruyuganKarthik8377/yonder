import assert from "node:assert/strict";
import test from "node:test";
import { plain, Refusal, unloaded } from "../src/chain.ts";
import { moved } from "../src/update.ts";

const page = (script: string) => `<!doctype html><script type="module" crossorigin src="./assets/${script}"></script>`;

test("an open page knows when the site has been updated under it", () => {
  const mine = "https://example.org/yonder/assets/index-AAA.js";
  assert.ok(!moved(mine, page("index-AAA.js")));
  assert.ok(moved(mine, page("index-BBB.js")));
  assert.ok(!moved(mine, "<h1>Sign in to the Wi-Fi</h1>")); // a hotel's page is no update
});

test("a file that fails to load is not blamed on the network's other end", (t) => {
  t.mock.method(console, "error", () => {});
  for (const words of ["Failed to fetch dynamically imported module: https://x/y.js", "error loading dynamically imported module: https://x/y.js", "Importing a module script failed."]) {
    assert.ok(unloaded(new TypeError(words)));
    assert.match(plain(new TypeError(words)), /Reload/);
  }
  assert.ok(!unloaded(new TypeError("Failed to fetch")));
  assert.equal(plain(new Refusal(9)), "You are already in this hunt.");
  for (const e of [new TypeError("Failed to fetch"), new Error("anything")]) assert.doesNotMatch(plain(e), /Stellar/);
});
