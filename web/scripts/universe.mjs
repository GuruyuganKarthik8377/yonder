// The galaxy in Node: universe()(x, y) is the star there.
import { readFileSync } from "node:fs";
import { Galaxy } from "yonder-kit/galaxy";

export async function universe() {
  const galaxy = await Galaxy.load(readFileSync(new URL("../../kit/galaxy.wasm", import.meta.url)));
  return (x, y) => galaxy.systemAt(x, y);
}
