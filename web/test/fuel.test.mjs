import assert from "node:assert/strict";
import test from "node:test";
import { AFTER_JUMP, burnFuel, LOW, refuel } from "../src/fuel.ts";

test("the fuel left after a jump covers a boosted trip to the station", () => {
  let fuel = AFTER_JUMP;
  for (let t = 0; t < 40; t += 0.02) fuel = burnFuel(fuel, 1, 0, true, 0.02);
  assert.ok(fuel > 0 && fuel < AFTER_JUMP - 0.2, `${fuel}`);
});

test("the tank never goes below empty or above full, and coasting is free", () => {
  assert.equal(burnFuel(0.001, 1, 1, true, 5), 0);
  assert.equal(refuel(0.99, 5), 1);
  assert.equal(burnFuel(0.5, 0, 0, false, 5), 0.5);
  let fuel = LOW;
  for (let t = 0; t < 14; t += 0.1) fuel = refuel(fuel, 0.1);
  assert.equal(fuel, 1);
});
