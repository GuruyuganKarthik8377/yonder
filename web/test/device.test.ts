import assert from "node:assert/strict";
import test from "node:test";

Object.assign(globalThis, { matchMedia: () => ({ matches: false }), localStorage: { getItem: () => null, setItem() {} } });
const { lean } = await import("../src/device.ts");

test("a phone at rest looks straight ahead, however it is held", () => {
  assert.deepEqual(lean(40, 5, 0, { x: NaN, y: NaN }), { x: 0, y: 0 });
});

test("leaning moves the view that way, never past the edge, and turning the phone keeps the directions", () => {
  const rest = () => ({ x: 0, y: 0 });
  assert.ok(lean(0, 14, 0, rest()).x > 0.45 && lean(0, 14, 0, rest()).y === 0);
  assert.equal(lean(0, 55, 0, rest()).x, 1);
  assert.ok(lean(14, 0, 90, rest()).x > 0.45);
  assert.ok(lean(14, 0, 270, rest()).x < -0.45);
});

test("wherever the phone settles becomes straight ahead", () => {
  const rest = { x: 0, y: 0 };
  for (let i = 0; i < 1200; i++) lean(0, 20, 0, rest);
  assert.ok(lean(0, 20, 0, rest).x < 0.01);
});
