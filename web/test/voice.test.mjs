import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { captainsLog, claimLine, courseLine, NAMED, planetLines, SHIP_LINES, SUPPLY_LINE, voiceOf, voiceScript, warpLine } from "../src/narration.ts";
import { universe } from "../scripts/universe.mjs";

const at = await universe(), named = NAMED.map(([x, y]) => at(x, y));
const script = new Set(voiceScript(named).map((l) => l.file));
const KINDS = { O: "blue giant", B: "blue-white star", A: "white star", F: "yellow-white star", G: "yellow dwarf", K: "orange dwarf", M: "red dwarf" };
const TYPES = ["molten world", "barren world", "greenhouse world", "desert world", "terran world", "ocean world", "frozen world", "gas giant", "ice giant", "dwarf planet"];

test("every line a star or planet can say is in the recording script", () => {
  const check = (lines) => lines.forEach((l) => l.clips.forEach((c) => assert.ok(script.has(c), `${c} is not in the script: "${l.text}"`)));
  let k = 0;
  for (let days = 1; days < 3e6; days *= 1.004, k++) {
    const cls = "OBAFGKM"[k % 7], zone = k % 3;
    const p = { letter: "b", typeName: TYPES[k % 10], periodMDays: Math.round(days * 1000), radiusCE: 100 + k, moons: k % 25, rings: k % 2 > 0, habitable: zone === 1, inHabitable: zone > 0 };
    const s = { x: k * 37 - 999, y: 5 - k, name: "Phabou", star: { kind: KINDS[cls], spectral: `${cls}${k % 10}` }, planets: Array(k % 9).fill(p), comet: k % 2 > 0 };
    check([...captainsLog(s), ...planetLines(s, p), SUPPLY_LINE, courseLine(s), warpLine(s), claimLine(s, 1)]);
    const said = [...captainsLog(s), claimLine(s, 1)].flatMap((l) => l.clips.map((c) => c.split("/")[0]));
    assert.equal(new Set(said).size, 1, "a star keeps one voice");
  }
});

test("the stars with recorded names, and their planets, say them", () => {
  assert.deepEqual(named.map((s) => s.name), ["Giaryy", "Phabou", "Miyoul"]);
  for (const s of named) {
    const name = s.name.toLowerCase(), says = (l, n) => assert.ok(l.clips.some((c) => c.includes(n)), `${l.text} -> ${l.clips}`);
    for (const l of [...captainsLog(s), courseLine(s), ...s.planets.flatMap((p) => planetLines(s, p))]) l.clips.forEach((c) => assert.ok(script.has(c), c));
    says(captainsLog(s)[0], `i-am-${name}-a`);
    says(courseLine(s), `my-name-is-${name}`);
    for (const p of s.planets) says(planetLines(s, p)[0], `i-am-${name}-${p.letter}-a`);
  }
});

test("the ship's notes are spoken as written", () => {
  const src = readFileSync(new URL("../src/ship.ts", import.meta.url), "utf8");
  const notes = src.split("\n").filter((l) => l.includes("this.say(")).flatMap((l) => l.match(/"[A-Z][^"]*\."/g) ?? []).map((s) => s.slice(1, -1));
  assert.ok(notes.length > 20);
  for (const n of notes) assert.ok(SHIP_LINES.includes(n), n);
});

test("stars and planets are shared evenly between the two voices, and never change them", () => {
  let lily = 0, mixed = 0;
  for (let x = -50; x < 50; x++) for (let y = -50; y < 50; y++) {
    if (voiceOf(x, y) === "lily") lily++;
    if (new Set([0, 1, 2].map((i) => voiceOf(x, y, i))).size > 1) mixed++;
  }
  assert.ok(lily > 4700 && lily < 5300, `${lily}`);
  assert.ok(mixed > 7000 && mixed < 8000, `${mixed}`);
  assert.equal(voiceOf(1, 3), voiceOf(1, 3));
});

test("every recording exists", () => {
  const missing = [...script].filter((f) => !existsSync(new URL(`../public/voice/${f}.mp3`, import.meta.url)));
  assert.deepEqual(missing, [], "run: node scripts/record.mjs");
});
