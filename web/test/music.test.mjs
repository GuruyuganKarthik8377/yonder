// The repository is public, so it may hold no music but the narrator's own lines.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

test("no music in the repository", () => {
  const files = execFileSync("git", ["ls-files", "--full-name", "--cached", "--others", "--exclude-standard", ":/"], { encoding: "utf8" }).split("\n");
  assert.deepEqual(files.filter((f) => /\.(mp3|m4a|ogg|wav|flac|aac|opus)$/i.test(f) && !f.startsWith("web/public/voice/")), []);
});
