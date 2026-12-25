import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { LATE, PATIENCE, patient, WAITING, whenSlow } from "../src/ui.ts";

test("a long wait is explained, then owned up to, and never while a wallet waits for its owner", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const pass = (times: number) => { for (let i = 0; i < times; i++) mock.timers.tick(PATIENCE); };
  let said: string[] = [];
  whenSlow((words) => said.push(words));
  mock.timers.tick(PATIENCE - 1);
  assert.deepEqual(said, []);
  mock.timers.tick(1);
  assert.deepEqual(said, [WAITING]);
  pass(5);
  assert.deepEqual(said, [WAITING, LATE]);

  said = [];
  patient.with = 1;
  const stop = whenSlow((words) => said.push(words));
  pass(4);
  assert.deepEqual(said, []);
  patient.with = 0;
  pass(1);
  assert.deepEqual(said, [WAITING]);
  stop();
  pass(4);
  assert.deepEqual(said, [WAITING]);
  mock.timers.reset();
});
