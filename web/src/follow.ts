// Following a hunt live.
import type { Chain, Snapshot } from "./chain.ts";

/** Follows a hunt until stopped. `see` hears every fresh reading; `lost` hears
 *  whether the network is answering. */
export function follow(chain: Chain, id: number, every: number, see: (s: Snapshot) => void, lost: (lost: boolean) => void = () => {}) {
  let timer = 0, stopped = false, asked = 0, heard = 0;
  const look = async () => {
    clearTimeout(timer);
    const turn = ++asked, late = () => stopped || turn < heard; // a newer answer got here first
    try {
      const s = await chain.snapshot(id);
      if (late()) return;
      heard = turn;
      if (s) see(s);
      lost(false);
    } catch (e) {
      console.warn("could not read the hunt", e);
      if (!late()) lost(true);
    }
    // Only the newest look asks again, or each one from a button would add a loop.
    if (turn === asked && !stopped) timer = window.setTimeout(look, document.hidden ? every * 4 : every);
  };
  timer = window.setTimeout(look, every);
  return { look, stop: () => ((stopped = true), clearTimeout(timer)) };
}
