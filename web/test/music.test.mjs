// The repository is public, so it may hold no recordings but the narrator's lines and music that
// its licence lets us share, each named in CREDITS.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

test("no music in the repository that is not credited", () => {
  const files = execFileSync("git", ["ls-files", "--full-name", "--cached", "--others", "--exclude-standard", ":/"], { encoding: "utf8" }).split("\n");
  const music = files.filter((f) => /\.(mp3|m4a|ogg|wav|flac|aac|opus)$/i.test(f) && !f.startsWith("web/public/voice/"));
  assert.deepEqual(music, ["web/public/music/aphelion.m4a", "web/public/music/simulacra.m4a"]);
  const credits = readFileSync(new URL("../../CREDITS.md", import.meta.url), "utf8");
  for (const f of music) assert.ok(credits.includes(f), f);
});
