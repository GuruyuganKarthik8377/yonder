// Works the crash sounds out away from the game's own thread (about half a second), then hands them over.
import { bumpCrash, strikeCrash } from "./crash.ts";

self.onmessage = (e: MessageEvent<number>) => {
  const takes = [strikeCrash(e.data), bumpCrash(e.data, 0), bumpCrash(e.data, 1), bumpCrash(e.data, 2)];
  self.postMessage(takes, { transfer: takes.flat().map((c) => c.buffer) });
};
