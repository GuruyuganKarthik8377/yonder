// Two clocks: Stellar's ledger number, counted on between readings so that
// planets glide, and the time, by Stellar where this device has it wrong.
import { LEDGER_MS, NETWORK } from "./config.ts";

const EVERY = 8000, PATIENT = 7000;
/** In seconds. A ledger is always a few old when it is read, so a device's clock
 *  this close to it is the better one. */
const CLOSE = 15;

async function latest(): Promise<{ sequence: number; closeTime: string }> {
  const answer = await fetch(NETWORK.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
    signal: AbortSignal.timeout(PATIENT),
  });
  return (await answer.json()).result;
}

/** How many seconds a device's clock is slow, from how far Stellar's was ahead of
 *  it at the last few readings. The freshest ledger tells best. */
export function slowBy(ahead: number[]): number {
  const most = Math.max(...ahead);
  return Number.isFinite(most) && Math.abs(most) >= CLOSE ? most : 0;
}

class Clock {
  online = false;
  /** The last ledger read; 0 before the first. */
  ledger = 0;
  /** Seconds this device's clock is slow by; 0 when it is about right. */
  slow = 0;
  #ahead: number[] = [];
  #missed = 0;
  #at = performance.now();
  #heard: (() => void)[] = [];

  async start() {
    setInterval(() => document.hidden || void this.#sync(), EVERY);
    await this.#sync();
  }
  async #sync() {
    try {
      const { sequence, closeTime } = await latest();
      this.ledger = sequence;
      this.#ahead = [Number(closeTime) - Date.now() / 1000, ...this.#ahead].slice(0, 5);
      this.slow = slowBy(this.#ahead);
      this.#at = performance.now();
      this.online = true;
      this.#missed = 0;
    } catch {
      if (++this.#missed < 2 && navigator.onLine) return; // one late answer is not a lost connection
      this.online = false; // keeps counting from the last one it knew
    }
    this.#heard.forEach((f) => f());
  }
  onSync(f: () => void) {
    this.#heard.push(f);
  }
  /** The ledger now, with a fraction. */
  now = () => this.ledger + (performance.now() - this.#at) / LEDGER_MS;
}
export const clock = new Clock();

/** The time, in Unix seconds. Hunts end by Stellar's clock, so a phone that is
 *  minutes out must not go by its own. */
export const now = () => Date.now() / 1000 + clock.slow;
